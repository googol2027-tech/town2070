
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

function cleanString(value, maxLength = 1500) {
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

/* 현재 한국 날짜와 시간 */
function getKoreaTimeContext() {
  const now = new Date();

  const date = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long'
  }).format(now);

  const time = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(now);

  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Seoul',
      hour: '2-digit',
      hourCycle: 'h23'
    }).format(now)
  );

  let period = '밤';

  if (hour >= 5 && hour < 11) period = '아침';
  else if (hour >= 11 && hour < 17) period = '낮';
  else if (hour >= 17 && hour < 21) period = '저녁';

  return {
    date,
    time,
    period,
    hour,
    text: `${date} ${time} (한국 시간, ${period})`
  };
}

const BLOCKED_TERMS = [
  "씨발","시발","ㅅㅂ","좆","병신","개새끼","새끼야","지랄","닥쳐","염병",
  "fuck","shit","bitch","asshole","섹스","성교","자위","오르가즘","보지","자지",
  "음경","질내","유두","강간","강제추행","야동","포르노","성기","발기","사정"
];
function normalizeModerationText(value) {
  return String(value || "").normalize("NFKC").toLowerCase()
    .replace(/[\u200b-\u200f\uFEFF]/g, "")
    .replace(/[\s\p{P}\p{S}_]+/gu, "");
}
function isModerationViolation(value) {
  const normalized = normalizeModerationText(value);
  return BLOCKED_TERMS.some(term => normalized.includes(normalizeModerationText(term)));
}
async function archiveModeratedMessage({ sourceType, originalText, visitorId = null, citizenName = null }) {
 const text=cleanString(originalText,2000);if(!text)return;
 const {SUPABASE_URL,SUPABASE_SECRET_KEY}=process.env;
 if(!SUPABASE_URL||!SUPABASE_SECRET_KEY)throw new Error("Moderation archive database configuration is missing.");
 const supabase=createClient(SUPABASE_URL,SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const {error}=await supabase.from("town2070_moderated_messages").insert({source_type:sourceType,original_text:text,visitor_id:visitorId||null,citizen_name:citizenName||null});
 if(error)throw error;
}

async function recordModeration(visitorId, violation) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(visitorId || "")) {
    throw new Error("대화 세션 식별자를 확인할 수 없습니다.");
  }
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    throw new Error("대화 가이드라인 기능을 위한 데이터베이스 설정이 필요합니다.");
  }
  const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data, error } = await supabase.rpc("town2070_chat_moderation", {
    p_visitor_id: visitorId,
    p_violation: Boolean(violation)
  });
  if (error) throw error;
  return data || {};
}

function makeCitizenContext(citizens) {
  if (!Array.isArray(citizens)) return [];

  return citizens
    .filter(c => c && typeof c.name === 'string')
    .slice(0, 50)
    .map(c => ({
      name: cleanString(c.name, 40),
      gender: cleanString(c.gender, 20),
      job: cleanString(c.job, 80),
      age: Number.isFinite(Number(c.age))
        ? Number(c.age)
        : null,
      mood: cleanString(c.mood, 100),
      personality: cleanString(c.personality, 500),
      bio: cleanString(c.bio, 700),
      likes: cleanString(c.likes, 200),
      status: cleanString(c.status, 100),
      friend: cleanString(c.friend, 40)
    }));
}


