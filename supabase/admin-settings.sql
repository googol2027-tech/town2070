-- TOWN 2070 관리자 설정 테이블 및 관리자 API 권한
-- 기존 설정과 좋아요 기록은 삭제하거나 초기화하지 않습니다.
CREATE TABLE IF NOT EXISTS public.town2070_admin_settings (
  id integer PRIMARY KEY,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.town2070_admin_settings ENABLE ROW LEVEL SECURITY;

-- 서버의 service-role 키를 사용하는 관리자 API에만 쓰기 권한을 부여합니다.
GRANT ALL PRIVILEGES ON TABLE public.town2070_admin_settings TO service_role;
GRANT SELECT, UPDATE, DELETE ON TABLE public.citizen_likes TO service_role;
