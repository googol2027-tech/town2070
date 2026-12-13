TOWN 2070 — Cloudflare migration branch

공식 공개 주소
- 홈페이지: https://town2070.figured.workers.dev/
- 관리자: https://town2070.figured.workers.dev/admin/

운영 구조
- Cloudflare Workers: 서버 API 및 요청 처리
- Workers Static Assets: 홈페이지 정적 파일과 도서 JSON 제공
- Cloudflare D1: Cloudflare 사이트의 애플리케이션 데이터
- Google Gemini API: 문의 자동 안내 답변 생성
- 비밀키는 Cloudflare Worker Secrets에서 관리하며 GitHub 코드나 문서에 입력하지 않습니다.

개발
- 대상 브랜치: cloudflare-migration
- 설정 파일: wrangler.jsonc
- Worker 진입점: worker.js
- 문의 AI 지식 원본: .github/town2070-knowledge/
- 문의 AI에 포함되는 빌드 시점 복사본: lib/knowledge-base.js
- 원본 지식 문서를 수정하면 lib/knowledge-base.js도 함께 동기화해야 합니다.
- 상세한 마이그레이션 범위와 제한사항은 CLOUDFLARE-MIGRATION.md를 확인합니다.

주의
- main 브랜치와 기존 Vercel/Supabase 운영 환경은 별도입니다. 명시적 승인 없이 수정하거나 전환하지 않습니다.
- API 키, 관리자 비밀번호, 세션 서명키 등 Secret 값을 저장소나 대화에 기록하지 않습니다.
