-- TOWN 2070 문의 관리 확장
-- 기존 문의와 비밀번호 해시는 보존합니다. AI 자동 답변은 새 문의에 저장하지 않습니다.
alter table public.town2070_inquiries
  add column if not exists admin_reply text,
  add column if not exists admin_replied_at timestamptz;

create table if not exists public.town2070_inquiry_ai_logs (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid references public.town2070_inquiries(id) on delete set null,
  reference text,
  category text,
  title text,
  message text,
  error_message text not null,
  created_at timestamptz not null default now()
);
create index if not exists town2070_inquiry_ai_logs_created_idx
  on public.town2070_inquiry_ai_logs(created_at desc);
alter table public.town2070_inquiry_ai_logs enable row level security;
revoke all on public.town2070_inquiry_ai_logs from anon, authenticated;
grant all privileges on public.town2070_inquiry_ai_logs to service_role;
