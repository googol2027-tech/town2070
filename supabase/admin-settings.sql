CREATE TABLE public.town2070_admin_settings AS
SELECT
  1::integer AS id,
  '{}'::jsonb AS config,
  now() AS updated_at
WHERE false;

ALTER TABLE public.town2070_admin_settings
ADD PRIMARY KEY (id);

ALTER TABLE public.town2070_admin_settings
ALTER COLUMN config SET NOT NULL;

ALTER TABLE public.town2070_admin_settings
ENABLE ROW LEVEL SECURITY;

DROP TABLE public.test_admin;
