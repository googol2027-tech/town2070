-- TOWN 2070 시민권 단계·일일 대화·메시지함 확장
-- 기존 시민 계정, 출석, 대화 기록은 삭제하지 않습니다.

-- 대화 횟수가 아닌 '대화가 있었던 서로 다른 한국 날짜'를 집계합니다.
create table if not exists public.town2070_citizen_conversation_days (
  account_id uuid not null references public.town2070_citizen_accounts(id) on delete cascade,
  conversation_date date not null,
  created_at timestamptz not null default now(),
  primary key (account_id, conversation_date)
);
insert into public.town2070_citizen_conversation_days(account_id, conversation_date)
select account_id, (created_at at time zone 'Asia/Seoul')::date
from public.town2070_citizen_conversations
group by account_id, (created_at at time zone 'Asia/Seoul')::date
on conflict (account_id, conversation_date) do nothing;

-- 관리자 테스트용 진행도는 실제 출석·대화 기록과 분리합니다.
create table if not exists public.town2070_citizen_test_progress (
  account_id uuid not null references public.town2070_citizen_accounts(id) on delete cascade,
  stage text not null check (stage in ('general','special')),
  day_no integer not null check (day_no between 1 and 30),
  activity_type text not null default 'both' check (activity_type in ('both','attendance','conversation')),
  created_at timestamptz not null default now()
);
alter table public.town2070_citizen_test_progress
  add column if not exists activity_type text not null default 'both';
alter table public.town2070_citizen_test_progress
  drop constraint if exists town2070_citizen_test_progress_pkey;
alter table public.town2070_citizen_test_progress
  add constraint town2070_citizen_test_progress_pkey primary key (account_id, stage, activity_type, day_no);
alter table public.town2070_citizen_test_progress
  drop constraint if exists town2070_citizen_test_progress_activity_type_check;
alter table public.town2070_citizen_test_progress
  add constraint town2070_citizen_test_progress_activity_type_check
  check (activity_type in ('both','attendance','conversation'));

alter table public.town2070_citizen_conversation_days enable row level security;
alter table public.town2070_citizen_test_progress enable row level security;
revoke all on public.town2070_citizen_conversation_days from public, anon, authenticated;
revoke all on public.town2070_citizen_test_progress from public, anon, authenticated;
grant all privileges on public.town2070_citizen_conversation_days to service_role;
grant all privileges on public.town2070_citizen_test_progress to service_role;

-- 기존 시민 메시지 테이블을 관리자↔시민 양방향 대화함으로 확장합니다.
alter table public.town2070_citizen_messages
  add column if not exists sender_type text not null default 'admin',
  add column if not exists message_kind text not null default 'admin_message',
  add column if not exists parent_message_id uuid references public.town2070_citizen_messages(id) on delete set null,
  add column if not exists admin_read_at timestamptz;

alter table public.town2070_citizen_messages
  drop constraint if exists town2070_citizen_messages_sender_type_check;
alter table public.town2070_citizen_messages
  add constraint town2070_citizen_messages_sender_type_check
  check (sender_type in ('admin','citizen'));
alter table public.town2070_citizen_messages
  drop constraint if exists town2070_citizen_messages_message_kind_check;
alter table public.town2070_citizen_messages
  add constraint town2070_citizen_messages_message_kind_check
  check (message_kind in ('admin_message','special_invitation','citizen_reply','citizenship_issued'));

create unique index if not exists town2070_citizen_messages_special_invitation_uidx
  on public.town2070_citizen_messages(recipient_account_id)
  where message_kind = 'special_invitation' and sender_type = 'admin';
create index if not exists town2070_citizen_messages_admin_inbox_idx
  on public.town2070_citizen_messages(sender_type, admin_read_at, created_at desc);

