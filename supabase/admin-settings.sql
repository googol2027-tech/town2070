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
DO $$
BEGIN
  IF to_regclass('public.citizen_likes') IS NOT NULL THEN
    GRANT SELECT, UPDATE, DELETE ON TABLE public.citizen_likes TO service_role;
  END IF;
END
$$;

-- 책 페이지별 시민·방문자 검수 의견
CREATE TABLE IF NOT EXISTS public.town2070_archive_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_type text NOT NULL CHECK (item_type IN ('library', 'publication')),
  item_id text NOT NULL,
  page_number integer NOT NULL CHECK (page_number BETWEEN 1 AND 100),
  visitor_id text NOT NULL,
  author_name text NOT NULL CHECK (char_length(author_name) BETWEEN 1 AND 40),
  author_type text NOT NULL CHECK (author_type IN ('citizen', 'visitor')),
  comment text NOT NULL CHECK (char_length(comment) BETWEEN 3 AND 1200),
  status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS town2070_archive_comments_item_page_idx
  ON public.town2070_archive_comments (item_type, item_id, page_number, created_at);
CREATE INDEX IF NOT EXISTS town2070_archive_comments_visitor_time_idx
  ON public.town2070_archive_comments (visitor_id, created_at DESC);
ALTER TABLE public.town2070_archive_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.town2070_archive_comments FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.town2070_archive_comments TO service_role;
