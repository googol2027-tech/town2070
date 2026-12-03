
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

function cleanString(value, maxLength = 500) {
  return typeof value === 'string'
    ? value.trim().slice(0, maxLength)
    : '';
}

function parseJson(value) {
  const cleaned = String(value || '')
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
    throw new Error('Supabase 환경변수가 없습니다.');
  }

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });
}

// 웹사이트에는 가장 최근 피드와 공지를 반환합니다.
async function getLatestData(supabase) {
  const { data: posts, error: postError } = await supabase
    .from('citizen_posts')
    .select('citizen_name, content, tag, created_at')
    .order('created_at', { ascending: false })
    .limit(10);

  if (postError) throw postError;

  const { data: events, error: eventError } = await supabase
    .from('city_announcements')
    .select('title, content, created_at')
    .order('created_at', { ascending: false })
    .limit(1);

  if (eventError) throw eventError;

  return {
    generatedAt: posts?.[0]?.created_at || null,
    feed: (posts || []).map(p => ({
      name: p.citizen_name,
      text: p.content,
      tag: p.tag || '시민 일상'
    })),
    event: events?.length
      ? {
          icon: '🏙️',
          title: events[0].title,
          text: events[0].content
        }
      : null
  };
}

// 이전 24시간의 실제 기록을 불러옵니다.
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

function randomIntervalHours() {
  return Math.floor(Math.random() * 6) + 1;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({
      error: 'POST 요청만 지원합니다.'
    });
  }

  let supabase;

  try {
    supabase = getSupabase();

    // 일반 웹사이트 요청은 읽기만 수행합니다.
    // 실제 생성은 비밀 키를 가진 예약 실행만 가능합니다.
    const cronSecret = process.env.CRON_SECRET;
    const suppliedSecret = req.headers['x-cron-secret'];

    if (!suppliedSecret) {
      const saved = await getLatestData(supabase);

      return res.status(200).json({
        ...saved,
        readOnly: true
      });
    }

    if (!cronSecret) {
      throw new Error('CRON_SECRET 환경변수가 없습니다.');
    }

    if (suppliedSecret !== cronSecret) {
      return res.status(401).json({
        error: '예약 실행 인증에 실패했습니다.'
      });
    }

    const body = req.body || {};
    const citizens = normalizeCitizens(body.citizens);

    if (citizens.length === 0) {
      return res.status(400).json({
        error: '시민 정보가 없습니다.'
      });
    }

    // Supabase 함수가 실행 가능 여부를 원자적으로 확인합니다.
    const { data: claimed, error: claimError } = await supabase
      .rpc('claim_city_feed_schedule');

    if (claimError) throw claimError;

    if (!claimed) {
      const saved = await getLatestData(supabase);

      return res.status(200).json({
        ...saved,
        skipped: true,
        reason: '다음 업데이트 예정 시간이 아직 되지 않았습니다.'
      });
    }

    const now = getKoreanTime();
    const period = getTimePeriod();

    const history = await getRecentHistory(supabase);

    const allowedNames = new Set(
      citizens.map(c => c.name)
    );

    const prompt = `
당신은 TOWN 2070 가상 미래 도시의 생활 시뮬레이션 AI입니다.

현재 한국 시간: ${now}
현재 시간대: ${period}

[시민 정보]
${JSON.stringify(citizens, null, 2)}

[이전 24시간의 시민 일상]
${JSON.stringify(history.posts, null, 2)}

[이전 24시간의 도시 공지]
${JSON.stringify(history.events, null, 2)}

반드시 다음 규칙을 지키세요.

1. 시간의 흐름
- 이전 기록 이후 시간이 지난 것처럼 새로운 일상을 만드세요.
- 현재 시간대인 ${period}에 맞는 생활을 반영하세요.
- 아침, 낮, 저녁, 밤의 활동을 구분하세요.
- 시민 모두가 같은 행동을 하지 않도록 하세요.

2. 시민의 개성
- 직업, 성격, 관심사, 친구 관계를 반영하세요.
- 시민마다 말투와 생각이 달라야 합니다.
- 성격과 인간관계가 갑자기 바뀌지 않도록 하세요.

3. 이야기의 연속성
- 이전 약속, 만남, 사건, 고민을 이어 가세요.
- 해결되지 않은 문제는 다음 상황에서 이어 갈 수 있습니다.
- 과거에 있었던 일을 처음 겪는 것처럼 반복하지 마세요.
- 이전 기록과 모순되지 않도록 하세요.

4. 중복 방지
- 이전 게시물과 똑같거나 사실상 같은 내용을 만들지 마세요.
- 같은 장소와 행동만 반복하지 마세요.
- 새로운 경험과 생각을 만들어 주세요.

5. 시민 피드
- 서로 다른 시민의 게시물 4~6개를 생성하세요.
- 시민 정보에 있는 이름만 사용하세요.
- 각 게시물은 name, text, tag를 포함하세요.
- 자연스러운 한국어 1~2문장으로 작성하세요.
- 일상, 감정, 업무, 취미, 인간관계를 다양하게 다루세요.

6. 도시 공지
- event는 공식 도시 공지 1개 또는 null입니다.
- 이전 공지를 반복하지 마세요.
- 새로운 공지가 자연스럽지 않으면 null을 반환하세요.

반드시 JSON만 출력하세요.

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

공지가 없으면 event는 null입니다.
`;

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      throw new Error('GEMINI_API_KEY가 없습니다.');
    }

    const ai = new GoogleGenAI({ apiKey });

    const result = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        maxOutputTokens: 2400
      }
    });

    const rawText = result.text;

    if (!rawText) {
      throw new Error('Gemini 응답이 비어 있습니다.');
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

    // 다음 업데이트 간격을 1~6시간 중 무작위로 선택합니다.
    const intervalHours = randomIntervalHours();

    const nextRunAt = new Date(
      Date.now() + intervalHours * 60 * 60 * 1000
    ).toISOString();

    // 각 생성 실행마다 고유한 슬롯 시간을 사용합니다.
    const slotStart = new Date().toISOString();

    // 다음 예약 시각을 저장합니다.
    const { error: scheduleError } = await supabase
      .from('city_feed_schedule')
      .update({
        next_run_at: nextRunAt,
        last_run_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq('id', 1);

    if (scheduleError) throw scheduleError;

    // 시민 피드 저장
    const postRows = feed.map(item => ({
      citizen_name: item.name,
      content: item.text,
      tag: item.tag,
      slot_start: slotStart
    }));

    const { error: postError } = await supabase
      .from('citizen_posts')
      .insert(postRows);

    if (postError) throw postError;

    // 도시 공지 저장
    if (event) {
      const { error: eventError } = await supabase
        .from('city_announcements')
        .insert({
          title: event.title,
          content: event.text,
          slot_start: slotStart
        });

      if (eventError) throw eventError;
    }

    return res.status(200).json({
      generatedAt: new Date().toISOString(),
      feed,
      event,
      intervalHours,
      nextRunAt,
      success: true
    });

  } catch (error) {
    console.error('Feed API error:', error);

    // 실패하면 다음 예약 실행에서 다시 시도할 수 있도록 합니다.
    if (supabase) {
      await supabase
        .from('city_feed_schedule')
        .update({
          next_run_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', 1);
    }

    return res.status(502).json({
      error: '피드 생성 또는 저장에 실패했습니다.',
      detail: error.message
    });
  }
}