-- 관리자 테스트 버튼: 7/7 또는 30/30 진행도를 실제 이력과 분리해 한 번에 채웁니다.
drop function if exists public.town2070_admin_fill_citizen_progress(uuid,text);
create or replace function public.town2070_admin_fill_citizen_progress(
  p_account_id uuid,
  p_stage text,
  p_attendance_days integer,
  p_conversation_days integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  max_days integer;
begin
  if p_stage = 'general' then
    max_days := 7;
    if not exists (select 1 from public.town2070_citizen_accounts where id = p_account_id and status = 'active' and citizenship_type = 'none') then
      raise exception 'GENERAL_TEST_REQUIRES_RESIDENT';
    end if;
  elsif p_stage = 'special' then
    max_days := 30;
    if not exists (select 1 from public.town2070_citizen_accounts where id = p_account_id and status = 'active' and citizenship_type = 'general') then
      raise exception 'SPECIAL_TEST_REQUIRES_GENERAL_CITIZEN';
    end if;
  else
    raise exception 'INVALID_STAGE';
  end if;

  if p_attendance_days is null or p_conversation_days is null
     or p_attendance_days < 0 or p_conversation_days < 0
     or p_attendance_days > max_days or p_conversation_days > max_days then
    raise exception 'INVALID_TEST_DAY_RANGE';
  end if;

  delete from public.town2070_citizen_test_progress
   where account_id = p_account_id and stage = p_stage;

  insert into public.town2070_citizen_test_progress(account_id, stage, day_no, activity_type)
  select p_account_id, p_stage, n, 'attendance'
    from generate_series(1, p_attendance_days) as n;

  insert into public.town2070_citizen_test_progress(account_id, stage, day_no, activity_type)
  select p_account_id, p_stage, n, 'conversation'
    from generate_series(1, p_conversation_days) as n;

  return jsonb_build_object('attendanceDays',p_attendance_days,'conversationDays',p_conversation_days,'stage',p_stage);
end;
$$;
revoke all on function public.town2070_admin_fill_citizen_progress(uuid,text,integer,integer) from public, anon, authenticated;
grant execute on function public.town2070_admin_fill_citizen_progress(uuid,text,integer,integer) to service_role;

-- 관리자 시민 계정 목록에서 단계별 진행도와 메시지함 안 읽은 수를 한 번에 조회합니다.
drop function if exists public.town2070_admin_citizen_progress();
create or replace function public.town2070_admin_citizen_progress()
returns table (
  account_id uuid,
  attendance_days integer,
  conversation_days integer,
  special_attendance_days integer,
  special_conversation_days integer,
  test_general_attendance_days integer,
  test_general_conversation_days integer,
  test_special_attendance_days integer,
  test_special_conversation_days integer,
  unread_citizen_messages integer,
  unread_admin_messages integer
)
language sql
security definer
set search_path = public
as $$
  select
    a.id,
    (select count(*)::integer from public.town2070_citizen_attendance v where v.account_id = a.id),
    (select count(*)::integer from public.town2070_citizen_conversation_days c where c.account_id = a.id),
    (select count(*)::integer from public.town2070_citizen_attendance v
      where v.account_id = a.id
        and v.visit_date > coalesce((a.citizenship_issued_at at time zone 'Asia/Seoul')::date, (a.created_at at time zone 'Asia/Seoul')::date)),
    (select count(*)::integer from public.town2070_citizen_conversation_days c
      where c.account_id = a.id
        and c.conversation_date > coalesce((a.citizenship_issued_at at time zone 'Asia/Seoul')::date, (a.created_at at time zone 'Asia/Seoul')::date)),
    (select count(*)::integer from public.town2070_citizen_test_progress t where t.account_id = a.id and t.stage = 'general' and t.activity_type in ('both','attendance')),
    (select count(*)::integer from public.town2070_citizen_test_progress t where t.account_id = a.id and t.stage = 'general' and t.activity_type in ('both','conversation')),
    (select count(*)::integer from public.town2070_citizen_test_progress t where t.account_id = a.id and t.stage = 'special' and t.activity_type in ('both','attendance')),
    (select count(*)::integer from public.town2070_citizen_test_progress t where t.account_id = a.id and t.stage = 'special' and t.activity_type in ('both','conversation')),
    (select count(*)::integer from public.town2070_citizen_messages m where m.recipient_account_id = a.id and m.sender_type = 'admin' and m.read_at is null),
    (select count(*)::integer from public.town2070_citizen_messages m where m.recipient_account_id = a.id and m.sender_type = 'citizen' and m.admin_read_at is null)
  from public.town2070_citizen_accounts a
  order by a.created_at desc;
$$;
revoke all on function public.town2070_admin_citizen_progress() from public, anon, authenticated;
grant execute on function public.town2070_admin_citizen_progress() to service_role;


-- 메시지 대화 묶음 삭제: 선택한 메시지의 상위 루트와 모든 하위 답장을 함께 삭제합니다.
create or replace function public.town2070_admin_delete_citizen_message_thread(p_message_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  root_id uuid;
  deleted_count integer;
begin
  with recursive ancestors(id, parent_message_id) as (
    select id, parent_message_id
      from public.town2070_citizen_messages
     where id = p_message_id
    union all
    select parent.id, parent.parent_message_id
      from public.town2070_citizen_messages parent
      join ancestors child on child.parent_message_id = parent.id
  )
  select id into root_id
    from ancestors
   where parent_message_id is null
   limit 1;

  if root_id is null then
    raise exception 'MESSAGE_NOT_FOUND';
  end if;

  with recursive descendants(id) as (
    select root_id
    union all
    select child.id
      from public.town2070_citizen_messages child
      join descendants parent on child.parent_message_id = parent.id
  )
  delete from public.town2070_citizen_messages
   where id in (select id from descendants);

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;
revoke all on function public.town2070_admin_delete_citizen_message_thread(uuid) from public, anon, authenticated;
grant execute on function public.town2070_admin_delete_citizen_message_thread(uuid) to service_role;
