-- TOWN 2070: Supabase Storage Cached Egress investigation
-- Read-only audit. Run in Supabase SQL Editor; this does not modify or delete files.

-- 1) Total object count and stored bytes by bucket.
select
  b.id as bucket_id,
  b.name as bucket_name,
  count(o.id) as object_count,
  coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0) as total_bytes,
  round(coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0) / 1024.0 / 1024.0, 2) as total_mib
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
group by b.id, b.name
order by total_bytes desc;

-- 2) Largest individual objects across every bucket.
select
  bucket_id,
  name,
  coalesce((metadata ->> 'size')::bigint, 0) as size_bytes,
  round(coalesce((metadata ->> 'size')::bigint, 0) / 1024.0 / 1024.0, 2) as size_mib,
  metadata ->> 'mimetype' as mime_type,
  metadata ->> 'cacheControl' as cache_control_metadata,
  created_at,
  updated_at
from storage.objects
order by coalesce((metadata ->> 'size')::bigint, 0) desc
limit 100;