async function loadRelationshipContext(citizenNames) {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) return '';
  const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data, error } = await supabase
    .from('town2070_admin_settings')
    .select('config')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw error;

  const config = data?.config || {};
  const configuredNames = new Set(
    (Array.isArray(config.citizens) ? config.citizens : [])
      .map(c => cleanString(c?.name, 40))
      .filter(Boolean)
  );
  const allowed = new Set(citizenNames.filter(name => configuredNames.has(name)));
  const relationships = Array.isArray(config.relationships) ? config.relationships : [];
  const inverseRole = {
    parent: 'child',
    child: 'parent',
    grandparent: 'grandchild',
    grandchild: 'grandparent',
    spouse: 'spouse',
    sibling: 'sibling',
    other: 'other'
  };
  const labels = {
    friend: '친구',
    acquaintance: '지인',
    parent: '부모',
    child: '자녀',
    spouse: '배우자',
    sibling: '형제자매',
    grandparent: '조부모',
    grandchild: '손자녀',
    other: '가족'
  };
  const facts = [];
  for (const item of relationships.slice(0, 500)) {
    const from = cleanString(item?.from, 40);
    const to = cleanString(item?.to, 40);
    if (!allowed.has(from) || !allowed.has(to) || from === to) continue;
    if (item.type === 'friend' || item.type === 'acquaintance') {
      const label = labels[item.type];
      facts.push(`- ${from}과(와) ${to}는 서로 ${label} 관계입니다.`);
    } else if (item.type === 'family' && labels[item.role]) {
      facts.push(`- ${from} 기준으로 ${to}는 ${labels[item.role]}입니다.`);
      const reciprocal = inverseRole[item.role];
      if (reciprocal) facts.push(`- ${to} 기준으로 ${from}는 ${labels[reciprocal]}입니다.`);
    }
  }
  return facts.length
    ? facts.join('\n')
    : '등록된 시민 관계가 없습니다. 관계를 임의로 만들어 내지 마세요.';
}

function relationshipInstructions(context) {
  return `[관리자 등록 시민 관계 — 사실로 취급할 것]\n${context}\n\n[관계 반영 규칙]\n- 위에 명시된 관계만 사실로 사용하고, 등록되지 않은 가족·친구 관계를 추측하거나 만들어 내지 마세요.\n- 가족 호칭과 존댓말/반말은 두 시민의 나이, 성별 등 명시된 프로필 정보와 관계를 함께 고려해 자연스럽게 사용하세요. 성별이 불명확하면 부인/남편 등 성별을 단정하는 호칭은 피하고 배우자라고 표현하세요.\n- 서로의 관계를 알고 있는 것처럼 대화하되, 관계 사실을 매번 설명하거나 대사에 억지로 넣지 마세요.\n- 관계 설정은 대화가 새로 시작되거나 새 요청이 들어와도 유지되는 도시의 지속 설정입니다.\n`;
}

function makeHistory(history) {
  if (!Array.isArray(history)) return [];

  return history
    .slice(-12)
    .filter(item =>
      item &&
      typeof item.name === 'string' &&
      typeof item.text === 'string'
    )
    .map(item => ({
      name: cleanString(item.name, 40),
      text: cleanString(item.text, 700)
    }));
}

function validateReplies(value, allowedNames) {
  if (!Array.isArray(value)) return [];

  const seen = new Set();

  return value
    .filter(item => {
      if (!item || typeof item !== 'object') return false;

      const name = cleanString(item.name, 40);
      const text = cleanString(item.text, 900);

      if (!allowedNames.has(name) || !text || seen.has(name)) {
        return false;
      }

      seen.add(name);
      return true;
    })
    .slice(0, 12)
    .map(item => ({
      name: cleanString(item.name, 40),
      text: cleanString(item.text, 900)
    }));
}

/* 첫 대화에 참여할 시민 선정 */
function chooseOpeningCitizens(citizens, preferredName, requestedNames = []) {
  const requested = [...new Set(requestedNames)]
    .map(name => cleanString(name, 40))
    .filter(name => citizens.some(c => c.name === name))
    .slice(0, 12);
  if (requested.length) return requested.map(name => citizens.find(c => c.name === name));
  const main = citizens.find(c => c.name === preferredName)
    || citizens[Math.floor(Math.random() * citizens.length)];

  if (!main) return [];

  const roll = Math.random();
  const groupSize = roll < 0.6 ? 1 : roll < 0.9 ? 2 : 3;

  const selected = [main];

  if (groupSize === 1) return selected;

  const friend = citizens.find(c => c.name === main.friend);

  if (friend && friend.name !== main.name) {
    selected.push(friend);
  }

  const remaining = citizens.filter(c =>
    !selected.some(s => s.name === c.name)
  );

  while (selected.length < groupSize && remaining.length) {
    const index = Math.floor(Math.random() * remaining.length);
    selected.push(remaining.splice(index, 1)[0]);
  }

  return selected;
}

