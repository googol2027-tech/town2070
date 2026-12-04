create table if not exists public.town2070_admin_settings (
  id integer primary key check (id = 1),
  config jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.town2070_admin_settings enable row level security;

-- 브라우저에서 직접 읽거나 쓸 수 없도록 정책을 만들지 않습니다.
-- 서버의 SUPABASE_SECRET_KEY를 사용하는 /api/admin.js만 접근합니다.
