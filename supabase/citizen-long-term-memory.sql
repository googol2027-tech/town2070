-- TOWN 2070 differentiated long-term memory for human citizens
create table if not exists public.town2070_citizen_memory (
  citizen_name text primary key,
  memory_model jsonb not null default '{}'::jsonb,
  episodic_memories jsonb not null default '[]'::jsonb,
  associations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.town2070_citizen_memory enable row level security;

-- The application accesses this table only through the server-side service role.
revoke all on table public.town2070_citizen_memory from anon, authenticated;
grant select, insert, update, delete on table public.town2070_citizen_memory to service_role;
