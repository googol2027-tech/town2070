-- Prospective citizens (citizenship_type = 'none') are allowed to post archive reviews.
-- This aligns the database constraint with api/admin.js, which permits none/general/special.
alter table public.town2070_archive_comments
  drop constraint if exists town2070_archive_comments_citizenship_type_check;

alter table public.town2070_archive_comments
  add constraint town2070_archive_comments_citizenship_type_check
  check (citizenship_type is null or citizenship_type in ('none', 'general', 'special'));
