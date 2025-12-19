## SF 911 Live Feed (Socrata → Supabase → Next.js)

This app ingests SF 911 call data from `data.sfgov.org` (`gnap-fj3t`) every minute and displays:
- **Latest 200** calls (fast)
- **Load more** button for older calls
- **Realtime updates** via Supabase Realtime

### 1) Create Supabase tables

In Supabase SQL Editor, run:
- `supabase/schema.sql`

### 2) Configure env vars

Copy `env.example` to `.env.local` (Next.js convention) and fill:
- `SOCRATA_APP_TOKEN`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `INGEST_SECRET`

### 3) Run locally

```bash
npm install
npm run dev
```

### 4) Ingest data (manually)

```bash
curl -X POST "http://localhost:3000/api/ingest?secret=$INGEST_SECRET"
```

### 5) Vercel cron (every minute)

Create a Vercel Cron Job to hit:
- `/api/ingest?secret=YOUR_INGEST_SECRET`

Run it every 1 minute.

