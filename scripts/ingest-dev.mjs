/**
 * Local dev helper: calls /api/ingest every minute so Supabase gets new rows,
 * which then flow to the browser via Supabase Realtime.
 *
 * Usage:
 *   PORT=3003 INGEST_SECRET=... npm run ingest:dev
 */

const port = process.env.PORT || "3000";
const secret = process.env.INGEST_SECRET;

if (!secret) {
  console.error("Missing INGEST_SECRET in your environment. Put it in .env.local and restart shell.");
  process.exit(1);
}

const url = `http://localhost:${port}/api/ingest`;

async function tick() {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "x-ingest-secret": secret },
    });
    const text = await res.text();
    const ms = Date.now() - started;
    console.log(new Date().toISOString(), res.status, `${ms}ms`, text.slice(0, 500));
  } catch (e) {
    console.error(new Date().toISOString(), "ERROR", e?.message || e);
  }
}

console.log(`Polling ${url} every 60s (PORT=${port})`);
await tick();
setInterval(tick, 60_000);


