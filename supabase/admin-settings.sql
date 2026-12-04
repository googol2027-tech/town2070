-- TOWN 2070 관리자 설정 저장 테이블
-- Supabase SQL Editor에서 실행해도 기존 데이터는 삭제하지 않습니다.
CREATE TABLE IF NOT EXISTS public.town2070_admin_settings (
  id integer PRIMARY KEY,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.town2070_admin_settings ENABLE ROW LEVEL SECURITY;
