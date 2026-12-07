-- TOWN 2070 시민 인증·가입 제한 정책
-- 로그인 시도 제한과 IP별 가입 슬롯/누적 위반 제한을 Supabase에서 공유합니다.

create table if not exists public.town2070_citizen_auth_rate (
  key_hash text not null,
  action text not null,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0,
  primary key (key_hash, action)
);
create index if not exists town2070_citizen_auth_rate_window_idx
  on public.town2070_citizen_auth_rate (window_started_at);
alter table public.town2070_citizen_auth_rate enable row level security;
revoke all on public.town2070_citizen_auth_rate from anon, authenticated;
grant all privileges on public.town2070_citizen_auth_rate to service_role;

create or replace function public.town2070_check_citizen_auth_rate(
  p_key text, p_action text, p_limit integer, p_window_seconds integer
) returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_attempts integer;
begin
  if p_key !~ '^[0-9a-f]{64}$' or p_action is null or length(p_action) < 1 or length(p_action) > 80
     or p_limit < 1 or p_limit > 100 or p_window_seconds < 30 or p_window_seconds > 86400 then
    raise exception 'Invalid rate limit parameters';
  end if;
  insert into public.town2070_citizen_auth_rate(key_hash,action,window_started_at,attempts)
  values(p_key,p_action,now(),1)
  on conflict(key_hash,action) do update
  set window_started_at=case when public.town2070_citizen_auth_rate.window_started_at <= now()-make_interval(secs=>p_window_seconds) then now() else public.town2070_citizen_auth_rate.window_started_at end,
      attempts=case when public.town2070_citizen_auth_rate.window_started_at <= now()-make_interval(secs=>p_window_seconds) then 1 else public.town2070_citizen_auth_rate.attempts+1 end
  returning attempts into v_attempts;
  delete from public.town2070_citizen_auth_rate where window_started_at < now()-interval '7 days';
  return v_attempts <= p_limit;
end;
$$;
revoke all on function public.town2070_check_citizen_auth_rate(text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.town2070_check_citizen_auth_rate(text,text,integer,integer) to service_role;

create table if not exists public.town2070_citizen_signup_guard (
  ip_hash text primary key,
  attempt_window_started_at timestamptz not null default now(),
  attempts integer not null default 0,
  violation_window_started_at timestamptz not null default now(),
  violations integer not null default 0,
  last_violation_at timestamptz,
  blocked_until timestamptz,
  reserved_until timestamptz,
  last_registered_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.town2070_citizen_signup_guard enable row level security;
revoke all on public.town2070_citizen_signup_guard from anon,authenticated;
grant all privileges on public.town2070_citizen_signup_guard to service_role;

create or replace function public.town2070_reserve_citizen_signup(p_ip_hash text)
returns text language plpgsql security definer set search_path=public,pg_temp
as $$
declare v public.town2070_citizen_signup_guard%rowtype; v_now timestamptz:=now();
begin
 if p_ip_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid IP hash'; end if;
 insert into public.town2070_citizen_signup_guard(ip_hash) values(p_ip_hash) on conflict(ip_hash) do nothing;
 select * into v from public.town2070_citizen_signup_guard where ip_hash=p_ip_hash for update;
 if v.blocked_until is not null and v.blocked_until>v_now then return 'blocked_24h'; end if;
 if v.last_registered_at is not null and v.last_registered_at>v_now-interval '24 hours' then return 'ip_limit'; end if;
 if v.reserved_until is not null and v.reserved_until>v_now then return 'reserved'; end if;
 if v.attempt_window_started_at<=v_now-interval '1 hour' then
   update public.town2070_citizen_signup_guard set attempt_window_started_at=v_now,attempts=0 where ip_hash=p_ip_hash;
   v.attempts:=0;
 end if;
 if v.violation_window_started_at<=v_now-interval '24 hours' then
   update public.town2070_citizen_signup_guard set violation_window_started_at=v_now,violations=0,last_violation_at=null where ip_hash=p_ip_hash;
   v.violations:=0;v.last_violation_at:=null;
 end if;
 if v.attempts>=5 then
   if v.last_violation_at is null or v.last_violation_at<=v_now-interval '1 hour' then
     v.violations:=v.violations+1;
     update public.town2070_citizen_signup_guard
       set violations=v.violations,last_violation_at=v_now,
           blocked_until=case when v.violations>=3 then v_now+interval '24 hours' else blocked_until end,
           updated_at=v_now where ip_hash=p_ip_hash;
   end if;
   if v.violations>=3 then return 'blocked_24h'; end if;
   return 'rate_limited';
 end if;
 update public.town2070_citizen_signup_guard
   set attempts=attempts+1,reserved_until=v_now+interval '10 minutes',updated_at=v_now
   where ip_hash=p_ip_hash;
 return 'allowed';
end;
$$;

create or replace function public.town2070_finish_citizen_signup(p_ip_hash text,p_success boolean)
returns void language plpgsql security definer set search_path=public,pg_temp
as $$
begin
 if p_ip_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid IP hash'; end if;
 update public.town2070_citizen_signup_guard
 set last_registered_at=case when p_success then now() else last_registered_at end,
     reserved_until=null,updated_at=now()
 where ip_hash=p_ip_hash;
end;
$$;
revoke all on function public.town2070_reserve_citizen_signup(text) from public,anon,authenticated;
revoke all on function public.town2070_finish_citizen_signup(text,boolean) from public,anon,authenticated;
grant execute on function public.town2070_reserve_citizen_signup(text) to service_role;
grant execute on function public.town2070_finish_citizen_signup(text,boolean) to service_role;

-- 30일 이상 지난 비활성 정책 기록은 주기적으로 정리 가능
