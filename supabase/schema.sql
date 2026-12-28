-- Dokan state storage. Run once in Supabase SQL Editor.
-- All access goes through Next.js API routes using the service-role key
-- (server-only). No public/anon policies are created, so browsers cannot
-- read or write this table directly.
create table if not exists public.dokan_kv (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.dokan_kv enable row level security;
-- Intentionally no policies: anon/authenticated get no access.
-- The service role bypasses RLS and is only used on the server.
