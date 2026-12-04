create table if not exists public.town2070_admin_settings (
  id integer primary key,
  config jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.town2070_admin_settings enable row level security;
