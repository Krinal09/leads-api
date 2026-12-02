-- Leads API schema
-- Run in the Supabase SQL editor, or with `supabase db push`.

create extension if not exists pgcrypto;

-- Enumerated values live in check constraints (not Postgres enums) so adding
-- a new source later is a one-line migration instead of an ALTER TYPE dance.

create table if not exists public.leads (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 1 and 200),
  phone_e164    text not null check (phone_e164 ~ '^\+1[2-9][0-9]{9}$'),
  phone_ext     text check (phone_ext ~ '^[0-9]{1,10}$'),
  email         text check (email is null or char_length(email) <= 254),
  source        text not null check (source in ('website','instagram','facebook','phone','referral')),
  budget        numeric(12,2) check (budget is null or budget >= 0),
  looking_for   text check (looking_for is null or char_length(looking_for) <= 2000),
  status        text not null default 'new'
                check (status in ('new','contacted','qualified','closed_won','closed_lost')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Duplicate rule, enforced by the database rather than only in code:
-- a phone number can have at most ONE open lead. Closed leads (won/lost)
-- don't block a new lead for the same person later.
create unique index if not exists leads_one_open_lead_per_phone
  on public.leads (phone_e164)
  where status not in ('closed_won','closed_lost');

-- Keyset pagination indexes (newest first), with and without filters.
create index if not exists leads_created_id_idx        on public.leads (created_at desc, id desc);
create index if not exists leads_status_created_id_idx on public.leads (status, created_at desc, id desc);
create index if not exists leads_source_created_id_idx on public.leads (source, created_at desc, id desc);

-- Append-only notes: agents add notes over time; history is never overwritten.
create table if not exists public.lead_notes (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references public.leads(id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 5000),
  -- 'agent' = written by a person; 'system' = written by the API (status changes, duplicate merges)
  kind        text not null default 'agent' check (kind in ('agent','system')),
  created_at  timestamptz not null default now()
);
create index if not exists lead_notes_lead_idx on public.lead_notes (lead_id, created_at);

-- Every inbound submission (including duplicates) is kept, so the team can
-- see that the same person came in from Instagram AND a Facebook ad.
create table if not exists public.lead_submissions (
  id            uuid primary key default gen_random_uuid(),
  lead_id       uuid not null references public.leads(id) on delete cascade,
  source        text not null check (source in ('website','instagram','facebook','phone','referral')),
  phone_raw     text not null,
  payload       jsonb not null,
  api_key_name  text,
  created_at    timestamptz not null default now()
);
create index if not exists lead_submissions_lead_idx on public.lead_submissions (lead_id, created_at);

-- Keep updated_at honest no matter who writes the row.
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists leads_set_updated_at on public.leads;
create trigger leads_set_updated_at
  before update on public.leads
  for each row execute function public.set_updated_at();

-- Row Level Security: ON, with no policies. The anon/public key can read or
-- write nothing. Only the API (server-side, using the secret key, which
-- bypasses RLS) can touch these tables.
alter table public.leads            enable row level security;
alter table public.lead_notes       enable row level security;
alter table public.lead_submissions enable row level security;

revoke all on public.leads, public.lead_notes, public.lead_submissions from anon, authenticated;
