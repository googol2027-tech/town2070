-- TOWN 2070 시민 계정 및 시민권 시스템
-- 기존 방문자 ID, 시민 데이터, 관리자 설정은 변경하거나 삭제하지 않습니다.

create table if not exists public.town2070_citizen_accounts (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  username_key text not null unique,
  password_hash text not null,
  status text not null default 'active' check (status in ('active', 'suspended')),
  citizenship_type text not null default 'none' check (citizenship_type in ('none', 'general', 'special')),
  citizenship_issued_at timestamptz,
  token_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index if not exists town2070_citizen_accounts_username_key_idx
  on public.town2070_citizen_accounts (username_key);

create table if not exists public.town2070_citizen_attendance (
  account_id uuid not null references public.town2070_citizen_accounts(id) on delete cascade,
  visit_date date not null,
  created_at timestamptz not null default now(),
  primary key (account_id, visit_date)
);
create index if not exists town2070_citizen_attendance_date_idx
  on public.town2070_citizen_attendance (visit_date);

-- 대화 본문은 저장하지 않고, 성공적으로 완료된 시민 대화 횟수만 기록합니다.
create table if not exists public.town2070_citizen_conversations (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.town2070_citizen_accounts(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists town2070_citizen_conversations_account_idx
  on public.town2070_citizen_conversations (account_id, created_at desc);

create table if not exists public.town2070_citizen_rights_audit (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.town2070_citizen_accounts(id) on delete cascade,
  actor text not null,
  action text not null check (action in ('grant_special', 'revoke_special', 'suspend', 'restore')),
  previous_type text,
  next_type text,
  created_at timestamptz not null default now()
);
create index if not exists town2070_citizen_rights_audit_account_idx
  on public.town2070_citizen_rights_audit (account_id, created_at desc);

alter table public.town2070_citizen_accounts enable row level security;
alter table public.town2070_citizen_attendance enable row level security;
alter table public.town2070_citizen_conversations enable row level security;
alter table public.town2070_citizen_rights_audit enable row level security;

revoke all on public.town2070_citizen_accounts from anon, authenticated;
revoke all on public.town2070_citizen_attendance from anon, authenticated;
revoke all on public.town2070_citizen_conversations from anon, authenticated;
revoke all on public.town2070_citizen_rights_audit from anon, authenticated;

grant all privileges on public.town2070_citizen_accounts to service_role;
grant all privileges on public.town2070_citizen_attendance to service_role;
grant all privileges on public.town2070_citizen_conversations to service_role;
grant all privileges on public.town2070_citizen_rights_audit to service_role;
