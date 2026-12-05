-- TOWN 2070 archive recommendations
-- Execute once in Supabase SQL Editor.
create table if not exists public.town2070_archive_recommendations (
  id bigint generated always as identity primary key,
  item_type text not null check (item_type in ('library','publication')),
  item_id text not null,
  visitor_id uuid not null,
  created_at timestamptz not null default now(),
  constraint town2070_archive_recommendations_unique unique (item_type, item_id, visitor_id)
);
create index if not exists town2070_archive_recommendations_item_idx
  on public.town2070_archive_recommendations (item_type, item_id);
alter table public.town2070_archive_recommendations enable row level security;
revoke all on public.town2070_archive_recommendations from anon, authenticated;
grant all on public.town2070_archive_recommendations to service_role;
