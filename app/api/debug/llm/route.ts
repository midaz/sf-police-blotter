import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { enrichCallWithLlm } from "@/lib/openai";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    const write = url.searchParams.get("write") === "1";

    const supabase = createAdminSupabaseClient();

    let row: any = null;
    if (id) {
      const res = await supabase.from("calls").select("*").eq("id", id).maybeSingle();
      if (res.error) throw new Error(res.error.message);
      row = res.data;
    } else {
      const res = await supabase
        .from("calls")
        .select("*")
        .is("llm_summary", null)
        .order("ingested_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (res.error) throw new Error(res.error.message);
      row = res.data;
    }

    if (!row) {
      return Response.json({ ok: false, error: "No matching row found to enrich" }, { status: 404 });
    }

    const enriched = await enrichCallWithLlm(row);

    if (write) {
      const upd = await supabase
        .from("calls")
        .update({
          llm_headline: enriched.headline,
          llm_summary: enriched.summary,
          llm_model: process.env.OPENAI_MODEL || "gpt-5-mini",
          llm_updated_at: new Date().toISOString(),
          llm_error: null,
        })
        .eq("id", row.id);
      if (upd.error) throw new Error(upd.error.message);
    }

    return Response.json({ ok: true, id: row.id, enriched, wrote: write });
  } catch (e: any) {
    return Response.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
  }
}


