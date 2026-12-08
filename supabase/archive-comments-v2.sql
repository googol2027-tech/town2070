-- Archive comment ownership, replies, privacy, citizen profile and moderation metadata.
-- Apply after archive-comments.sql. Existing comments are retained; legacy ownership is intentionally not inferred.
alter table public.town2070_archive_comments
  add column if not exists parent_id uuid references public.town2070_archive_comments(id) on delete cascade,
  add column if not exists owner_account_id uuid,
  add column if not exists owner_device_hash text,
  add column if not exists citizenship_type text,
  add column if not exists author_avatar text,
  add column if not exists author_profile_username text,
  add column if not exists is_private boolean not null default false,
  add column if not exists moderation_reason text;

create index if not exists town2070_archive_comments_parent_idx
  on public.town2070_archive_comments (parent_id, created_at);
create index if not exists town2070_archive_comments_owner_account_idx
  on public.town2070_archive_comments (owner_account_id, created_at desc);
create index if not exists town2070_archive_comments_owner_device_idx
  on public.town2070_archive_comments (owner_device_hash, created_at desc);

alter table public.town2070_archive_comments
  drop constraint if exists town2070_archive_comments_citizenship_type_check;
alter table public.town2070_archive_comments
  add constraint town2070_archive_comments_citizenship_type_check
  check (citizenship_type is null or citizenship_type in ('general','special'));
