-- Run once in the Supabase SQL Editor for TOWN 2070 image uploads.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'town2070-assets',
  'town2070-assets',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']::text[]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
