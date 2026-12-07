-- TOWN 2070 문의하기 저장소. 공개 API는 INSERT만 수행하며, 조회·수정은 관리자 서버(service_role)에서만 수행합니다.
create table if not exists public.town2070_inquiries (
 id uuid primary key default gen_random_uuid(),
 reference text generated always as ('T2070-' || upper(substr(replace(id::text,'-',''),1,10))) stored,
 category text not null,
 display_name text,
 account_username text,
 title text not null,
 message text not null,
 ai_answer text,
 status text not null default 'new' check(status in ('new','in_review','resolved','rejected')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index if not exists town2070_inquiries_reference_idx on public.town2070_inquiries(reference);
create index if not exists town2070_inquiries_created_idx on public.town2070_inquiries(created_at desc);
alter table public.town2070_inquiries enable row level security;
revoke all on public.town2070_inquiries from anon,authenticated;
grant all privileges on public.town2070_inquiries to service_role;
