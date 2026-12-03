
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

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
  return typeof value === 'string'
    ? value.trim().slice(0, maxLength)
    : '';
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
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date());
}

function getTimePeriod() {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Seoul',
      hour: '2-digit',
      hour12: false
    }).format(new Date())
  );

  if (hour >= 5 && hour < 11) return '아침';
  if (hour >= 11 && hour < 17) return '낮';
  if (hour >= 17 && hour < 21) return '저녁';
  return '밤';
}

function getSlotStart() {
  const now = Date.now();
  const interval = 3 * 60 * 60 * 1000;

  return new Date(
    Math.floor(now / interval) * interval
  ).toISOString();
}

function normalizeCitizens(value) {
  if (!Array.isArray(value)) return [];

  return value
    .filter(c => c && typeof c.name === 'string')
    .slice(0, 20)
    .map(c => ({
      name: cleanString(c.name, 40),
      job: cleanString(c.job, 80),
      age: Number.isFinite(Number(c.age))
        ? Number(c.age)
        : null,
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

  return value.slice(0, 12).map(item => {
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
  }).filter(item => item && item.name && item.text);
}

function normalizeRecentEvents(value) {
  if (!Array.isArray(value)) return [];

  return value.slice(0, 8).map(item => {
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
  }).filter(item => item && item.title && item.text);
}

function validateFeed(value, allowedNames) {
  if (!Array.isArray(value)) return [];

  const usedNames = new Set();

  return value.slice(0, 10).map(item => {
    if (!item || typeof item !== 'object') return null;

    const name = cleanString(item.name, 40);
    const text = cleanString(item.text, 500);
    const tag = cleanString(item.tag, 30) || '시민 일상';

    if (
      !allowedNames.has(name) ||
      !text ||
      usedNames.has(name)
    ) {
      return null;
    }

    usedNames.add(name);

    return { name, text, tag };
  }).filter(Boolean);
}

function validateEvent(value) {
  if (!value || typeof value !== 'object') return null;

  const title = cleanString(value.title, 100);
  const text = cleanString(value.text, 300);
  const icon = cleanString(value.icon, 8) || '🏙️';

  if (!title || !text) return null;

  return { icon, title, text };
}

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;

  if (!url || !key) {
    throw new Error('Supabase 환경변수가 등록되지 않았습니다.');
  }

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });
}

// 현재 3시간 슬롯에 저장된 피드와 공지
async function getSavedData(supabase, slotStart) {
  const { data: posts, error: postError } = await supabase
    .from('citizen_posts')
    .select('citizen_name, content, tag, created_at')
    .eq('slot_start', slotStart)
    .order('created_at', { ascending: true });

  if (postError) throw postError;

  const { data: events, error: eventError } = await supabase
    .from('city_announcements')
    .select('title, content, created_at')
    .eq('slot_start', slotStart)
    .order('created_at', { ascending: true })
    .limit(1);

  if (eventError) throw eventError;

  return {
    generatedAt: new Date().toISOString(),
    feed: (posts || []).map(p => ({
      name: p.citizen_name,
      text: p.content,
      tag: p.tag || '시민 일상'
    })),
    event: events && events.length
      ? {
          icon: '🏙️',
          title: events[0].title,
          text: events[0].content
        }
      : null
  };
}

