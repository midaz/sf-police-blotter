import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { buildSoqlSince, fetchSocrataCalls } from "@/lib/socrata";
import { enrichCallWithLlm } from "@/lib/openai";
import { buildDiscordMessage, postDiscordWebhook } from "@/lib/discord";
import type { CallRow } from "@/lib/types";

function requireSecret(req: Request) {
  const url = new URL(req.url);
  const headerSecret =
    req.headers.get("x-ingest-secret") ??
    url.searchParams.get("secret") ??
    url.searchParams.get("token");

  // Vercel Cron Jobs automatically send: Authorization: Bearer $CRON_SECRET
  const auth = req.headers.get("authorization") || req.headers.get("Authorization");
  const bearer = auth?.startsWith("Bearer ") ? auth.slice("Bearer ".length).trim() : null;

  if (!process.env.INGEST_SECRET) {
    throw new Error("Missing INGEST_SECRET env var");
  }

  // Allow either:
  // - x-ingest-secret / ?secret= using INGEST_SECRET
  // - Authorization: Bearer using CRON_SECRET (or INGEST_SECRET if you want to reuse one secret)
  const ok =
    (headerSecret && headerSecret === process.env.INGEST_SECRET) ||
    (bearer &&
      (bearer === process.env.CRON_SECRET || bearer === process.env.INGEST_SECRET));

  if (!ok) return false;
  return true;
}

function toNullableNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function toJsonPoint(v: unknown): unknown | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "object") return v;
  if (typeof v === "string") {
    const s = v.trim();
    if (s.startsWith("{") && s.endsWith("}")) {
      try {
        return JSON.parse(s);
      } catch {
        return v;
      }
    }
    return v;
  }
  return v;
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      try {
        const val = await fn(items[i]);
        results[i] = { status: "fulfilled", value: val };
      } catch (e) {
        results[i] = { status: "rejected", reason: e };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

export async function GET(req: Request) {
  return ingest(req);
}

export async function POST(req: Request) {
  return ingest(req);
}

async function ingest(req: Request) {
  try {
    if (!requireSecret(req)) {
      return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }

    const appToken = process.env.SOCRATA_APP_TOKEN;
    if (!appToken) {
      return Response.json({ ok: false, error: "Missing SOCRATA_APP_TOKEN" }, { status: 500 });
    }

    const supabase = createAdminSupabaseClient();

    const { data: state, error: stateErr } = await supabase
      .from("ingestion_state")
      .select("last_call_last_updated_at")
      .eq("source", "gnap-fj3t")
      .maybeSingle();

    if (stateErr) {
      return Response.json({ ok: false, error: stateErr.message }, { status: 500 });
    }

    const last = state?.last_call_last_updated_at ?? null;
    const soql = buildSoqlSince(last, 2);

    const calls = await fetchSocrataCalls({ soql, appToken });

    const ingestedAt = new Date().toISOString();
    const rows = calls
      .filter((c) => !!c.id)
      .map((c) => ({
        id: String(c.id),
        cad_number: c.cad_number ?? null,
        agency: c.agency ?? null,
        call_type_original: c.call_type_original ?? null,
        call_type_original_desc: c.call_type_original_desc ?? null,
        call_type_original_notes: c.call_type_original_notes ?? null,
        call_type_final: c.call_type_final ?? null,
        call_type_final_desc: c.call_type_final_desc ?? null,
        call_type_final_notes: c.call_type_final_notes ?? null,
        priority_original: c.priority_original ?? null,
        priority_final: c.priority_final ?? null,
        disposition: c.disposition ?? null,
        onview_flag: c.onview_flag ?? null,
        sensitive_call: c.sensitive_call ?? null,
        intersection_name: c.intersection_name ?? null,
        intersection_id: toNullableNumber(c.intersection_id),
        intersection_point: toJsonPoint(c.intersection_point),
        supervisor_district: toNullableNumber(c.supervisor_district),
        analysis_neighborhood: c.analysis_neighborhood ?? null,
        police_district: c.police_district ?? null,
        call_last_updated_at: c.call_last_updated_at ?? null,
        data_as_of: c.data_as_of ?? null,
        data_loaded_at: c.data_loaded_at ?? null,
        received_datetime: c.received_datetime ?? null,
        entry_datetime: c.entry_datetime ?? null,
        dispatch_datetime: c.dispatch_datetime ?? null,
        enroute_datetime: c.enroute_datetime ?? null,
        onscene_datetime: c.onscene_datetime ?? null,
        close_datetime: c.close_datetime ?? null,
        ingested_at: ingestedAt,
      }));

    if (rows.length) {
      const { error: upsertErr } = await supabase.from("calls").upsert(rows, { onConflict: "id" });
      if (upsertErr) {
        return Response.json({ ok: false, error: upsertErr.message }, { status: 500 });
      }
    }

    // Discord push (best-effort): post new/unposted calls ASAP (before LLM enrichment)
    // so the cron stays near-real-time and doesn't wait on OpenAI.
    const discordWebhook = process.env.DISCORD_WEBHOOK_URL;
    const maxDiscord = Math.max(
      0,
      Math.min(50, Number(process.env.DISCORD_MAX_POSTS_PER_INGEST ?? "20"))
    );
    let discordAttempted = 0;
    let discordPosted = 0;
    let discordFailed = 0;

    if (discordWebhook && maxDiscord > 0) {
      const selectForDiscord =
        "id,cad_number,agency,call_type_final,call_type_final_desc,priority_final,disposition,sensitive_call,intersection_name,intersection_point,analysis_neighborhood,police_district,supervisor_district,call_last_updated_at,received_datetime,llm_headline";

      // Post backlog safely: anything not yet posted will be retried on subsequent cron runs.
      const { data: toPost, error: toPostErr } = await supabase
        .from("calls")
        .select(selectForDiscord)
        .is("discord_posted_at", null)
        // Oldest-first so Discord reads chronologically when we drain backlog.
        .order("received_datetime", { ascending: true, nullsFirst: false })
        .order("id", { ascending: true })
        .limit(maxDiscord);

      if (!toPostErr && toPost?.length) {
        const postedIds: string[] = [];
        for (const c of toPost as unknown as CallRow[]) {
          discordAttempted += 1;
          try {
            const payload = buildDiscordMessage(c);
            await postDiscordWebhook(discordWebhook, payload);
            postedIds.push(c.id);
            discordPosted += 1;
          } catch {
            discordFailed += 1;
            // leave discord_posted_at null so we retry later
          }
        }

        if (postedIds.length) {
          await supabase
            .from("calls")
            .update({ discord_posted_at: new Date().toISOString() })
            .in("id", postedIds);
        }
      }
    }

    // LLM enrich: capped to keep cron fast. If no new rows came in, enrich backlog instead.
    const maxEnrich = Math.max(
      0,
      Math.min(50, Number(process.env.OPENAI_MAX_ENRICH_PER_INGEST ?? "25"))
    );
    let enriched = 0;
    let enrichFailed = 0;

    if (maxEnrich > 0 && process.env.OPENAI_API_KEY) {
      const baseSelect =
        "id,cad_number,agency,call_type_final,call_type_final_desc,priority_final,disposition,sensitive_call,intersection_name,analysis_neighborhood,police_district,supervisor_district,call_last_updated_at,received_datetime,dispatch_datetime,close_datetime,llm_summary";

      let need: any[] | null = null;
      if (rows.length) {
        const ids = rows.slice(0, maxEnrich).map((r) => r.id);
        const res = await supabase.from("calls").select(baseSelect).in("id", ids);
        if (!res.error) need = res.data ?? null;
      } else {
        // No new rows this run — enrich most recent unsummarized backlog.
        const res = await supabase
          .from("calls")
          .select(baseSelect)
          .is("llm_summary", null)
          .order("call_last_updated_at", { ascending: false, nullsFirst: false })
          .order("id", { ascending: false })
          .limit(maxEnrich);
        if (!res.error) need = res.data ?? null;
      }

      if (need?.length) {
        const targets = need.filter((c) => !c.llm_summary).slice(0, maxEnrich);
        const settled = await mapPool(
          targets,
          5,
          async (c) => {
            const { headline, summary } = await enrichCallWithLlm(c as any);
            const { error: updErr } = await supabase
              .from("calls")
              .update({
                llm_headline: headline,
                llm_summary: summary,
                llm_model: process.env.OPENAI_MODEL || "gpt-5-mini",
                llm_updated_at: new Date().toISOString(),
                llm_error: null,
              })
              .eq("id", c.id);
            if (updErr) throw new Error(updErr.message);
            return true;
          }
        );

        for (const r of settled) {
          if (r.status === "fulfilled") enriched += 1;
          else enrichFailed += 1;
        }

        // Best-effort write errors back (separately, to not block all summaries)
        const failures = settled
          .map((r, i) => ({ r, c: targets[i] }))
          .filter((x) => x.r.status === "rejected");
        await mapPool(
          failures.slice(0, 10), // cap error writes
          5,
          async ({ r, c }) => {
            const msg = String((r as PromiseRejectedResult).reason?.message ?? (r as PromiseRejectedResult).reason);
            await supabase
              .from("calls")
              .update({
                llm_error: msg,
                llm_updated_at: new Date().toISOString(),
              })
              .eq("id", c.id);
            return true;
          }
        );
      }
    }

    // Advance cursor to max call_last_updated_at we saw (string timestamp).
    let maxUpdated: string | null = last;
    for (const r of rows) {
      const v = r.call_last_updated_at;
      if (!v) continue;
      if (!maxUpdated || v > maxUpdated) maxUpdated = v;
    }

    const { error: stateUpErr } = await supabase.from("ingestion_state").upsert(
      {
        source: "gnap-fj3t",
        last_call_last_updated_at: maxUpdated,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "source" }
    );

    if (stateUpErr) {
      return Response.json({ ok: false, error: stateUpErr.message }, { status: 500 });
    }

    return Response.json({
      ok: true,
      fetched: calls.length,
      upserted: rows.length,
      enriched,
      enrichFailed,
      discord: {
        enabled: !!discordWebhook && maxDiscord > 0,
        attempted: discordAttempted,
        posted: discordPosted,
        failed: discordFailed,
        maxPerIngest: maxDiscord,
      },
      soql,
      cursor: maxUpdated,
    });
  } catch (e: any) {
    return Response.json(
      { ok: false, error: String(e?.message ?? e) },
      { status: 500 }
    );
  }
}


