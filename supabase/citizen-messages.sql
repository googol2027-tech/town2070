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

-- Update the public archive notice and insert the private citizen message in one transaction.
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
  changed public.town2070_archive_comments%rowtype;
  sent boolean := false;
begin
  select * into target
    from public.town2070_archive_comments
    where id = p_comment_id
    for update;
  if not found then
    raise exception 'COMMENT_NOT_FOUND';
  end if;
  if target.author_profile_username = '__town2070_system_deleted__' then
    raise exception 'COMMENT_ALREADY_DELETED';
  end if;

  update public.town2070_archive_comments
  set author_name = 'TOWN 2070',
      author_type = 'citizen',
      citizenship_type = null,
      author_avatar = null,
      author_profile_username = '__town2070_system_deleted__',
      comment = '해당 검수 의견은 운영 및 검수 기준에 따라 삭제되었습니다.',
      moderation_reason = target.comment,
      is_private = false,
      owner_account_id = null,
      owner_device_hash = null,
      status = 'visible',
      updated_at = now()
  where id = p_comment_id
  returning * into changed;

  if target.owner_account_id is not null then
    insert into public.town2070_citizen_messages
      (recipient_account_id, source_comment_id, subject, body)
    values
      (target.owner_account_id, target.id, p_message_subject, p_message_body);
    sent := true;
  end if;

  return jsonb_build_object(
    'deleted', true,
    'notice_created', true,
    'notification_sent', sent,
    'comment_id', changed.id
  );
end;
$$;
revoke all on function public.town2070_admin_delete_archive_comment(uuid,text,text) from public, anon, authenticated;
grant execute on function public.town2070_admin_delete_archive_comment(uuid,text,text) to service_role;
