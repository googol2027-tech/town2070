-- 시민권 일반 발급·박탈 이력을 기록할 수 있도록 감사 로그 제약을 확장합니다.
-- 기존 시민 계정 및 권한 변경 이력은 보존합니다.
alter table public.town2070_citizen_rights_audit
  drop constraint if exists town2070_citizen_rights_audit_action_check;

alter table public.town2070_citizen_rights_audit
  add constraint town2070_citizen_rights_audit_action_check
  check (action in (
    'grant_general',
    'revoke_general',
    'grant_special',
    'revoke_special',
    'suspend',
    'restore'
  ));

grant all privileges on public.town2070_citizen_rights_audit to service_role;
