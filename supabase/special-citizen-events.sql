-- TOWN 2070 특별시민 사건 등록 및 자동 심사 확장
-- 기존 도시 사건과 반응 데이터는 유지합니다.
ALTER TABLE public.town2070_events
  ADD COLUMN IF NOT EXISTS submission_source text NOT NULL DEFAULT 'admin',
  ADD COLUMN IF NOT EXISTS submitted_by_account_id uuid,
  ADD COLUMN IF NOT EXISTS submitted_by_nickname text,
  ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS moderation_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'town2070_events_moderation_status_check'
      AND conrelid = 'public.town2070_events'::regclass
  ) THEN
    ALTER TABLE public.town2070_events
      ADD CONSTRAINT town2070_events_moderation_status_check
      CHECK (moderation_status IN ('approved','pending','blocked'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'town2070_events_submission_source_check'
      AND conrelid = 'public.town2070_events'::regclass
  ) THEN
    ALTER TABLE public.town2070_events
      ADD CONSTRAINT town2070_events_submission_source_check
      CHECK (submission_source IN ('admin','special_citizen'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS town2070_events_moderation_status_created_idx
  ON public.town2070_events (moderation_status, created_at DESC);
CREATE INDEX IF NOT EXISTS town2070_events_submitter_idx
  ON public.town2070_events (submitted_by_account_id, created_at DESC);

ALTER TABLE public.town2070_events ENABLE ROW LEVEL SECURITY;
GRANT ALL PRIVILEGES ON TABLE public.town2070_events TO service_role;
