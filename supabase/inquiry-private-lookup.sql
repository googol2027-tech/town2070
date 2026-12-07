-- 타운 2070 비공개 문의 열람 비밀번호
-- Supabase SQL Editor에서 한 번 실행하세요.
alter table public.town2070_inquiries
  add column if not exists password_hash text;

comment on column public.town2070_inquiries.password_hash is
  '문의 작성자가 설정한 비공개 열람 비밀번호의 scrypt 해시(원문 저장 금지)';
