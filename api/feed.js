
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

function cleanString(value, maxLength = 500) {
  return typeof value === 'string'
    ? value.trim().slice(0, maxLength)
    : '';
}

function parseJson(value) {
  let cleaned = String(value || '')
    .trim()
    .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
    .replace(/\s*\x60\x60\x60$/, '')
    .replace(/,\s*([}\]])/g, '$1');

  try {
    return JSON.parse(cleaned);
  } catch (firstError) {
    // JSON 외부에 설명 문구가 섞인 경우 첫 번째 객체만 추출합니다.
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      const candidate = cleaned.slice(start, end + 1)
        .replace(/,\s*([}\]])/g, '$1');
      try {
        return JSON.parse(candidate);
      } catch (_) {
        // 최초 파싱 오류를 보존합니다.
      }
    }
    throw firstError;
  }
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

function randomNumber(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/*
 * 시민마다 다른 게시 시각 생성
 * 첫 게시물은 현재 시각에서 0~3분 전
 * 다음 게시물은 각각 3~8분 전으로 분산
 * 모든 게시물의 시간은 현재 시각보다 과거입니다.
 */
function createStaggeredTimes(count) {
  const times = [];
  let timestamp = Date.now() - randomNumber(0, 3) * 60 * 1000;

  for (let i = 0; i < count; i++) {
    times.push(new Date(timestamp).toISOString());

    timestamp -= randomNumber(3, 8) * 60 * 1000;
  }

  // 시민과 시간의 순서가 매번 달라지도록 섞습니다.
  for (let i = times.length - 1; i > 0; i--) {
    const j = randomNumber(0, i);
    [times[i], times[j]] = [times[j], times[i]];
  }

  return times;
}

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
      tag: p.tag || '시민 일상',
      createdAt: p.created_at
    })),
    event: events?.length
      ? {
          icon: '🏙️',
          title: events[0].title,
          text: events[0].content,
          createdAt: events[0].created_at
        }
      : null
  };
}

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
  // GitHub Actions runs hourly; keep the next eligible run aligned to that cadence.
  return 1;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({
      error: 'POST 요청만 지원합니다.'
    });
  }

  let supabase;
  let claimed = false;
  let stage = 'request initialization';

  try {
    supabase = getSupabase();

    const cronSecret = process.env.CRON_SECRET;
    const suppliedSecret = req.headers['x-cron-secret'];

    // 일반 웹사이트 요청은 읽기만 수행합니다.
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

    // 실행 가능 여부를 원자적으로 확인합니다.
    const { data: claimResult, error: claimError } = await supabase
      .rpc('claim_city_feed_schedule');

    if (claimError) throw claimError;

    if (!claimResult) {
      const saved = await getLatestData(supabase);

      return res.status(200).json({
        ...saved,
        skipped: true,
        reason: '다음 업데이트 예정 시간이 아직 되지 않았습니다.'
      });
    }

    claimed = true;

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

event는 반드시 객체로 작성합니다.
`;

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      throw new Error('GEMINI_API_KEY가 없습니다.');
    }

    const ai = new GoogleGenAI({ apiKey });

    stage = 'Gemini content generation';
    const result = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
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

    stage = 'parse Gemini JSON';
    const parsed = parseJson(rawText);

    stage = 'validate generated feed';
    const feed = validateFeed(
      parsed.feed,
      allowedNames
    );

    const event = validateEvent(parsed.event);

    if (feed.length === 0) {
      throw new Error('유효한 시민 피드가 없습니다.');
    }

    // 시민마다 서로 다른 게시 시각을 만듭니다.
    const staggeredTimes = createStaggeredTimes(feed.length);

    // 이번 생성에 사용할 고유 슬롯
    const slotStart = new Date().toISOString();

    stage = 'save citizen feed';
    // 시민 피드 저장: 시민별 created_at 적용
    const postRows = feed.map((item, index) => ({
      citizen_name: item.name,
      content: item.text,
      tag: item.tag,
      slot_start: slotStart,
      created_at: staggeredTimes[index]
    }));

    const { error: postError } = await supabase
      .from('citizen_posts')
      .insert(postRows);

    if (postError) throw postError;

    // 저장 결과에 실제 게시 시각을 포함합니다.
    const feedWithTimes = feed.map((item, index) => ({
      ...item,
      createdAt: staggeredTimes[index]
    }));

    stage = 'save city announcement';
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

    stage = 'schedule next feed update';
    // 모든 저장이 성공한 뒤 다음 업데이트 시각을 예약합니다.
    const intervalHours = randomIntervalHours();

    const nextRunAt = new Date(
      Date.now() + intervalHours * 60 * 60 * 1000
    ).toISOString();

    const completedAt = new Date().toISOString();

    const { error: scheduleError } = await supabase
      .from('city_feed_schedule')
      .update({
        next_run_at: nextRunAt,
        last_run_at: completedAt,
        updated_at: completedAt
      })
      .eq('id', 1);

    if (scheduleError) throw scheduleError;

    return res.status(200).json({
      generatedAt: completedAt,
      feed: feedWithTimes,
      event,
      intervalHours,
      nextRunAt,
      success: true
    });

  } catch (error) {
    console.error('Feed API error:', { stage, message: error?.message, stack: error?.stack });

    // 생성/검증 단계 실패 시 예약 잠금을 해제해 다음 실행에서 재시도합니다.
    if (claimed && supabase && ['Gemini content generation', 'parse Gemini JSON', 'validate generated feed'].includes(stage)) {
      try {
        const retryAt = new Date().toISOString();
        await supabase.from('city_feed_schedule')
          .update({ next_run_at: retryAt, updated_at: retryAt })
          .eq('id', 1);
      } catch (scheduleError) {
        console.error('Feed schedule recovery error:', scheduleError);
      }
    }

    return res.status(502).json({
      error: '피드 생성 또는 저장에 실패했습니다.',
      detail: error?.message || '알 수 없는 오류',
      stage,
      claimed
    });
  }
}
