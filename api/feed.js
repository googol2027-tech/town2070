import { GoogleGenAI } from '@google/genai';

function getText(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';

  if (typeof value.text === 'string') return value.text;

  if (Array.isArray(value)) {
    return value.map(getText).filter(Boolean).join('\n');
  }

  for (const key of ['content', 'parts', 'output', 'response', 'message', 'steps']) {
    if (value[key] !== undefined) {
      const found = getText(value[key]);
      if (found) return found;
    }
  }

  return '';
}

function cleanString(value, maxLength = 500) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function parseJson(text) {
  const cleaned = String(text || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');

  return JSON.parse(cleaned);
}

function getKoreanTime() {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date());
}

function normalizeCitizens(value) {
  if (!Array.isArray(value)) return [];

  return value
    .filter(c => c && typeof c.name === 'string')
    .slice(0, 20)
    .map(c => ({
      name: cleanString(c.name, 40),
      job: cleanString(c.job, 80),
      age: Number.isFinite(Number(c.age)) ? Number(c.age) : null,
      emoji: cleanString(c.emoji, 8),
      mood: cleanString(c.mood, 80),
      personality: cleanString(c.personality, 500),
      bio: cleanString(c.bio, 700),
      likes: cleanString(c.likes, 200),
      status: cleanString(c.status, 100),
      friend: cleanString(c.friend, 40)
    }))
    .filter(c => c.name);
}

function normalizeRecentFeed(value) {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, 12)
    .map(item => {
      if (Array.isArray(item)) {
        return {
          name: cleanString(item[0], 40),
          time: cleanString(item[1], 20),
          text: cleanString(item[2], 500),
          tag: cleanString(item[3], 40)
        };
      }

      if (item && typeof item === 'object') {
        return {
          name: cleanString(item.name, 40),
          time: cleanString(item.time, 20),
          text: cleanString(item.text, 500),
          tag: cleanString(item.tag, 40)
        };
      }

      return null;
    })
    .filter(item => item && item.name && item.text);
}

function normalizeRecentEvents(value) {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, 8)
    .map(item => {
      if (Array.isArray(item)) {
        return {
          title: cleanString(item[1], 100),
          text: cleanString(item[2], 300),
          time: cleanString(item[3], 30)
        };
      }

      if (item && typeof item === 'object') {
        return {
          title: cleanString(item.title, 100),
          text: cleanString(item.text, 300),
          time: cleanString(item.time, 30)
        };
      }

      return null;
    })
    .filter(item => item && item.title && item.text);
}

function validateFeed(value, allowedNames) {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, 3)
    .map(item => {
      if (!item || typeof item !== 'object') return null;

      const name = cleanString(item.name, 40);
      const text = cleanString(item.text, 500);
      const tag = cleanString(item.tag, 30) || '시민 대화';

      if (!allowedNames.has(name) || !text) return null;

      return { name, text, tag };
    })
    .filter(Boolean);
}

function validateEvent(value) {
  if (!value || typeof value !== 'object') return null;

  const title = cleanString(value.title, 100);
  const text = cleanString(value.text, 300);
  const icon = cleanString(value.icon, 8) || '🏙️';

  if (!title || !text) return null;

  return { icon, title, text };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'POST 요청만 지원합니다.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: '서버에 Gemini API 키가 등록되지 않았습니다.'
    });
  }

  const body = req.body || {};
  const citizens = normalizeCitizens(body.citizens);

  if (citizens.length === 0) {
    return res.status(400).json({
      error: '시민 정보를 확인할 수 없습니다.'
    });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const now = getKoreanTime();
    const recentFeed = normalizeRecentFeed(body.recentFeed);
    const recentEvents = normalizeRecentEvents(body.recentEvents);
    const allowedNames = new Set(citizens.map(c => c.name));

    const prompt = `당신은 TOWN 2070이라는 가상 미래 도시의 생활 시뮬레이션 생성기입니다.
현재 한국 표준시 기준 시각은 ${now}입니다.

[시민 데이터]
${JSON.stringify(citizens, null, 2)}

[최근 시민 피드]
${JSON.stringify(recentFeed, null, 2)}

[최근 도시 알림]
${JSON.stringify(recentEvents, null, 2)}

다음 규칙에 따라 새로운 피드와 도시 알림을 생성하세요.

[시민 피드 규칙]
- 새 피드 항목을 1~3개 생성하세요.
- 각 항목은 name, text, tag 필드를 가져야 합니다.
- name은 시민 데이터에 있는 이름만 사용하세요.
- 시민의 직업, 성격, 관심사, 현재 위치, 친구 관계를 자연스럽게 반영하세요.
- 시민들이 서로의 말에 반응하도록 하세요. 질문, 공감, 가벼운 반박, 경험 덧붙이기 등 반응 방식을 다양하게 사용하세요.
- 매번 별개의 독백만 나열하지 말고, 같은 상황이나 주제를 이어 가는 대화도 만드세요.
- 최근 피드와 문장, 주제, 표현이 지나치게 겹치지 않도록 하세요.
- 최근 피드에 나온 대화를 그대로 반복하거나 이름만 바꿔 재사용하지 마세요.
- 시간대에 맞는 일상 소재를 사용하되, 실제로 확인하지 않은 사건을 사실처럼 단정하지 마세요.
- 각 항목은 자연스러운 한국어 1~2문장으로 작성하세요.
- tag는 짧은 분류명으로 작성하세요. 예: 일상, 시민 대화, 도시, 문화, 소식

[도시 알림 규칙]
- event는 새 도시 공지 1개 또는 null로 반환하세요.
- 도시 알림은 시민의 사적인 대화가 아니라 중앙 AI의 공지입니다.
- 최근 도시 알림과 같은 제목이나 내용을 반복하지 마세요.
- 확실한 근거가 없는 수치, 통계, 긴급 상황, 실제 운영 상태를 만들어 내지 마세요.
- 새로운 공지가 자연스럽지 않으면 null을 반환하세요.

반드시 JSON만 출력하고, 코드 블록이나 설명을 덧붙이지 마세요.
형식:
{
  "feed": [
    { "name": "시민 이름", "text": "새 대화", "tag": "분류" }
  ],
  "event": {
    "icon": "이모지",
    "title": "공지 제목",
    "text": "공지 내용"
  }
}
event가 없으면 null을 사용하세요.`;

    const interaction = await ai.interactions.create({
      model: 'models/gemini-4-hydrogen',
      input: prompt,
      generation_config: {
        max_output_tokens: 1200,
        thinking_level: 'medium'
      }
    });

    const rawText =
      getText(interaction.steps?.at(-1)) ||
      getText(interaction);

    if (!rawText) {
      throw new Error('Gemini 응답에서 피드 내용을 찾지 못했습니다.');
    }

    const parsed = parseJson(rawText);
    const feed = validateFeed(parsed.feed, allowedNames);
    const event = validateEvent(parsed.event);

    if (feed.length === 0) {
      throw new Error('Gemini 응답에 유효한 시민 피드가 없습니다.');
    }

    return res.status(200).json({
      generatedAt: new Date().toISOString(),
      feed,
      event
    });
  } catch (error) {
    console.error('Feed API error:', error);

    return res.status(502).json({
      error: '새 피드를 생성하지 못했습니다. 잠시 후 다시 시도해 주세요.'
    });
  }
                         }
