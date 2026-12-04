-- TOWN 2070 관리자 설정 저장 테이블
-- 기존 설정 데이터는 삭제하거나 초기화하지 않습니다.
CREATE TABLE IF NOT EXISTS public.town2070_admin_settings (
  id integer PRIMARY KEY,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.town2070_admin_settings ENABLE ROW LEVEL SECURITY;

-- 서버의 SUPABASE_SECRET_KEY로 실행되는 관리자 API에 테이블 권한 부여.
-- anon/authenticated 사용자에게는 직접 접근 권한을 부여하지 않습니다.
GRANT ALL PRIVILEGES ON TABLE public.town2070_admin_settings TO service_role;
