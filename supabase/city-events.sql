-- TOWN 2070 도시 사건·뉴스 및 시민 반응 기록
-- 기존 시민/좋아요/도시 설정 데이터에는 영향을 주지 않습니다.
CREATE TABLE IF NOT EXISTS public.town2070_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) <= 120),
  category text NOT NULL DEFAULT '공지',
  icon text NOT NULL DEFAULT '📢',
  content text NOT NULL,
  published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.town2070_event_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.town2070_events(id) ON DELETE CASCADE,
  citizen_name text NOT NULL,
  reaction text NOT NULL,
  comment text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT town2070_event_reactions_event_citizen_unique UNIQUE (event_id, citizen_name)
);

ALTER TABLE public.town2070_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.town2070_event_reactions ENABLE ROW LEVEL SECURITY;
GRANT ALL PRIVILEGES ON TABLE public.town2070_events TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.town2070_event_reactions TO service_role;
