export async function GET() {
  const flags = {
    NEXT_PUBLIC_SUPABASE_URL: !!process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    SOCRATA_APP_TOKEN: !!process.env.SOCRATA_APP_TOKEN,
    INGEST_SECRET: !!process.env.INGEST_SECRET,
    CRON_SECRET: !!process.env.CRON_SECRET,
    OPENAI_API_KEY: !!process.env.OPENAI_API_KEY,
    OPENAI_MODEL: process.env.OPENAI_MODEL || "gpt-5-mini",
  };

  return Response.json({ ok: true, env: flags });
}


