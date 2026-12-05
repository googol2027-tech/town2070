-- TOWN 2070 chat moderation persistence
create table if not exists public.town2070_chat_moderation (
  visitor_id uuid primary key,
  violation_count integer not null default 0 check (violation_count >= 0),
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.town2070_chat_moderation enable row level security;

create or replace function public.town2070_chat_moderation(
  p_visitor_id uuid,
  p_violation boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.town2070_chat_moderation%rowtype;
  v_now timestamptz := now();
  v_count integer;
  v_blocked_until timestamptz;
begin
  insert into public.town2070_chat_moderation(visitor_id)
  values (p_visitor_id)
  on conflict (visitor_id) do nothing;

  select * into v_row
  from public.town2070_chat_moderation
  where visitor_id = p_visitor_id
  for update;

  if v_row.blocked_until is not null and v_row.blocked_until > v_now then
    return jsonb_build_object(
      'blocked', true,
      'violation', false,
      'violation_count', v_row.violation_count,
      'blocked_until', v_row.blocked_until
    );
  end if;

  v_count := v_row.violation_count;
  v_blocked_until := null;

  if p_violation then
    if v_row.window_started_at < v_now - interval '24 hours' then
      v_count := 0;
    end if;
    v_count := v_count + 1;
    if v_count >= 3 then
      v_blocked_until := v_now + interval '60 seconds';
    end if;
  end if;

  update public.town2070_chat_moderation
  set violation_count = v_count,
      window_started_at = case
        when p_violation and v_row.window_started_at < v_now - interval '24 hours'
        then v_now else v_row.window_started_at end,
      blocked_until = v_blocked_until,
      updated_at = v_now
  where visitor_id = p_visitor_id;

  return jsonb_build_object(
    'blocked', v_blocked_until is not null,
    'violation', p_violation,
    'violation_count', v_count,
    'blocked_until', v_blocked_until
  );
end;
$$;

revoke all on function public.town2070_chat_moderation(uuid, boolean) from public, anon, authenticated;
grant execute on function public.town2070_chat_moderation(uuid, boolean) to service_role;
