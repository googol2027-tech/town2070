# TOWN 2070 관리자 기반 파일

## 포함 파일
- `admin/index.html`: 관리자 로그인 및 설정 편집 UI
- `api/admin.js`: 로그인 세션 및 설정 저장 API
- `supabase/admin-settings.sql`: 설정 저장 테이블

## 아직 완료되지 않은 부분
이 파일들은 관리자 인증과 설정 저장의 기반입니다. 메인 `index.html`이 이 설정을 불러와 배너/메뉴/시민 렌더링에 적용하도록 연결하는 작업이 추가로 필요합니다. 이 패키지만 업로드해도 메인 화면에 설정이 자동 반영되는 것은 아닙니다.

## 설치 순서
1. 파일을 저장소에 같은 경로로 업로드합니다.
2. Supabase SQL Editor에서 `supabase/admin-settings.sql`을 실행합니다.
3. Vercel 환경변수에 다음 값을 추가합니다.
   - `ADMIN_USERNAME`: 관리자 로그인 아이디
   - `ADMIN_PASSWORD`: 강력하고 고유한 관리자 비밀번호
   - `ADMIN_SESSION_SECRET`: 최소 32자 이상의 무작위 비밀 문자열
   - 기존 `SUPABASE_URL`, `SUPABASE_SECRET_KEY` 유지
4. Vercel을 재배포합니다.
5. `https://town2070.vercel.app/admin/` 접속

주의: GitHub 저장소가 Public이므로 비밀번호나 Supabase Secret Key를 코드에 절대 입력하지 마세요.
