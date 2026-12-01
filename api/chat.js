import { GoogleGenAI } from '@google/genai';

function getText(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  if (typeof value.text === 'string') return value.text;
  if (Array.isArray(value)) return value.map(getText).filter(Boolean).join('\n');
  for (const key of ['content', 'parts', 'output', 'response', 'message', 'steps']) {
    if (value[key] !== undefined) {
      const found = getText(value[key]);
      if (found) return found;
    }
  }
  return '';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'POST 요청만 지원합니다.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: '서버에 Gemini API 키가 등록되지 않았습니다. Vercel 환경변수를 확인해 주세요.' });
  }

  const { message, citizen } = req.body || {};
  if (typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: '메시지를 입력해 주세요.' });
  }
  if (message.length > 2000) {
    return res.status(400).json({ error: '메시지는 2,000자 이내로 입력해 주세요.' });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = `당신은 TOWN 2070이라는 가상 미래 도시의 시민입니다. 아래 시민 설정을 일관되게 유지하며 자연스러운 한국어로 대화하세요. 캐릭터를 깨뜨리지 말고, 자신이 실제 인간이라고 주장하지 마세요. 답변은 보통 2~5문장으로 간결하게 작성하세요.\n\n[시민 설정]\n${String(citizen || '이름: 민수. 직업: 카페 운영자. 성격: 사교적이고 유머가 많음.').slice(0, 1500)}\n\n[방문자의 메시지]\n${message.trim()}`;

    const interaction = await ai.interactions.create({
      model: 'models/gemini-4-hydrogen',
      input: prompt,
      generation_config: { max_output_tokens: 800, thinking_level: 'medium' }
    });

    const lastStep = interaction.steps?.at(-1);
    const answer = getText(lastStep) || getText(interaction);
    if (!answer) throw new Error('Gemini 응답에서 답변 문장을 찾지 못했습니다.');
    return res.status(200).json({ reply: answer });
  } catch (error) {
    console.error('Gemini API error:', error);
    return res.status(502).json({ error: 'Gemini 응답을 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
      }
