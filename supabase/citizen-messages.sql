-- Pending notices shown in the author's next authenticated session.
create table if not exists public.town2070_citizen_login_notices (
  id uuid primary key default gen_random_uuid(),
  recipient_account_id uuid not null references public.town2070_citizen_accounts(id) on delete cascade,
  source_comment_id uuid,
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  constraint town2070_citizen_login_notices_title_length check (char_length(title) between 1 and 160),
  constraint town2070_citizen_login_notices_body_length check (char_length(body) between 1 and 5000)
);
create unique index if not exists town2070_citizen_login_notices_source_uidx
  on public.town2070_citizen_login_notices(source_comment_id)
  where source_comment_id is not null;
create index if not exists town2070_citizen_login_notices_pending_idx
  on public.town2070_citizen_login_notices(recipient_account_id, created_at)
  where acknowledged_at is null;
alter table public.town2070_citizen_login_notices enable row level security;
revoke all on public.town2070_citizen_login_notices from public, anon, authenticated;
grant select, insert, update, delete on public.town2070_citizen_login_notices to service_role;

-- Private citizen inbox for archive moderation notices.
create table if not exists public.town2070_citizen_messages (
  id uuid primary key default gen_random_uuid(),
  recipient_account_id uuid not null references public.town2070_citizen_accounts(id) on delete cascade,
  source_comment_id uuid,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint town2070_citizen_messages_subject_length check (char_length(subject) between 1 and 160),
  constraint town2070_citizen_messages_body_length check (char_length(body) between 1 and 5000)
);
create unique index if not exists town2070_citizen_messages_source_comment_uidx
  on public.town2070_citizen_messages(source_comment_id)
  where source_comment_id is not null;
create index if not exists town2070_citizen_messages_recipient_created_idx
  on public.town2070_citizen_messages(recipient_account_id, created_at desc);

alter table public.town2070_citizen_messages enable row level security;
revoke all on public.town2070_citizen_messages from public, anon, authenticated;
grant select, insert, update, delete on public.town2070_citizen_messages to service_role;

-- Remove legacy public deletion-notice rows only. Preserve their replies by lifting them
-- to the deleted row's parent before deleting the marker rows.
update public.town2070_archive_comments as child
set parent_id = legacy.parent_id
from public.town2070_archive_comments as legacy
where child.parent_id = legacy.id
  and legacy.author_profile_username = '__town2070_system_deleted__';

delete from public.town2070_archive_comments
where author_profile_username = '__town2070_system_deleted__';

-- Clean up old resolved notices that the previous delete function detached
-- from their deleted top-level comments by promoting them to standalone rows.
-- Preserve any replies to those notices before removing the system rows.
update public.town2070_archive_comments as child
set parent_id = null
from public.town2070_archive_comments as orphan_notice
where child.parent_id = orphan_notice.id
  and orphan_notice.parent_id is null
  and orphan_notice.author_profile_username = '__town2070_system_resolved__';

delete from public.town2070_archive_comments
where parent_id is null
  and author_profile_username = '__town2070_system_resolved__';

-- Permanently delete the archive comment and privately notify its author in one transaction.
create or replace function public.town2070_admin_delete_archive_comment(
  p_comment_id uuid,
  p_message_subject text,
  p_message_body text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.town2070_archive_comments%rowtype;
  recipient_id uuid;
  notice_created boolean := false;
begin
  select * into target from public.town2070_archive_comments
    where id = p_comment_id for update;
  if not found then
    raise exception 'COMMENT_NOT_FOUND';
  end if;

  recipient_id := target.owner_account_id;
  if recipient_id is null then
    select id into recipient_id
      from public.town2070_citizen_accounts
      where username_key in (
        lower(btrim(coalesce(target.author_profile_username, ''))),
        lower(btrim(coalesce(target.author_name, '')))
      )
      order by case
        when username_key = lower(btrim(coalesce(target.author_profile_username, ''))) then 0
        else 1
      end
      limit 1;
  end if;

  -- Remove the moderation team's automatic resolved reply with the deleted comment.
  update public.town2070_archive_comments as child
    set parent_id = target.parent_id
    from public.town2070_archive_comments as system_reply
    where child.parent_id = system_reply.id
      and system_reply.parent_id = target.id
      and system_reply.author_profile_username = '__town2070_system_resolved__';

  delete from public.town2070_archive_comments
    where parent_id = target.id
      and author_profile_username = '__town2070_system_resolved__';

  -- Preserve ordinary citizen replies before deleting the parent.
  update public.town2070_archive_comments
    set parent_id = target.parent_id
    where parent_id = target.id;

  delete from public.town2070_archive_comments where id = target.id;

  if recipient_id is not null then
    insert into public.town2070_citizen_login_notices
      (recipient_account_id, source_comment_id, title, body)
    values
      (recipient_id, target.id, p_message_subject, p_message_body)
    on conflict (source_comment_id) where source_comment_id is not null do nothing;
    notice_created := found;
  end if;

  return jsonb_build_object(
    'deleted', true,
    'notice_created', false,
    'notification_created', notice_created,
    'comment_id', target.id
  );
end;
$$;
revoke all on function public.town2070_admin_delete_archive_comment(uuid,text,text) from public, anon, authenticated;
grant execute on function public.town2070_admin_delete_archive_comment(uuid,text,text) to service_role;
