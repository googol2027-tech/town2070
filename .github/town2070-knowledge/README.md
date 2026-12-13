# TOWN 2070 AI 지식 베이스

이 비공개 문서 디렉터리는 TOWN 2070 문의 안내 AI 운영을 위해 관리자가 검토·유지하는 내부 지식 자료입니다. Cloudflare 마이그레이션 브랜치에서는 `api/inquiry-d1.js`가 `lib/knowledge-base.js`에 포함된 시민 안내용 문서 3종을 Gemini 문의 답변 생성 시 참고 자료로 전달합니다. 원본 문서는 이 디렉터리의 `town2070-guide.md`, `ai-guidelines.md`, `faq-troubleshooting.md`이며, 내용을 수정하면 `lib/knowledge-base.js`의 빌드 시점 복사본도 함께 동기화해야 합니다. README 자체는 프롬프트에 포함하지 않습니다.

## 문서 구성
- [홈페이지 및 기능 안내](./town2070-guide.md): 저장소 코드에서 확인한 메뉴, 기능, 계정·문의 흐름
- [AI 답변 원칙](./ai-guidelines.md): 사실성, 개인정보 보호, 안전한 안내 기준
- [자주 묻는 질문과 문제 해결](./faq-troubleshooting.md): 현재 확인 가능한 이용 안내와 오류 대응

## 정확성 및 유지보수 원칙
1. 실제 코드에서 확인된 동작과 운영자가 별도로 확정해야 할 정책을 구분합니다.
2. 관리자 설정이나 데이터베이스에 따라 달라지는 값은 고정된 사실처럼 안내하지 않습니다.
3. 현재 상태를 조회하는 API가 없는 정보(예: 특정 계정의 상태, 개별 문의 처리 현황)는 추측하지 않습니다.
4. 홈페이지 기능이 변경되면 관련 문서를 함께 갱신합니다.
5. `town2070-guide.md`, `ai-guidelines.md`, `faq-troubleshooting.md`는 Gemini 문의 답변 생성 시 참고 자료로 전달됩니다. `README.md`는 관리자용 문서 목록과 유지보수 지침이며 AI 프롬프트에는 포함되지 않습니다. 문서 자체가 관리자 권한이나 실제 계정 처리 권한을 부여하지 않습니다.

## 근거 범위
초기 작성은 `main` 브랜치의 홈페이지 화면(`index.html`), 시민 계정 API(`api/citizen.js`), 문의 API(`api/inquiry.js`, `api/inquiry-lookup.js`), 관리자 API(`api/admin.js`), 인증 및 콘텐츠 정책 모듈(`lib/citizen-auth.js`, `lib/content-moderation.js`)을 기준으로 했습니다.

Cloudflare 마이그레이션 사이트는 https://town2070.figured.workers.dev/ 에서 제공됩니다. 현재 Cloudflare Worker는 Workers Static Assets와 D1을 사용하며, 문의 자동 안내는 Gemini API를 사용합니다. 기존 Vercel/Supabase 관련 자료는 과거 운영 및 마이그레이션 기록일 수 있으므로 현재 Cloudflare 운영 정보와 구분합니다. 확인되지 않은 운영 세부사항은 문서에서 확정하지 않습니다.
