-- SF 911 Live Feed - Supabase schema (minimal MVP)

-- 1) Calls table (stores Socrata `gnap-fj3t` rows)
create table if not exists public.calls (
  id text primary key,
  cad_number text,
  agency text,
  call_type_original text,
  call_type_original_desc text,
  call_type_original_notes text,
  call_type_final text,
  call_type_final_desc text,
  call_type_final_notes text,
  priority_original text,
  priority_final text,
  disposition text,
  onview_flag text,
  sensitive_call boolean,
  intersection_name text,
  intersection_id numeric,
  intersection_point jsonb,
  supervisor_district numeric,
  analysis_neighborhood text,
  police_district text,
  call_last_updated_at timestamp,
  data_as_of timestamp,
  data_loaded_at timestamp,
  received_datetime timestamp,
  entry_datetime timestamp,
  dispatch_datetime timestamp,
  enroute_datetime timestamp,
  onscene_datetime timestamp,
  close_datetime timestamp,
  -- LLM-enriched fields (optional)
  llm_headline text,
  llm_summary text,
  llm_model text,
  llm_updated_at timestamptz,
  llm_error text,
  -- Discord posting (optional)
  discord_posted_at timestamptz,
  ingested_at timestamptz not null default now()
);

-- If the table already exists, ensure LLM columns exist (safe re-run)
alter table public.calls add column if not exists llm_headline text;
alter table public.calls add column if not exists llm_summary text;
alter table public.calls add column if not exists llm_model text;
alter table public.calls add column if not exists llm_updated_at timestamptz;
alter table public.calls add column if not exists llm_error text;
alter table public.calls add column if not exists discord_posted_at timestamptz;

-- 2) Ingestion cursor (one row per source)
create table if not exists public.ingestion_state (
  source text primary key,
  last_call_last_updated_at timestamp,
  last_id text,
  updated_at timestamptz not null default now()
);

-- Helpful indexes for feed queries
create index if not exists calls_call_last_updated_at_idx
  on public.calls (call_last_updated_at desc, id desc);

create index if not exists calls_received_datetime_idx
  on public.calls (received_datetime desc, id desc);

create index if not exists calls_discord_posted_at_idx
  on public.calls (discord_posted_at, received_datetime desc, id desc);

-- RLS: for hackathon MVP, simplest is allow public read
alter table public.calls enable row level security;

drop policy if exists "public read calls" on public.calls;
create policy "public read calls"
  on public.calls for select
  using (true);

-- For ingestion writes: use service role key (bypasses RLS) from server only.


