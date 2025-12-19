import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { FeedClient } from "./FeedClient";
import type { CallRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function Page() {
  // Allow Vercel builds to succeed before env vars are configured.
  // At runtime, you'll still need these env vars set for the feed to load.
  const hasSupabase =
    !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!hasSupabase) {
    return (
      <main>
        <div className="card">
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Env vars not set yet</div>
          <div className="muted">
            Set <code>NEXT_PUBLIC_SUPABASE_URL</code> + <code>SUPABASE_SERVICE_ROLE_KEY</code> (and
            the other vars from <code>env.example</code>) in Vercel Project Settings → Environment
            Variables.
          </div>
        </div>
      </main>
    );
  }

  const supabase = createAdminSupabaseClient();

  const { data, error } = await supabase
    .from("calls")
    .select(
      "id,cad_number,agency,call_type_final,call_type_final_desc,priority_final,disposition,sensitive_call,intersection_name,intersection_point,analysis_neighborhood,police_district,supervisor_district,call_last_updated_at,received_datetime,dispatch_datetime,close_datetime,llm_headline,llm_summary,llm_model,llm_updated_at,llm_error"
    )
    .order("call_last_updated_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false })
    .limit(200);

  if (error) {
    return (
      <main>
        <div className="card">
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Setup incomplete</div>
          <div className="muted">
            Couldn’t query Supabase yet: <code>{error.message}</code>
          </div>
          <div className="muted" style={{ marginTop: 10 }}>
            Make sure you’ve run <code>supabase/schema.sql</code> and set env vars from <code>env.example</code>.
          </div>
        </div>
      </main>
    );
  }

  return (
    <main>
      <FeedClient initial={(data ?? []) as CallRow[]} />
    </main>
  );
}