// Supabase에서 이전 24시간의 실제 기록을 불러옵니다.
async function getRecentHistory(supabase) {
  const since = new Date(
    Date.now() - 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: posts, error: postError } = await supabase
    .from('citizen_posts')
    .select('citizen_name, content, tag, created_at')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(40);

  if (postError) throw postError;

  const { data: events, error: eventError } = await supabase
    .from('city_announcements')
    .select('title, content, created_at')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(8);

  if (eventError) throw eventError;

  return {
    posts: (posts || []).map(p => ({
      name: p.citizen_name,
      text: p.content,
      tag: p.tag || '시민 일상',
      createdAt: p.created_at
    })),
    events: (events || []).map(e => ({
      title: e.title,
      text: e.content,
      createdAt: e.created_at
    }))
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({
      error: 'POST 요청만 지원합니다.'
    });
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

  let supabase;
  let slotStart;
  let ownsSlot = false;

  try {
    supabase = getSupabase();
    slotStart = getSlotStart();

    // 같은 3시간 슬롯의 중복 생성을 차단합니다.
    const { error: slotError } = await supabase
      .from('city_generation_slots')
      .insert({
        slot_start: slotStart,
        status: 'generating'
      });

    if (slotError) {
      if (slotError.code === '23505') {
        const saved = await getSavedData(
          supabase,
          slotStart
        );

        return res.status(200).json({
          ...saved,
          duplicate: true
        });
      }

      throw slotError;
    }

    ownsSlot = true;

    // 이전 24시간의 시민 일상과 도시 공지를 불러옵니다.
    const history = await getRecentHistory(supabase);

    const ai = new GoogleGenAI({ apiKey });

    const now = getKoreanTime();
    const period = getTimePeriod();

    const recentFeed = normalizeRecentFeed(
      body.recentFeed
    );

    const recentEvents = normalizeRecentEvents(
      body.recentEvents
    );

    const allowedNames = new Set(
      citizens.map(c => c.name)
    );

    const prompt = `
당신은 TOWN 2070이라는 가상 미래 도시의 생활 시뮬레이션 AI입니다.

현재 한국 시간:
${now}

현재 시간대:
${period}

이 도시는 실제로 시간이 흐르고 시민들이 각자의 삶을 살아가는 가상 도시입니다.

[시민 정보]
${JSON.stringify(citizens, null, 2)}

[Supabase에 저장된 이전 24시간의 시민 일상]
${JSON.stringify(history.posts, null, 2)}

[Supabase에 저장된 이전 24시간의 도시 공지]
${JSON.stringify(history.events, null, 2)}

[브라우저에서 전달된 최근 피드]
${JSON.stringify(recentFeed, null, 2)}

[브라우저에서 전달된 최근 공지]
${JSON.stringify(recentEvents, null, 2)}

다음 규칙을 반드시 지키세요.

[1. 시간의 흐름]
- 이전 기록에서 시간이 지난 것처럼 새로운 일상을 작성하세요.
- 이전에 있었던 일의 결과나 후속 상황을 자연스럽게 반영하세요.
- 현재 시간대인 ${period}에 어울리는 활동을 작성하세요.
- 아침에는 출근, 기상, 식사, 준비 등을 반영할 수 있습니다.
- 낮에는 업무, 공부, 외출, 만남 등을 반영할 수 있습니다.
- 저녁에는 귀가, 식사, 휴식, 약속 등을 반영할 수 있습니다.
- 밤에는 귀가 후 활동, 대화, 휴식, 수면 준비 등을 반영할 수 있습니다.
- 모든 시민이 매번 같은 시간에 같은 행동을 하지 않도록 하세요.

[2. 시민의 개성]
- 시민의 직업, 성격, 관심사, 현재 상태, 친구 관계를 반영하세요.
- 시민마다 말투와 생각이 달라야 합니다.
- 이전에 등장한 인물과 관계를 이어 가세요.
- 시민의 성격이나 인간관계가 갑자기 바뀌지 않도록 하세요.

[3. 이야기의 연속성]
- 이전 게시물에서 언급된 약속, 만남, 사건, 고민 등을 기억하세요.
- 이전에 해결되지 않은 문제가 있다면 다음 상황에서 이어 갈 수 있습니다.
- 이전에 만났던 시민과 다시 만나거나 대화를 나눌 수 있습니다.
- 이전에 있었던 일을 매번 처음 겪는 것처럼 작성하지 마세요.
- 이전 기록과 모순되는 내용을 만들지 마세요.

[4. 중복 방지]
- 이전 24시간의 게시물과 똑같은 내용은 작성하지 마세요.
- 문장만 바꾸고 같은 사건을 반복하지 마세요.
- 같은 시민이 매번 같은 장소에서 같은 행동을 하지 않도록 하세요.
- 새로운 일상, 새로운 생각, 새로운 대화를 만들어 주세요.

[5. 시민 피드 생성]
- 이번에는 시민 피드를 4~6개 생성하세요.
- 서로 다른 시민의 게시물로 구성하세요.
- 시민 데이터에 존재하는 이름만 사용하세요.
- 각 게시물은 name, text, tag 필드를 가져야 합니다.
- 게시물은 자연스러운 한국어 1~2문장으로 작성하세요.
- 시민끼리 서로의 게시물에 반응하거나 대화를 이어 갈 수 있습니다.
- 일상, 감정, 업무, 취미, 인간관계, 도시 생활 등을 다양하게 다루세요.
- 실제로 확인하지 않은 사건을 사실처럼 단정하지 마세요.

[6. 도시 공지]
- event는 새로운 공식 도시 공지 1개 또는 null입니다.
- 공지는 시민 개인의 일상이 아니라 도시 시스템의 공식 안내입니다.
- 이전 공지와 같은 제목이나 내용을 반복하지 마세요.
- 근거 없는 긴급 상황이나 통계 수치를 만들지 마세요.
- 새 공지가 자연스럽지 않으면 null을 반환하세요.

반드시 JSON만 출력하세요.

형식:
{
  "feed": [
    {
      "name": "시민 이름",
      "text": "새로운 일상",
      "tag": "분류"
    }
  ],
  "event": {
    "icon": "이모지",
    "title": "공지 제목",
    "text": "공지 내용"
  }
}

공지사항이 없으면 event는 null로 반환하세요.
`;

    const interaction = await ai.interactions.create({
      model: 'models/gemini-4-hydrogen',
      input: prompt,
      generation_config: {
        max_output_tokens: 2400,
        thinking_level: 'medium'
      }
    });

    const rawText =
      getText(interaction.steps?.at(-1)) ||
      getText(interaction);

    if (!rawText) {
      throw new Error(
        'Gemini 응답에서 피드 내용을 찾지 못했습니다.'
      );
    }

    const parsed = parseJson(rawText);

    const feed = validateFeed(
      parsed.feed,
      allowedNames
    );

    const event = validateEvent(parsed.event);

    if (feed.length === 0) {
      throw new Error('유효한 시민 피드가 없습니다.');
    }

    // 시민 피드 저장
    const postRows = feed.map(item => ({
      citizen_name: item.name,
      content: item.text,
      tag: item.tag,
      slot_start: slotStart
    }));

    const { error: savePostError } = await supabase
      .from('citizen_posts')
      .insert(postRows);

    if (savePostError) throw savePostError;

    // 도시 공지 저장
    if (event) {
      const { error: saveEventError } = await supabase
        .from('city_announcements')
        .insert({
          title: event.title,
          content: event.text,
          slot_start: slotStart
        });

      if (saveEventError) throw saveEventError;
    }

    // 생성 완료 표시
    const { error: completeError } = await supabase
      .from('city_generation_slots')
      .update({
        status: 'completed',
        complete_at: new Date().toISOString()
      })
      .eq('slot_start', slotStart);

    if (completeError) throw completeError;

    return res.status(200).json({
      generatedAt: new Date().toISOString(),
      feed,
      event
    });

  } catch (error) {
    console.error('Feed API error:', error);

    if (ownsSlot && supabase && slotStart) {
      await supabase
        .from('city_generation_slots')
        .update({
          status: 'failed',
          complete_at: new Date().toISOString()
        })
        .eq('slot_start', slotStart);
    }

    return res.status(502).json({
      error: '새 피드를 생성하거나 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'
    });
  }
}
