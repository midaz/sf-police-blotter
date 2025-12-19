import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? "200")));
  const cursorUpdatedAt = url.searchParams.get("cursorUpdatedAt");
  const cursorId = url.searchParams.get("cursorId");

  const supabase = createAdminSupabaseClient();

  let q = supabase
    .from("calls")
    .select(
      "id,cad_number,agency,call_type_final,call_type_final_desc,priority_final,disposition,sensitive_call,intersection_name,intersection_point,analysis_neighborhood,police_district,supervisor_district,call_last_updated_at,received_datetime,dispatch_datetime,close_datetime,llm_headline,llm_summary,llm_model,llm_updated_at,llm_error"
    )
    .order("call_last_updated_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false })
    .limit(limit);

  // Keyset pagination: fetch rows "older than" (cursorUpdatedAt, cursorId)
  if (cursorUpdatedAt && cursorId) {
    // (call_last_updated_at < cursorUpdatedAt) OR (call_last_updated_at = cursorUpdatedAt AND id < cursorId)
    q = q.or(
      `call_last_updated_at.lt.${cursorUpdatedAt},and(call_last_updated_at.eq.${cursorUpdatedAt},id.lt.${cursorId})`
    );
  }

  const { data, error } = await q;
  if (error) {
    return Response.json({ ok: false, error: error.message }, { status: 500 });
  }

  return Response.json({ ok: true, data: data ?? [] });
}


