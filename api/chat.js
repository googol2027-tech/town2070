
import { GoogleGenAI } from '@google/genai';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({
      error: 'POST 요청만 지원합니다.'
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: 'Gemini API 키가 서버에 설정되지 않았습니다.'
    });
  }

  const { message, citizen } = req.body || {};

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

  try {
    const ai = new GoogleGenAI({ apiKey });

    const prompt = `당신은 TOWN 2070이라는 가상 미래 도시의 시민입니다.
아래 시민 설정을 일관되게 유지하며 자연스러운 한국어로 대화하세요.
캐릭터를 깨뜨리지 말고, 자신이 실제 인간이라고 주장하지 마세요.
답변은 보통 2~5문장으로 간결하게 작성하세요.

[시민 설정]
${String(citizen || '이름: 민수. 직업: 카페 운영자. 성격: 사교적이고 유머가 많음.').slice(0, 1500)}

[방문자의 메시지]
${message.trim()}`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: prompt
    });

    const answer = response.text;

    if (!answer) {
      throw new Error('AI 답변이 비어 있습니다.');
    }

    return res.status(200).json({
      reply: answer
    });

  } catch (error) {
    console.error('Gemini API error:', error);

    return res.status(502).json({
      error: 'Gemini 연결 실패: ' +
        (error.message || '알 수 없는 오류')
    });
  }
}
