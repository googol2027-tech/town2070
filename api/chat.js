
import { GoogleGenAI } from '@google/genai';

export default async function handler(req, res) {
  // POST 요청만 허용
  if (req.method !== 'POST') {
    return res.status(405).json({
      error: 'POST 요청만 지원합니다.'
    });
  }

  // Gemini API 키 확인
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: 'Gemini API 키가 서버에 설정되지 않았습니다.'
    });
  }

  const body = req.body || {};

  const message = body.message;
  const mainCitizen = String(body.mainCitizen || '민수');

  const citizens = Array.isArray(body.citizens)
    ? body.citizens.slice(0, 10)
    : [];

  const active = Array.isArray(body.active)
    ? body.active.slice(0, 3)
    : [mainCitizen];

  const history = Array.isArray(body.history)
    ? body.history.slice(-12)
    : [];

  // 입력값 검사
  if (typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({
      error: '메시지를 입력해 주세요.'
    });
  }

  if (message.length > 2000) {
    return res.status(400).json({
      error: '메시지는 2,000자 이내로 입력해 주세요.'
    });
  }

  if (citizens.length === 0) {
    return res.status(400).json({
      error: '시민 정보가 전달되지 않았습니다.'
    });
  }

  try {
    const ai = new GoogleGenAI({
      apiKey
    });

    // 시민 정보 정리
    const profiles = citizens.map(c => ({
      name: String(c.name || '').slice(0, 30),
      job: String(c.job || '').slice(0, 60),
      age: Number(c.age) || 0,
      personality: String(c.personality || '').slice(0, 300),
      bio: String(c.bio || '').slice(0, 300),
      likes: String(c.likes || '').slice(0, 150),
      status: String(c.status || '').slice(0, 60),
      friend: String(c.friend || '').slice(0, 30)
    }));

    const allowedNames = profiles.map(c => c.name);

    if (!allowedNames.includes(mainCitizen)) {
      return res.status(400).json({
        error: '선택한 시민을 찾을 수 없습니다.'
      });
    }

    const safeActive = [
      ...new Set(
        active.filter(name => allowedNames.includes(name))
      )
    ].slice(0, 3);

    const safeHistory = history.map(item => ({
      name: String(item.name || '').slice(0, 30),
      text: String(item.text || '').slice(0, 1000)
    }));

    // AI 대화 프롬프트
    const prompt = `
당신은 TOWN 2070이라는 가상 미래 도시의
시민들과 대화를 진행하는 AI입니다.

당신의 역할은 시민들의 성격, 직업, 관심사,
생활 배경과 인간관계를 바탕으로
자연스러운 대화를 만들어 내는 것입니다.

[시민 데이터]
${JSON.stringify(profiles)}

[대화의 중심 시민]
${mainCitizen}

[현재 참여 중인 시민]
${JSON.stringify(safeActive)}

[이전 대화 기록]
${JSON.stringify(safeHistory)}

[방문자의 새로운 메시지]
${message.trim()}

━━━━━━━━━━━━━━━━━━
시민 행동 규칙
━━━━━━━━━━━━━━━━━━

1. 시민들은 각자 독립적인 성격과 생활을 가진 존재처럼 행동합니다.

2. 처음 선택한 시민을 중심으로 대화를 시작합니다.

3. 방문자가 다른 시민의 이름을 직접 부르지 않아도
   대화 주제와 관련이 있다면 시민이 자발적으로 참여할 수 있습니다.

4. 시민의 직업, 관심사, 경험, 현재 위치,
   친한 시민과의 관계를 고려합니다.

5. 한 번의 대화에서 참여하는 시민은
   최소 1명, 최대 3명입니다.

6. 관련성이 낮은 시민은 억지로 등장시키지 않습니다.

7. 현재 참여 중인 시민도 대화 주제가 바뀌면
   자연스럽게 대화에서 빠질 수 있습니다.

8. 새로운 주제와 관련된 시민이
   기존 참여자를 대신해 등장할 수 있습니다.

9. 시민들은 방문자에게만 답변하지 않아도 됩니다.
   서로의 말에 반응하거나 의견을 주고받을 수 있습니다.

10. 모든 시민이 매번 답변할 필요는 없습니다.

11. 시민마다 고유한 성격과 말투를 유지합니다.

12. 이전 대화 내용을 참고해 이야기를 자연스럽게 이어갑니다.

13. 시민 데이터에 없는 새로운 시민을 만들지 않습니다.

14. 실제로 말하지 않는 시민을 replies에 넣지 않습니다.

15. participants에는 다음 대화에서
    참여할 가능성이 있는 시민을 최대 3명까지 넣습니다.

16. 방문자의 메시지에 대한 답변은
    반드시 한 명 이상 작성합니다.

17. 첫 대화에서는 중심 시민이 반드시 답변합니다.

18. 답변은 자연스러운 한국어로 작성하고
    보통 1~4문장으로 간결하게 유지합니다.

━━━━━━━━━━━━━━━━━━
출력 형식
━━━━━━━━━━━━━━━━━━

반드시 JSON만 출력합니다.
마크다운이나 별도 설명을 붙이지 마세요.

{
  "participants": ["민수", "서연"],
  "replies": [
    {
      "name": "민수",
      "text": "시민의 답변"
    },
    {
      "name": "서연",
      "text": "시민의 답변"
    }
  ]
}

participants에는 다음 대화의 참여 시민을 넣습니다.
replies에는 이번 차례에 실제로 말하는 시민만 넣습니다.
`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: prompt
    });

    const raw = response.text || '';

    if (!raw.trim()) {
      throw new Error('AI 답변이 비어 있습니다.');
    }

    // JSON 코드 블록 제거
    const cleaned = raw
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();

    const result = JSON.parse(cleaned);

    // 시민 이름 검증
    let replies = Array.isArray(result.replies)
      ? result.replies
          .filter(r =>
            r &&
            allowedNames.includes(r.name) &&
            typeof r.text === 'string' &&
            r.text.trim()
          )
          .slice(0, 3)
          .map(r => ({
            name: r.name,
            text: r.text.slice(0, 1000)
          }))
      : [];

    if (replies.length === 0) {
      throw new Error('유효한 시민 답변이 없습니다.');
    }

    // 첫 대화에서는 중심 시민을 포함
    if (
      safeHistory.length === 0 &&
      !replies.some(r => r.name === mainCitizen)
    ) {
      replies[0].name = mainCitizen;
    }

    // 다음 차례 참여자 결정
    let participants = Array.isArray(result.participants)
      ? [
          ...new Set(
            result.participants.filter(name =>
              allowedNames.includes(name)
            )
          )
        ].slice(0, 3)
      : [];

    // 실제 답변한 시민은 참여자에 포함
    replies.forEach(reply => {
      if (
        !participants.includes(reply.name) &&
        participants.length < 3
      ) {
        participants.push(reply.name);
      }
    });

    if (participants.length === 0) {
      participants = [mainCitizen];
    }

    // 프런트엔드로 전달
    return res.status(200).json({
      participants,
      replies
    });

  } catch (error) {
    console.error('Gemini API error:', error);

    return res.status(502).json({
      error: 'Gemini 연결 실패: ' +
        (error.message || '알 수 없는 오류')
    });
  }
}
