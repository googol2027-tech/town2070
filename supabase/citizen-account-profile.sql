-- TOWN 2070 시민 계정 확장: 닉네임, 프로필 이미지, 시민권 수동 발급/회수
-- 기존 시민 계정과 방문/대화 기록을 삭제하지 않는 추가 마이그레이션입니다.
alter table public.town2070_citizen_accounts
  add column if not exists nickname text,
  add column if not exists nickname_key text,
  add column if not exists avatar_data_url text;

update public.town2070_citizen_accounts
set nickname = coalesce(nullif(nickname, ''), username),
    nickname_key = coalesce(nullif(nickname_key, ''), lower(coalesce(nullif(nickname, ''), username)))
where nickname is null or nickname = '' or nickname_key is null or nickname_key = '';

alter table public.town2070_citizen_accounts
  alter column nickname set not null,
  alter column nickname_key set not null;

create unique index if not exists town2070_citizen_accounts_nickname_key_idx
  on public.town2070_citizen_accounts (nickname_key);

alter table public.town2070_citizen_rights_audit
  drop constraint if exists town2070_citizen_rights_audit_action_check;
alter table public.town2070_citizen_rights_audit
  add constraint town2070_citizen_rights_audit_action_check
  check (action in ('grant_general','revoke_general','grant_special','revoke_special','suspend','restore'));
