import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const supabase = createAdminSupabaseClient();

    const [
      { data: state, error: stateErr },
      { data: latest, error: latestErr },
      { count: pendingCount, error: pendingErr },
    ] =
      await Promise.all([
        supabase
          .from("ingestion_state")
          .select("*")
          .eq("source", "gnap-fj3t")
          .maybeSingle(),
        supabase
          .from("calls")
          .select("id,call_last_updated_at,ingested_at,llm_updated_at,llm_error,llm_summary")
          .order("ingested_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("calls")
          .select("id", { count: "exact", head: true })
          .is("llm_summary", null),
      ]);

    if (stateErr) throw new Error(stateErr.message);
    if (latestErr) throw new Error(latestErr.message);
    if (pendingErr) throw new Error(pendingErr.message);

    return Response.json({
      ok: true,
      env: {
        hasSupabase: !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY,
        hasSocrata: !!process.env.SOCRATA_APP_TOKEN,
        hasOpenAI: !!process.env.OPENAI_API_KEY,
        model: process.env.OPENAI_MODEL || "gpt-5-mini",
      },
      ingestion_state: state ?? null,
      latest_call: latest ?? null,
      llm_missing_count: pendingCount ?? null,
    });
  } catch (e: any) {
    return Response.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
  }
}


