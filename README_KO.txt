TOWN 2070 + Gemini AI 연결용 파일

포함 파일
- index.html : 기존 TOWN 2070 화면에 Gemini 대화 호출을 연결한 버전
- api/chat.js : Vercel 서버에서 Gemini API를 호출하는 코드
- package.json : 필요한 Google GenAI 라이브러리 정보

중요: Gemini API 키를 HTML이나 이 폴더 안에 넣지 마세요.
Vercel 프로젝트의 Settings > Environment Variables에서
Name: GEMINI_API_KEY
Value: (본인이 보관 중인 새 Gemini API 키)
를 등록해야 합니다. Production, Preview, Development 환경 중 실제 배포에 사용할 환경을 선택하고 저장한 뒤 재배포하세요.

이 폴더의 내용을 GitHub 저장소 town2070의 루트에 업로드/덮어쓰기해야 합니다.

참고: api/chat.js는 사용자가 AI Studio에서 받은 TypeScript 예제의 model 식별자
models/gemini-4-hydrogen 및 Interactions API 방식을 사용합니다. 해당 모델/기능이
계정에서 활성화되어 있지 않으면 API가 오류를 반환할 수 있습니다. 그 경우 AI Studio에서
사용 가능한 모델로 바꿔야 합니다.
