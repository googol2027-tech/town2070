import { trackGeminiInteraction } from "../lib/gemini-usage.js";

const GEMINI_RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const GEMINI_MAX_ATTEMPTS = 4;

function geminiRetryDelay(response, retryIndex) {
  const retryAfter = response?.headers?.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const requested = Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(requested) && requested > 0) {
      return Math.min(5000, requested);
    }
  }
  return Math.min(4000, 1000 * (2 ** retryIndex));
}

function waitForGeminiRetry(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function readGeminiResponseJson(response, profile, prefix) {
  const bodyReadStart = performance.now();
  let body = "";
  try { body = await response.text(); } catch {}
  if (profile) {
    const key = `${prefix}BodyReadWallMs`;
    profile[key] = Number(((profile[key] || 0) + performance.now() - bodyReadStart).toFixed(3));
  }
  const parseStart = performance.now();
  let result = {};
  try { result = body ? JSON.parse(body) : {}; } catch {}
  if (profile) {
    const key = `${prefix}JsonParseSyncMs`;
    profile[key] = Number(((profile[key] || 0) + performance.now() - parseStart).toFixed(6));
  }
  return result;
}

async function createGeminiInteraction(env, options, profile = null) {
  const requestSerializeStart = performance.now();
  const requestOptions = { ...options };
  if (requestOptions.response_format && !Array.isArray(requestOptions.response_format)) {
    requestOptions.response_format = [requestOptions.response_format];
  }

  const requestBody = JSON.stringify(requestOptions);
  if (profile) profile.geminiRequestSerializeSyncMs = Number((performance.now() - requestSerializeStart).toFixed(6));
  let result = {};
  for (let attempt = 0; attempt < GEMINI_MAX_ATTEMPTS; attempt++) {
    let response;
    try {
      const endpoint = env.GEMINI_GATEWAY
        ? "https://town2070-gemini.internal/v1beta/interactions"
        : "https://generativelanguage.googleapis.com/v1beta/interactions";
      const requestBuildStart = performance.now();
      const geminiRequest = new Request(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": env.GEMINI_API_KEY
        },
        body: requestBody
      });
      if (profile) profile.geminiRequestConstructionSyncMs = Number(((profile.geminiRequestConstructionSyncMs || 0) + performance.now() - requestBuildStart).toFixed(6));
      response = env.GEMINI_GATEWAY
        ? await env.GEMINI_GATEWAY.fetch(geminiRequest)
        : await fetch(geminiRequest);
    } catch (error) {
      if (attempt + 1 >= GEMINI_MAX_ATTEMPTS) throw error;
      if (profile) profile.geminiRetryCount = (profile.geminiRetryCount || 0) + 1;
      await waitForGeminiRetry(750 * (2 ** attempt));
      continue;
    }

    if (response.ok) {
      result = await readGeminiResponseJson(response, profile, "geminiResponse");
      break;
    }

    const retryable = GEMINI_RETRYABLE_STATUSES.has(response.status) &&
      attempt + 1 < GEMINI_MAX_ATTEMPTS;
    if (retryable) {
      if (profile) {
        profile.geminiRetryCount = (profile.geminiRetryCount || 0) + 1;
        if (!Array.isArray(profile.geminiRetryStatuses)) profile.geminiRetryStatuses = [];
        profile.geminiRetryStatuses.push(response.status);
      }
      await waitForGeminiRetry(geminiRetryDelay(response, attempt));
      continue;
    }

    result = await readGeminiResponseJson(response, profile, "geminiErrorResponse");
    const error = new Error(result?.error?.message || `Gemini API request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }

  const outputExtractStart = performance.now();
  const output = [];
  for (const step of result.steps || []) {
    if (step.type !== "model_output" || !Array.isArray(step.content)) continue;
    for (const item of step.content) {
      if (item.type === "text" && typeof item.text === "string") output.push(item.text);
    }
  }
  const outputText = output.join("");
  if (profile) profile.geminiOutputExtractSyncMs = Number((performance.now() - outputExtractStart).toFixed(6));
  return { ...result, output_text: outputText };
}
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const clean=(v,n=500)=>typeof v==="string"?v.trim().slice(0,n):"";
const iso=()=>new Date().toISOString();
const KOREA_WEEKDAYS=["일요일","월요일","화요일","수요일","목요일","금요일","토요일"];
export function koreaTime(date = new Date()){
  const koreaDate = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const year = koreaDate.getUTCFullYear();
  const month = koreaDate.getUTCMonth() + 1;
  const day = koreaDate.getUTCDate();
  const weekday = KOREA_WEEKDAYS[koreaDate.getUTCDay()];
  const hour = String(koreaDate.getUTCHours()).padStart(2, "0");
  const minute = String(koreaDate.getUTCMinutes()).padStart(2, "0");
  return `${year}년 ${month}월 ${day}일 ${weekday} ${hour}:${minute}`;
}
export function period(date = new Date()){
  // Korea stays on UTC+9 year-round; avoid a second Intl formatter on every run.
  const h = (date.getUTCHours() + 9) % 24;
  return h>=5&&h<11?"아침":h>=11&&h<17?"낮":h>=17&&h<21?"저녁":"밤";
}
function normalize(citizens){const source=Array.isArray(citizens)?citizens:[],out=[],limit=Math.min(source.length,20);for(let i=0;i<limit;i++){const c=source[i];if(!c||typeof c.name!=="string"||c.visible===false)continue;const name=clean(c.name,40);if(!name)continue;const age=Number(c.age);out.push({name,job:clean(c.job,80),age:Number.isFinite(age)?age:null,mood:clean(c.mood,80),personality:clean(c.personality,500),bio:clean(c.bio,700),likes:clean(c.likes,200),status:clean(c.status,100),friend:clean(c.friend,40)});}return out;}
export function parseJson(value) {
  const source = String(value ?? "").replace(/^\uFEFF/, "").trim();
  // Fast path: expected output is valid JSON; defer recovery scans until needed.
  try { return JSON.parse(source); } catch {}

  const unfenced = source
    .replace(/^\x60\x60\x60(?:json)?\s*/i, "")
    .replace(/\s*\x60\x60\x60$/, "");
  if (unfenced !== source) {
    try { return JSON.parse(unfenced); } catch {}
  }

  const candidates = unfenced === source ? [source] : [unfenced, source];
  for (const candidate of candidates) {
    const normalized = candidate.replace(/,\s*([}\]])/g, "$1");
    if (normalized !== candidate) {
      try { return JSON.parse(normalized); } catch {}
    }
    const objectStart = candidate.indexOf("{");
    if (objectStart < 0) continue;
    let depth = 0, inString = false, escaped = false;
    for (let i = objectStart; i < candidate.length; i++) {
      const ch = candidate[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        const objectText = candidate.slice(objectStart, i + 1).replace(/,\s*([}\]])/g, "$1");
        try { return JSON.parse(objectText); } catch { break; }
      }
    }
  }
  throw new Error("Gemini JSON 응답을 해석하지 못했습니다.");
}
function validateFeed(value,allowed){if(!Array.isArray(value))return[];const used=new Set(),out=[],limit=Math.min(value.length,10);for(let i=0;i<limit;i++){const x=value[i],name=clean(x?.name,40),text=clean(x?.text,500);if(!allowed.has(name)||!text||used.has(name))continue;used.add(name);out.push({name,text,tag:clean(x?.tag,30)||"시민 일상"});}return out;}
function validateEvent(x){if(!x||typeof x!=="object")return null;const title=clean(x.title,100),text=clean(x.text,300),icon=clean(x.icon,8)||"🏙️";return title&&text?{title,text,icon}:null;}
function stagger(count){const out=[];let t=Date.now()-Math.floor(Math.random()*4)*60000;for(let i=0;i<count;i++){out.push(new Date(t).toISOString());t-= (3+Math.floor(Math.random()*6))*60000;}for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;}
async function latest(env){const [p,e]=await Promise.all([env.DB.prepare("SELECT citizen_name,content,tag,created_at FROM citizen_posts ORDER BY created_at DESC LIMIT 10").all(),env.DB.prepare("SELECT title,content,created_at FROM city_announcements ORDER BY created_at DESC LIMIT 1").all()]);const posts=p.results||[],events=e.results||[];return{generatedAt:posts[0]?.created_at||null,feed:posts.map(x=>({name:x.citizen_name,text:x.content,tag:x.tag||"시민 일상",createdAt:x.created_at})),event:events.length?{icon:"🏙️",title:events[0].title,text:events[0].content,createdAt:events[0].created_at}:null};}
async function recent(env){const since=new Date(Date.now()-86400000).toISOString();const [p,e]=await Promise.all([env.DB.prepare("SELECT citizen_name,content,tag,created_at FROM citizen_posts WHERE created_at>=? ORDER BY created_at DESC LIMIT 40").bind(since).all(),env.DB.prepare("SELECT title,content,created_at FROM city_announcements WHERE created_at>=? ORDER BY created_at DESC LIMIT 8").bind(since).all()]);return{posts:(p.results||[]).map(x=>({name:x.citizen_name,text:x.content,tag:x.tag||"시민 일상",createdAt:x.created_at})),events:(e.results||[]).map(x=>({title:x.title,text:x.content,createdAt:x.created_at}))};}
export async function runFeedGeneration(env,runtimeProfile=null){
 const now=iso(),profile={feedModuleImportWallMs:Number(runtimeProfile?.feedModuleImportWallMs||0)};
 const mark=()=>performance.now();
 const elapsed=start=>Number((performance.now()-start).toFixed(6));
 const totalStart=mark();let phase="claim";
 // Atomically claim the hourly slot in one D1 statement. The conditional UPSERT
 // preserves the existing 55-minute lease and prevents concurrent cron runs.
 const claimStart=mark();
 const claimed=await env.DB.prepare("INSERT INTO city_feed_schedule(id,next_run_at,last_run_at,updated_at) VALUES(1,?,NULL,?) ON CONFLICT(id) DO UPDATE SET next_run_at=excluded.next_run_at,updated_at=excluded.updated_at WHERE city_feed_schedule.next_run_at IS NULL OR city_feed_schedule.next_run_at<=? RETURNING id").bind(new Date(Date.now()+55*60000).toISOString(),now,new Date(Date.now()+60000).toISOString()).first();
 profile.claimWallMs=elapsed(claimStart);
 if(!claimed && runtimeProfile?.scheduled)return {skipped:true};
 if(!claimed)return{...(await latest(env)),skipped:true,reason:"다음 업데이트 예정 시간이 아직 되지 않았거나 다른 실행이 피드를 생성 중입니다."};
 const slot=crypto.randomUUID();phase="slot-insert";const slotStart=mark();await env.DB.prepare("INSERT INTO city_generation_slots(id,slot_start,status,created_at) VALUES(?,?,'running',?)").bind(slot,now,now).run();profile.slotInsertWallMs=elapsed(slotStart);
 try{
  phase="settings-history-read";
  const settingsRead=(async()=>{const started=mark();const row=await env.DB.prepare("SELECT json_extract(config_json, '$.citizens') AS citizens_json FROM app_settings WHERE id=1").first();return{row,wall:elapsed(started)}})();
  const historyRead=(async()=>{const started=mark();const data=await recent(env);return{data,wall:elapsed(started)}})();
  const [settingsResult,historyResult]=await Promise.all([settingsRead,historyRead]);
  const settings=settingsResult.row;profile.settingsReadWallMs=settingsResult.wall;const history=historyResult.data;profile.historyReadWallMs=historyResult.wall;
  let citizenData=[];const normalizeStart=mark();try{citizenData=JSON.parse(settings?.citizens_json||"[]")}catch{}const citizens=normalize(citizenData);profile.normalizeSyncMs=elapsed(normalizeStart);profile.citizenCount=citizens.length;if(!citizens.length)throw new Error("시민 정보가 없습니다.");
  const allowedStart=mark();const allowed=new Set(citizens.map(c=>c.name));profile.allowedSetBuildSyncMs=elapsed(allowedStart);
  const clockNow=new Date(),time=koreaTime(clockNow),timePeriod=period(clockNow);
  const promptDataStart=mark();const citizensJson=JSON.stringify(citizens),historyPostsJson=JSON.stringify(history.posts),historyEventsJson=JSON.stringify(history.events);profile.promptDataSerializeSyncMs=elapsed(promptDataStart);
  const promptStart=mark();const prompt=`당신은 TOWN 2070 가상 미래 도시의 생활 시뮬레이션 AI입니다.
현재 한국 시간: ${time}
현재 시간대: ${timePeriod}
[시민 정보]
${citizensJson}
[이전 24시간의 시민 일상]
${historyPostsJson}
[이전 24시간의 도시 공지]
${historyEventsJson}
반드시 다음 규칙을 지키세요.
1. 시간의 흐름: 이전 기록 이후 시간이 지난 것처럼 새로운 일상을 만드세요. 현재 시간대에 맞는 활동을 반영하고 아침·낮·저녁·밤의 활동을 구분하세요.
2. 시민의 개성: 직업, 성격, 관심사, 친구 관계를 반영하고 시민마다 말투와 생각이 달라야 합니다.
3. 이야기의 연속성: 이전 약속, 만남, 사건, 고민을 이어 가고 과거를 처음 겪는 것처럼 반복하지 마세요.
4. 중복 방지: 이전 게시물과 같거나 사실상 같은 내용을 만들지 말고 새로운 경험과 생각을 만드세요.
5. 시민 피드: 서로 다른 시민의 게시물 4~6개를 생성하고 제공된 이름만 사용하세요. 각 게시물은 name,text,tag를 포함하고 자연스러운 한국어 1~2문장으로 작성하세요.
6. 도시 공지: event는 공식 도시 공지 1개 또는 null입니다. 이전 공지를 반복하지 말고 새 공지가 자연스럽지 않으면 null을 반환하세요.
반드시 JSON만 출력하세요.
{"feed":[{"name":"시민 이름","text":"새로운 일상","tag":"분류"}],"event":{"icon":"이모지","title":"공지 제목","text":"공지 내용"}}
event는 반드시 객체 또는 null입니다.`;profile.promptBuildSyncMs=elapsed(promptStart);profile.promptChars=prompt.length;profile.historyPostCount=history.posts.length;profile.historyEventCount=history.events.length;
  if(!env.GEMINI_API_KEY)throw new Error("GEMINI_API_KEY가 없습니다.");profile.geminiRetryCount=0;const ai={interactions:{create:options=>createGeminiInteraction(env,options,profile)}};profile.geminiTransport=env.GEMINI_GATEWAY?"service-binding-gateway":"direct-rest";
  phase="gemini";const geminiStart=mark();
  const interactionOptions={
   model:"gemini-3.5-flash-lite",store:false,input:prompt,
   response_format:{type:"text",mime_type:"application/json",schema:{
    type:"object",properties:{
     feed:{type:"array",items:{type:"object",properties:{name:{type:"string"},text:{type:"string"},tag:{type:"string"}},required:["name","text","tag"]}},
     event:{anyOf:[{type:"object",properties:{icon:{type:"string"},title:{type:"string"},text:{type:"string"}},required:["title","text"]},{type:"null"}]}
    },required:["feed","event"]
   }},
   generation_config:{max_output_tokens:2400,thinking_level:"medium"}
  };
  let interaction=await trackGeminiInteraction(env,ai,interactionOptions,"scheduled_feed",profile);
  profile.geminiCallWallMs=elapsed(geminiStart);
  phase="response-parse-validation";const validationStart=mark();let parsed;
  const responseParseStart=mark();
  try {
   parsed=parseJson(interaction.output_text||"");
   profile.responseParseSyncMs=elapsed(responseParseStart);
  } catch(firstParseError) {
   profile.responseParseSyncMs=elapsed(responseParseStart);
   profile.geminiParseRetryCount=1;
   phase="gemini-parse-retry";const parseRetryStart=mark();
   interaction=await trackGeminiInteraction(env,ai,{
    ...interactionOptions,
    input:prompt+"\n\n출력 검증 지시: 직전 응답이 JSON 문법 검증을 통과하지 못했습니다. 내용을 간결하게 다시 생성하고, 완결된 JSON 객체 하나만 출력하세요. 마크다운 코드펜스, 설명, 주석, 마지막 쉼표는 금지합니다."
   },"scheduled_feed_json_retry",profile);
   profile.geminiParseRetryWallMs=elapsed(parseRetryStart);
   phase="response-parse-validation";
   const retryParseStart=mark();
   try { parsed=parseJson(interaction.output_text||""); }
   catch { profile.responseParseRetrySyncMs=elapsed(retryParseStart);throw new Error("Gemini가 JSON 형식의 응답을 두 차례 연속 반환하지 못했습니다."); }
   profile.responseParseRetrySyncMs=elapsed(retryParseStart);
  }
  const feedValidationStart=mark();const feed=validateFeed(parsed.feed,allowed),event=validateEvent(parsed.event);profile.feedValidationSyncMs=elapsed(feedValidationStart);profile.parseAndValidationSyncMs=elapsed(validationStart);profile.generatedPostCount=feed.length;if(!feed.length)throw new Error("유효한 시민 피드가 없습니다.");
  const persistBuildStart=mark();const staggerStart=mark();const times=stagger(feed.length);profile.staggerSyncMs=elapsed(staggerStart);const completed=iso();const statementBuildStart=mark();const postStatements=feed.map((x,i)=>env.DB.prepare("INSERT INTO citizen_posts(id,citizen_name,content,created_at,slot_start,tag) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),x.name,x.text,times[i],now,x.tag));profile.generatedEvent=Boolean(event);if(event)postStatements.push(env.DB.prepare("INSERT INTO city_announcements(id,title,content,created_at,slot_start) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),event.title,event.text,completed,now));profile.persistStatementCount=postStatements.length;profile.statementBuildSyncMs=elapsed(statementBuildStart);profile.persistPayloadBuildSyncMs=elapsed(persistBuildStart);
  phase="posts-persist";const postsPersistStart=mark();await env.DB.batch(postStatements);profile.postsPersistWallMs=elapsed(postsPersistStart);
  const next=new Date(Date.now()+3600000).toISOString();
  phase="slot-finalize";const finalizeStart=mark();await env.DB.batch([env.DB.prepare("UPDATE city_generation_slots SET status='completed',completed_at=? WHERE id=?").bind(completed,slot),env.DB.prepare("UPDATE city_feed_schedule SET next_run_at=?,last_run_at=?,updated_at=? WHERE id=1").bind(next,completed,completed)]);profile.finalizeWallMs=elapsed(finalizeStart);
  profile.phase="completed";profile.totalWallMs=elapsed(totalStart);console.log("feed_cpu_context",JSON.stringify({posts:profile.generatedPostCount, citizens:profile.citizenCount, history:profile.historyPostCount, events:profile.historyEventCount, prompt:profile.promptChars, retries:profile.geminiRetryCount, parseRetry:profile.geminiParseRetryCount||0, statements:profile.persistStatementCount, totalWallMs:profile.totalWallMs,normalizeMs:profile.normalizeSyncMs,promptSerializeMs:profile.promptDataSerializeSyncMs,promptBuildMs:profile.promptBuildSyncMs,requestSerializeMs:profile.geminiRequestSerializeSyncMs,outputExtractMs:profile.geminiOutputExtractSyncMs,responseParseMs:profile.responseParseSyncMs,validationMs:profile.feedValidationSyncMs,statementBuildMs:profile.statementBuildSyncMs}));
  if(runtimeProfile?.scheduled)return {success:true};
  return{generatedAt:completed,feed:feed.map((x,i)=>({...x,createdAt:times[i]})),event,intervalHours:1,nextRunAt:next,success:true};
 }catch(error){profile.phase=phase;profile.totalWallMs=elapsed(totalStart);profile.failurePhase=error?.name||"Error";profile.failureHttpStatus=Number(error?.status||error?.statusCode||0)||null;const retry=iso();await env.DB.batch([env.DB.prepare("UPDATE city_generation_slots SET status='failed',completed_at=? WHERE id=?").bind(retry,slot),env.DB.prepare("UPDATE city_feed_schedule SET next_run_at=?,updated_at=? WHERE id=1").bind(retry,retry)]);console.error("D1 feed generation failure profile:",JSON.stringify(profile));console.error("D1 feed generation error:",error?.message||error);throw error;}
}
export default async function feedHandler(request,env){if(request.method==="GET")return json(await latest(env));if(request.method==="POST"){const supplied=request.headers.get("X-Cron-Secret");if(!env.CRON_SECRET||supplied!==env.CRON_SECRET)return json({error:"예약 실행 인증에 실패했습니다."},401);try{return json(await runFeedGeneration(env));}catch(e){return json({error:"피드 생성 또는 저장에 실패했습니다.",detail:e?.message||"알 수 없는 오류"},502);}}return json({error:"Method not allowed."},405);}
