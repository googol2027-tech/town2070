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
  sent boolean := false;
begin
  delete from public.town2070_archive_comments
    where id = p_comment_id
    returning * into target;
  if not found then
    raise exception 'COMMENT_NOT_FOUND';
  end if;

  if target.owner_account_id is not null then
    insert into public.town2070_citizen_messages
      (recipient_account_id, source_comment_id, subject, body)
    values
      (target.owner_account_id, target.id, p_message_subject, p_message_body);
    sent := true;
  end if;

  return jsonb_build_object(
    'deleted', true,
    'notice_created', false,
    'notification_sent', sent,
    'comment_id', target.id
  );
end;
$$;
revoke all on function public.town2070_admin_delete_archive_comment(uuid,text,text) from public, anon, authenticated;
grant execute on function public.town2070_admin_delete_archive_comment(uuid,text,text) to service_role;