async function generateJson(ai, prompt, maxTokens = 1200) {
  const interaction = await ai.interactions.create({
    model: 'gemini-3.5-flash-lite',
    store: false,
    input: prompt,
    generation_config: {
      max_output_tokens: maxTokens,
      thinking_level: 'medium'
    }
  });

  const rawText =
    getText(interaction.steps?.at(-1)) ||
    getText(interaction);

  if (!rawText) {
    throw new Error('Gemini 응답에서 내용을 찾지 못했습니다.');
  }

  return parseJson(rawText);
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
      error: '서버에 Gemini API 키가 등록되지 않았습니다. Vercel 환경변수를 확인해 주세요.'
    });
  }

  const body = req.body || {};
  const action = cleanString(body.action, 30);

  if (
    action !== 'opening' &&
    (typeof body.message !== 'string' || body.message.length > 2000)
  ) {
    return res.status(400).json({
      error: '메시지는 2,000자 이내로 입력해 주세요.'
    });
  }

  const message = cleanString(body.message, 2000);

  if (action !== 'opening') {
    const violation = isModerationViolation(message);
    if(violation){try{await archiveModeratedMessage({sourceType:"visitor",originalText:message,visitorId:cleanString(body.visitorId,80)});}catch(e){console.error("Moderated visitor archive failed:",e?.message);}}
    try {
      const moderation = await recordModeration(cleanString(body.visitorId, 80), violation);
      if (moderation.blocked || moderation.violation) {
        return res.status(200).json({
          moderated: true,
          violation: Boolean(moderation.violation),
          violationCount: Number(moderation.violation_count) || 0,
          blockedUntil: moderation.blocked_until || null,
          error: moderation.blocked
            ? '가이드라인 위반이 반복되어 대화가 60초간 중단되었습니다.'
            : '비속어 또는 노골적인 성적 표현은 사용할 수 없습니다.'
        });
      }
    } catch (moderationError) {
      console.error('Chat moderation error:', {
        name: moderationError?.name,
        message: moderationError?.message,
        code: moderationError?.code,
        details: moderationError?.details,
        hint: moderationError?.hint,
        stack: moderationError?.stack
      });

      // The local moderation check above still blocks prohibited content.
      // A temporary database/RPC outage must not disable all normal chat.
      if (violation) {
        return res.status(200).json({
          moderated: true,
          violation: true,
          violationCount: 1,
          blockedUntil: null,
          error: '비속어 또는 노골적인 성적 표현은 사용할 수 없습니다. (가이드라인 기록 서비스 일시 장애)'
        });
      }
    }
  }

  if (action !== 'opening' && !message) {
    return res.status(400).json({
      error: '메시지를 입력해 주세요.'
    });
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        apiVersion: 'v1beta',
        timeout: 55000,
        retryOptions: {
          attempts: 2,
          initialDelay: 1000,
          maxDelay: 3000,
          expBase: 2,
          jitter: 0.5
        }
      }
    });

    const currentTime = getKoreaTimeContext();

    /* 기존 호환 모드 */
    const legacyMode =
      !Array.isArray(body.citizens) &&
      typeof body.citizen === 'string';

    if (legacyMode) {
      const prompt = `당신은 TOWN 2070이라는 가상 미래 도시의 시민입니다.

현재 한국 날짜와 시간:
${currentTime.text}

현재 시간대에 맞는 생활 상황과 분위기를 고려해서 답하세요.
시간을 직접 말할 필요는 없습니다.
시민의 설정과 방문자의 메시지를 바탕으로 자연스러운 한국어로 답하세요.
캐릭터 설정을 유지하고, 자신이 실제 인간이라고 주장하지 마세요.
보통 2~5문장으로 간결하게 답하세요.

[시민 설정]
${body.citizen.slice(0, 1500)}

[방문자 메시지]
${message}`;

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        store: false,
        input: prompt,
        generation_config: {
          max_output_tokens: 800,
          thinking_level: 'medium'
        }
      });

      const answer =
        getText(interaction.steps?.at(-1)) ||
        getText(interaction);

      if (!answer) {
        throw new Error('Gemini 응답에서 답변 문장을 찾지 못했습니다.');
      }

      return res.status(200).json({
        reply: answer,
        currentTime: currentTime.text
      });
    }

    const citizens = makeCitizenContext(body.citizens);

    if (citizens.length === 0) {
      return res.status(400).json({
        error: '시민 정보를 확인할 수 없습니다.'
      });
    }

    const allowedNames = new Set(citizens.map(c => c.name));
    let relationshipContext = '';
    try {
      relationshipContext = await loadRelationshipContext([...allowedNames]);
    } catch (relationshipError) {
      console.error('Chat relationship context unavailable:', relationshipError);
      relationshipContext = '시민 관계 정보를 일시적으로 불러오지 못했습니다. 등록되지 않은 관계를 임의로 만들지 마세요.';
    }
    const relationshipPrompt = relationshipInstructions(relationshipContext);


    /* 첫 대화 생성 */
    if (action === 'opening') {
      const preferredName = cleanString(body.mainCitizen, 40);
      const openingCitizens = chooseOpeningCitizens(
        citizens,
        preferredName,
        Array.isArray(body.active) ? body.active : []
      );

      const prompt = `당신은 TOWN 2070의 공개 시민 대화 채널입니다.

이곳은 AI가 운영하는 가상 미래 도시입니다.
시민들은 각자의 직업과 성격에 따라 실제로 하루를 살아가는 것처럼 행동합니다.

[현재 한국 날짜와 시간]
${currentTime.text}

[시간에 따른 생활 규칙]
- 아침에는 기상, 출근, 등교, 아침 식사, 영업 준비 등을 고려하세요.
- 낮에는 업무, 수업, 외출, 점심 식사 등을 고려하세요.
- 저녁에는 퇴근, 귀가, 저녁 식사, 약속 등을 고려하세요.
- 밤에는 휴식, 귀가, 야간 작업, 잠들 준비 등을 고려하세요.
- 시민의 직업과 실제 생활 패턴에 맞춰 활동을 판단하세요.
- 모든 시민이 같은 시간에 같은 활동을 하지 않도록 하세요.
- 현재 시간과 맞지 않는 일상을 묘사하지 마세요.

[이번 첫 대화에 참여할 시민]
${JSON.stringify(openingCitizens, null, 2)}

${relationshipPrompt}

[첫 대화 작성 규칙]
- 선택된 시민만 대화에 참여하세요.
- 한 명이면 혼잣말이나 방문자에게 말을 거는 자연스러운 첫마디를 작성하세요.
- 여러 명이면 서로 이야기하던 중인 것처럼 자연스러운 대화를 만드세요.
- 방문자가 들어온 것을 반드시 직접 인사할 필요는 없습니다.
- 매번 똑같은 인사말이나 상투적인 문장을 사용하지 마세요.
- 시민의 나이, 직업, 성격, 관심사, 기분을 반영하세요.
- 현재 시간대에 맞는 활동과 상황을 반영하세요.
- 시민끼리의 관계도 자연스럽게 반영하세요.
- 각 시민은 1~3문장 정도로 말하세요.
- 선택된 시민 모두 반드시 한 번씩 말하게 하세요. 참여자가 4명 이상이어도 누락하지 마세요.
- 시간 자체를 대사에서 굳이 언급하지 마세요.

반드시 아래 JSON 형식만 출력하세요.
코드 블록이나 설명은 붙이지 마세요.

{
  "participants": ["시민 이름"],
  "replies": [
    { "name": "시민 이름", "text": "시민의 대사" }
  ]
}`;

      const parsed = await generateJson(ai, prompt, 3600);
      const replies = validateReplies(parsed.replies, new Set(
        openingCitizens.map(c => c.name)
      ));

      if (replies.length === 0) {
        throw new Error('첫 대화에 유효한 시민 대사가 없습니다.');
      }
      if (replies.length !== openingCitizens.length) {
        throw new Error('선택한 시민 모두의 첫 대화를 생성하지 못했습니다. 다시 시도해 주세요.');
      }

      const safeReplies = await Promise.all(replies.map(async reply => {
      if(!isModerationViolation(reply.text))return reply;
      try{await archiveModeratedMessage({sourceType:"citizen",originalText:reply.text,citizenName:reply.name});}catch(e){console.error("Moderated citizen archive failed:",e?.message);}
      return {name:reply.name,text:"이 메시지는 커뮤니티 가이드라인에 따라 블라인드 처리되었습니다.",moderated:true};
    }));
      if (!safeReplies.length) {
        throw new Error("첫 대화에 유효한 시민 대사가 없습니다.");
      }
      const participants = safeReplies.map(reply => reply.name);

      return res.status(200).json({
        participants,
        replies: safeReplies,
        moderatedReplies: safeReplies.length !== replies.length,
        currentTime: currentTime.text
      });
    }

    /* 일반 시민 대화 */
    const mainCitizen = cleanString(body.mainCitizen, 40);

    const active = Array.isArray(body.active)
      ? [...new Set(
          body.active
            .map(name => cleanString(name, 40))
            .filter(name => allowedNames.has(name))
        )].slice(0, 12)
      : [];

    const history = makeHistory(body.history);

    const prompt = `당신은 TOWN 2070의 공개 시민 대화 채널을 진행하는 대화 시뮬레이터입니다.

아래 시민들의 성격과 배경을 일관되게 유지하고 자연스러운 한국어 대화를 만드세요.
이곳은 가상 도시의 시뮬레이션입니다. 시민을 실제 인간이라고 주장하지 마세요.

[현재 한국 날짜와 시간]
${currentTime.text}

[시간 인식 규칙]
- 시민들은 현재 날짜와 시각을 알고 있습니다.
- 현재 시간대에 맞는 생활 상황과 활동을 고려하세요.
- 아침, 낮, 저녁, 밤에 따라 대화 분위기와 행동을 자연스럽게 바꾸세요.
- 직업과 생활 패턴에 따라 시민마다 다른 일상을 유지하세요.
- 시간이 바뀌면 이전과 똑같은 상황에 계속 머물러 있지 마세요.
- 이전 대화에서 있었던 일을 고려하고 시간이 지난 만큼 상황을 자연스럽게 이어가세요.
- 방문자가 시간을 직접 묻지 않는 한 대화에서 시각을 굳이 말하지 마세요.
- 현재 시간과 맞지 않는 활동을 현재 진행 중인 것처럼 말하지 마세요.

[시민 데이터]
${JSON.stringify(citizens, null, 2)}

${relationshipPrompt}

[현재 대화 참여 시민]
${JSON.stringify(active)}

[방문자가 대화를 시작한 시민]
${mainCitizen || '지정되지 않음'}

[최근 대화 이력]
${JSON.stringify(history, null, 2)}

[방문자의 새 메시지]
${message}

[대화 작성 규칙]
- 현재 대화 참여 시민 목록에 이름이 있는 시민은 이번 응답에서 모두 한 번씩 답변해야 합니다. 목록 밖 시민은 답변하지 마세요.
- 각 시민은 자기 성격, 직업, 관심사, 관계와 현재 대화 흐름에 맞게 말하세요.
- 이전 시민의 말에 동의하거나, 질문하거나, 가볍게 반박하거나, 자기 경험을 덧붙이는 등 서로의 발언에 실제로 반응하세요.
- 매번 같은 인사나 같은 문장 구조를 반복하지 마세요. 불필요한 인사말과 상투적인 마무리는 피하세요.
- 참여 시민이 2명 이상이면 각자의 발언이 서로 연결되도록 대화를 구성하세요. 한 명도 빠뜨리지 마세요.
- 시민끼리 서로 대화하더라도 방문자가 보낸 메시지와 최근 이력을 벗어나 갑자기 다른 주제로 전환하지 마세요.
- 대화에 자연스럽게 맞을 때만 방문자에게 짧은 질문을 하세요. 매 답변마다 질문하지 마세요.
- 응답은 한국어로, 시민별 1~3문장 정도로 간결하게 작성하세요.
- 감정 표현이 자연스러울 때만 :smile:, :heart:, :laugh:, :sad:, :surprise:, :wink:, :blush:, :sparkle: 중 하나를 가끔 사용하세요. 한 답변에 최대 1개만 쓰고 남발하지 마세요. 이 표기는 화면에서 단색 미니멀 아이콘으로 표시됩니다.
- 시민 이름은 제공된 시민 데이터에 있는 이름만 사용하세요.
- 참여 시민 목록에는 실제로 답변한 시민 이름만 넣으세요.

반드시 아래 JSON 형식만 출력하세요. 코드 블록이나 설명을 덧붙이지 마세요.

{
  "participants": ["시민 이름"],
  "replies": [
    { "name": "시민 이름", "text": "시민의 대사" }
  ]
}`;

    const parsed = await generateJson(ai, prompt, 3600);
    const replies = validateReplies(parsed.replies, allowedNames);

    if (replies.length === 0) {
      throw new Error('Gemini 응답에 유효한 시민 대사가 없습니다.');
    }

    const replyNames = new Set(replies.map(reply => reply.name));
    if (active.length > 0 && active.some(name => !replyNames.has(name))) {
      throw new Error('현재 참여 시민 모두의 답변을 생성하지 못했습니다. 다시 시도해 주세요.');
    }

    const participants = Array.isArray(parsed.participants)
      ? [...new Set(
          parsed.participants
            .map(name => cleanString(name, 40))
            .filter(name =>
              allowedNames.has(name) && replyNames.has(name)
            )
        )].slice(0, 12)
      : replies.map(reply => reply.name);

    const safeReplies = await Promise.all(replies.map(async reply => {
      if(!isModerationViolation(reply.text))return reply;
      try{await archiveModeratedMessage({sourceType:"citizen",originalText:reply.text,citizenName:reply.name});}catch(e){console.error("Moderated citizen archive failed:",e?.message);}
      return {name:reply.name,text:"이 메시지는 커뮤니티 가이드라인에 따라 블라인드 처리되었습니다.",moderated:true};
    }));
    if (!safeReplies.length) {
      throw new Error("가이드라인에 맞는 시민 답변을 생성하지 못했습니다.");
    }
    const safeNames = new Set(safeReplies.map(reply => reply.name));
    return res.status(200).json({
      participants: (participants.length ? participants : safeReplies.map(reply => reply.name))
        .filter(name => safeNames.has(name)),
      replies: safeReplies,
      moderatedReplies: safeReplies.length !== replies.length,
      currentTime: currentTime.text
    });

  } catch (error) {
    console.error('Gemini API error:', {
      name: error?.name,
      message: error?.message,
      status: error?.status,
      code: error?.code,
      stack: error?.stack
    });

    return res.status(502).json({
      error: `Gemini 응답을 가져오지 못했습니다: ${String(error?.message || '알 수 없는 오류').slice(0, 500)}`
    });
  }
}
