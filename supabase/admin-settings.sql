CREATE TABLE public.town2070_admin_settings (
    id INTEGER PRIMARY KEY,
    config JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.town2070_admin_settings ENABLE ROW LEVEL SECURITY;
