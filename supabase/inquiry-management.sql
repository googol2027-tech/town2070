-- TOWN 2070 문의 관리 확장
-- 기존 문의와 비밀번호 해시는 보존합니다. AI 자동 답변은 새 문의에 저장하지 않습니다.
alter table public.town2070_inquiries
  add column if not exists admin_reply text,
  add column if not exists admin_replied_at timestamptz;

create table if not exists public.town2070_inquiry_ai_logs (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid references public.town2070_inquiries(id) on delete cascade,
  reference text,
  category text,
  title text,
  message text,
  status text not null default 'failed' check (status in ('success','failed')),
  ai_answer text,
  error_message text,
  created_at timestamptz not null default now()
);
create index if not exists town2070_inquiry_ai_logs_created_idx
  on public.town2070_inquiry_ai_logs(created_at desc);
alter table public.town2070_inquiry_ai_logs enable row level security;
revoke all on public.town2070_inquiry_ai_logs from anon, authenticated;
grant all privileges on public.town2070_inquiry_ai_logs to service_role;

-- 문의 작성 단계에서 공통 콘텐츠 필터가 차단한 기록(관리자 전용)
create table if not exists public.town2070_inquiry_moderation_logs (
  id uuid primary key default gen_random_uuid(),
  category text,
  title text,
  message text,
  reason text not null,
  created_at timestamptz not null default now()
);
create index if not exists town2070_inquiry_moderation_logs_created_idx
  on public.town2070_inquiry_moderation_logs(created_at desc);
alter table public.town2070_inquiry_moderation_logs enable row level security;
revoke all on public.town2070_inquiry_moderation_logs from anon, authenticated;
grant all privileges on public.town2070_inquiry_moderation_logs to service_role;

-- 이미 테이블이 존재하는 환경에도 로그의 문의 연결을 CASCADE로 맞춥니다.
alter table public.town2070_inquiry_ai_logs
  drop constraint if exists town2070_inquiry_ai_logs_inquiry_id_fkey;
alter table public.town2070_inquiry_ai_logs
  add constraint town2070_inquiry_ai_logs_inquiry_id_fkey
  foreign key (inquiry_id) references public.town2070_inquiries(id) on delete cascade;

-- 기존 로그 테이블이 먼저 생성된 환경을 위한 호환 컬럼 보강
alter table public.town2070_inquiry_ai_logs
  add column if not exists status text not null default 'failed',
  add column if not exists ai_answer text;
alter table public.town2070_inquiry_ai_logs
  alter column error_message drop not null;
