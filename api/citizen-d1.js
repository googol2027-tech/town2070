import { createCipheriv, createDecipheriv, createHash, createHmac, createSecretKey, randomBytes, timingSafeEqual } from "node:crypto";
import { identityViolation, contentViolation } from "../lib/content-moderation.js";

const COOKIE = "town2070_citizen";
const DEVICE_COOKIE = "town2070_device";
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const json = (data,status=200,headers={}) => new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}});
const clean = (v,n=200) => String(v??"").trim().normalize("NFKC").slice(0,n);
const nowIso = () => new Date().toISOString();
const SEOUL_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"});
const dateKey = () => SEOUL_DATE_FORMATTER.format(new Date());
const dateKeyFor = value => SEOUL_DATE_FORMATTER.format(new Date(value));
const validNickname = v => /^[A-Za-z0-9가-힣_ -]{2,16}$/u.test(v);
function secret(env){const v=env.CITIZEN_SESSION_SECRET||env.ADMIN_SESSION_SECRET;if(typeof v!=="string"||v.length<32)throw new Error("시민 세션 서명용 비밀키가 설정되지 않았습니다.");return v;}
let cachedHmacSecret="",cachedHmacKey=null,cachedPasswordSecret="",cachedPasswordKey=null;
function hmacKey(env){const value=secret(env);if(value!==cachedHmacSecret){cachedHmacSecret=value;cachedHmacKey=createSecretKey(Buffer.from(value,"utf8"));}return cachedHmacKey;}
function sign(value,env){return createHmac("sha256",hmacKey(env)).update(value).digest("base64url");}
function cookies(request){return Object.fromEntries((request.headers.get("Cookie")||"").split(";").map(p=>{const i=p.indexOf("=");if(i<0)return ["",""];try{return [p.slice(0,i).trim(),decodeURIComponent(p.slice(i+1).trim())]}catch{return ["",""]}}).filter(x=>x[0]));}
function cookie(name,value,maxAge){return name+"="+encodeURIComponent(value)+"; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age="+maxAge;}
function passwordHashFromVerifier(salt,verifier){const s=String(salt||""),v=String(verifier||"");if(!/^[0-9a-f]{32}$/i.test(s)||!/^[0-9a-f]{128}$/i.test(v))return "";return "scrypt$16384$8$1$"+s.toLowerCase()+"$"+v.toLowerCase();}
function passwordEncryptionKey(env){const value=secret(env);if(value!==cachedPasswordSecret){cachedPasswordSecret=value;cachedPasswordKey=createHash("sha256").update("town2070-citizen-password-v1:"+value).digest();}return cachedPasswordKey;}
function encryptPasswordHash(encoded,env){
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",passwordEncryptionKey(env),iv);
 cipher.setAAD(Buffer.from("town2070-citizen-password-v1"));
 const encrypted=Buffer.concat([cipher.update(String(encoded),"utf8"),cipher.final()]);
 return "scrypt-encrypted$1$"+iv.toString("hex")+"$"+cipher.getAuthTag().toString("hex")+"$"+encrypted.toString("hex");
}
function decryptPasswordHash(encoded,env){
 const value=String(encoded||"");
 if(value.startsWith("scrypt$"))return value;
 const p=value.split("$");
 if(p.length!==5||p[0]!=="scrypt-encrypted"||p[1]!=="1"||!/^[0-9a-f]{24}$/i.test(p[2])||!/^[0-9a-f]{32}$/i.test(p[3])||!/^[0-9a-f]+$/i.test(p[4]))return "";
 try{
  const decipher=createDecipheriv("aes-256-gcm",passwordEncryptionKey(env),Buffer.from(p[2],"hex"));
  decipher.setAAD(Buffer.from("town2070-citizen-password-v1"));
  decipher.setAuthTag(Buffer.from(p[3],"hex"));
  return Buffer.concat([decipher.update(Buffer.from(p[4],"hex")),decipher.final()]).toString("utf8");
 }catch{return "";}
}
function verifyStoredProof(account,challenge,proof,env){const parts=String(challenge||"").split(".");if(parts.length!==2||!/^[A-Za-z0-9_-]+$/.test(parts[0])||!/^[A-Za-z0-9_-]+$/.test(parts[1])||!/^[0-9a-f]{64}$/i.test(String(proof||"")))return false;const expectedSignature=Buffer.from(sign("citizen-login-v1:"+parts[0],env));const suppliedSignature=Buffer.from(parts[1]);if(expectedSignature.length!==suppliedSignature.length||!timingSafeEqual(expectedSignature,suppliedSignature))return false;let payload;try{payload=JSON.parse(Buffer.from(parts[0],"base64url").toString("utf8"));}catch{return false;}if(payload?.sub!==account.id||payload?.usernameKey!==account.username_key||Number(payload.exp)<=Math.floor(Date.now()/1000)||!payload.jti)return false;const stored=decryptPasswordHash(account.password_hash,env).split("$");if(stored.length!==6||stored[0]!=="scrypt"||stored[4]!==payload.salt||Number(stored[1])!==Number(payload.N)||Number(stored[2])!==Number(payload.r)||Number(stored[3])!==Number(payload.p))return false;const message="town2070-citizen-login-v1|"+challenge+"|"+account.username_key;const expectedProof=createHmac("sha256",Buffer.from(stored[5],"hex")).update(message).digest(),suppliedProof=Buffer.from(String(proof),"hex");return expectedProof.length===suppliedProof.length&&timingSafeEqual(expectedProof,suppliedProof);}
async function consumePasswordProof(env,account,challenge,proof){const parts=String(challenge||"").split(".");if(parts.length!==2||!verifyStoredProof(account,challenge,proof,env))return false;let payload;try{payload=JSON.parse(Buffer.from(parts[0],"base64url").toString("utf8"));}catch{return false;}const now=Math.floor(Date.now()/1000);const consumed=await env.DB.prepare("INSERT OR IGNORE INTO citizen_auth_rate_limits(rate_key,action,window_started_at,request_count,updated_at) VALUES(?,?,?,1,?) RETURNING rate_key").bind(hash("login-challenge:"+payload.jti,env),"login-challenge-used",now,nowIso()).first();return !!consumed;}
function publicAccount(a,visitDays=0,conversations=0){return{id:a.id,username:a.username,nickname:a.nickname||a.username,avatarDataUrl:a.avatar_data_url||"",status:a.status,citizenshipType:a.citizenship_type,citizenshipIssuedAt:a.citizenship_issued_at,visitDays,conversations,requirements:{visitDays:["general","special"].includes(a.citizenship_type)?30:7,conversations:["general","special"].includes(a.citizenship_type)?30:7}};}
export async function readAccount(request,env){const token=cookies(request)[COOKIE];if(!token)return null;const p=token.split(".");if(p.length!==2)return null;const expected=sign(p[0],env);const a=Buffer.from(expected),b=Buffer.from(p[1]);if(a.length!==b.length||!timingSafeEqual(a,b))return null;let payload;try{payload=JSON.parse(Buffer.from(p[0],"base64url").toString("utf8"))}catch{return null}if(!payload?.sub||Number(payload.exp)<=Math.floor(Date.now()/1000))return null;const row=await env.DB.prepare("SELECT id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at FROM citizen_accounts WHERE id=?").bind(payload.sub).first();if(!row||row.status!=="active"||Number(row.token_version)!==Number(payload.ver))return null;return row;}
function setSession(account,env){const payload=Buffer.from(JSON.stringify({sub:account.id,ver:account.token_version,exp:Math.floor(Date.now()/1000)+SESSION_SECONDS})).toString("base64url");return cookie(COOKIE,payload+"."+sign(payload,env),SESSION_SECONDS);}
function getIp(request){return (request.headers.get("CF-Connecting-IP")||request.headers.get("X-Real-IP")||request.headers.get("X-Forwarded-For")||"unknown").split(",")[0].trim().slice(0,128);}
function hash(value,env){return createHmac("sha256",hmacKey(env)).update(value).digest("hex");}
async function rateAllowed(request,env,action,limit,seconds,subject=""){const identity=subject?"subject:"+clean(subject,64).toLocaleLowerCase("ko-KR"):"ip:"+getIp(request);const key=hash(identity,env),now=Math.floor(Date.now()/1000);const row=await env.DB.prepare("INSERT INTO citizen_auth_rate_limits(rate_key,action,window_started_at,request_count,updated_at) VALUES(?,?,?,1,?) ON CONFLICT(rate_key,action) DO UPDATE SET request_count=CASE WHEN citizen_auth_rate_limits.window_started_at<=? THEN 1 ELSE citizen_auth_rate_limits.request_count+1 END,window_started_at=CASE WHEN citizen_auth_rate_limits.window_started_at<=? THEN excluded.window_started_at ELSE citizen_auth_rate_limits.window_started_at END,updated_at=excluded.updated_at RETURNING request_count,window_started_at").bind(key,action,now,nowIso(),now-seconds,now-seconds).first();return Number(row.request_count)<=limit;}
export async function recordConversation(request,env){const account=await readAccount(request,env);if(!account)return;const day=dateKey();await env.DB.batch([env.DB.prepare("INSERT INTO citizen_conversations(id,account_id,created_at) VALUES(?,?,?)").bind(crypto.randomUUID(),account.id,nowIso()),env.DB.prepare("INSERT OR IGNORE INTO citizen_conversation_days(account_id,conversation_date,created_at) VALUES(?,?,?)").bind(account.id,day,nowIso())]);}
async function counts(env,table,where,params){const row=await env.DB.prepare("SELECT COUNT(*) AS n FROM "+table+" WHERE "+where).bind(...params).first();return Number(row?.n||0);}
async function me(request,env,account){
 const today=dateKey(),now=nowIso();
 await env.DB.prepare("INSERT OR IGNORE INTO citizen_attendance(account_id,visit_date,created_at) VALUES(?,?,?)").bind(account.id,today,now).run();
 const issuedDate=account.citizenship_issued_at||account.created_at;
 const issuedDay=dateKeyFor(issuedDate);
 const metrics=await env.DB.prepare(`
 WITH p AS (SELECT ? AS account_id,? AS issued_day)
 SELECT
  (SELECT COUNT(*) FROM citizen_attendance WHERE account_id=p.account_id) AS visit_days,
  (SELECT COUNT(*) FROM citizen_conversations WHERE account_id=p.account_id) AS conversations,
  (SELECT COUNT(*) FROM citizen_conversation_days WHERE account_id=p.account_id AND conversation_date>=p.issued_day) AS conversation_days,
  (SELECT COUNT(*) FROM citizen_messages WHERE recipient_account_id=p.account_id AND sender_type='admin' AND read_at IS NULL) AS unread,
  (SELECT COUNT(*) FROM citizen_test_progress WHERE account_id=p.account_id AND stage='general' AND activity_type IN ('both','attendance')) AS general_test_visits,
  (SELECT COUNT(*) FROM citizen_test_progress WHERE account_id=p.account_id AND stage='general' AND activity_type IN ('both','conversation')) AS general_test_conversations,
  (SELECT COUNT(*) FROM citizen_test_progress WHERE account_id=p.account_id AND stage='special' AND activity_type IN ('both','attendance') AND ((SELECT created_at FROM citizen_rights_audit WHERE account_id=p.account_id AND action='revoke_special' ORDER BY created_at DESC LIMIT 1) IS NULL OR created_at>(SELECT created_at FROM citizen_rights_audit WHERE account_id=p.account_id AND action='revoke_special' ORDER BY created_at DESC LIMIT 1))) AS special_test_visits,
  (SELECT COUNT(*) FROM citizen_test_progress WHERE account_id=p.account_id AND stage='special' AND activity_type IN ('both','conversation') AND ((SELECT created_at FROM citizen_rights_audit WHERE account_id=p.account_id AND action='revoke_special' ORDER BY created_at DESC LIMIT 1) IS NULL OR created_at>(SELECT created_at FROM citizen_rights_audit WHERE account_id=p.account_id AND action='revoke_special' ORDER BY created_at DESC LIMIT 1))) AS special_test_conversations,
  (SELECT id FROM citizen_rights_audit WHERE account_id=p.account_id AND action IN ('grant_general','revoke_general','grant_special','revoke_special') ORDER BY created_at DESC LIMIT 1) AS latest_right_id,
  (SELECT action FROM citizen_rights_audit WHERE account_id=p.account_id AND action IN ('grant_general','revoke_general','grant_special','revoke_special') ORDER BY created_at DESC LIMIT 1) AS latest_right_action,
  (SELECT previous_type FROM citizen_rights_audit WHERE account_id=p.account_id AND action IN ('grant_general','revoke_general','grant_special','revoke_special') ORDER BY created_at DESC LIMIT 1) AS latest_right_previous_type,
  (SELECT next_type FROM citizen_rights_audit WHERE account_id=p.account_id AND action IN ('grant_general','revoke_general','grant_special','revoke_special') ORDER BY created_at DESC LIMIT 1) AS latest_right_next_type,
  (SELECT created_at FROM citizen_rights_audit WHERE account_id=p.account_id AND action IN ('grant_general','revoke_general','grant_special','revoke_special') ORDER BY created_at DESC LIMIT 1) AS latest_right_created_at,
  (SELECT created_at FROM citizen_rights_audit WHERE account_id=p.account_id AND action='revoke_special' ORDER BY created_at DESC LIMIT 1) AS latest_revoke_at
 FROM p
 `).bind(account.id,issuedDay).first();
 const visitDays=Number(metrics?.visit_days||0),conversations=Number(metrics?.conversations||0),conversationDays=Number(metrics?.conversation_days||0),unread=Number(metrics?.unread||0);
 const generalVisits=visitDays+Number(metrics?.general_test_visits||0);
 const generalTalkDays=conversationDays+Number(metrics?.general_test_conversations||0);
 const latest=metrics?.latest_right_id?{id:metrics.latest_right_id,action:metrics.latest_right_action,previous_type:metrics.latest_right_previous_type,next_type:metrics.latest_right_next_type,created_at:metrics.latest_right_created_at}:null;
 const latestRevoke=metrics?.latest_revoke_at||"";
 let current=account,rightsChanged=false,messageAdded=false;
 if(account.citizenship_type==="none"&&generalVisits>=7&&generalTalkDays>=7){
  const changed=await env.DB.prepare("UPDATE citizen_accounts SET citizenship_type='general',citizenship_issued_at=?,updated_at=? WHERE id=? AND citizenship_type='none' RETURNING id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at").bind(now,now,account.id).first();
  if(changed){
   current=changed;
   const reacquired=latest?.action==="revoke_general";
   await env.DB.batch([
    env.DB.prepare("INSERT INTO citizen_rights_audit(id,account_id,actor,action,previous_type,next_type,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),account.id,"system","grant_general","none","general",now),
    env.DB.prepare("INSERT INTO citizen_messages(id,recipient_account_id,sender_type,message_kind,subject,body,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),account.id,"admin","citizenship_issued",reacquired?"일반시민권 재취득 안내":"일반시민권 발급 안내",reacquired?"축하합니다. 박탈되었던 일반시민권을 다시 취득했습니다.":"축하합니다. 7일 출석과 서로 다른 7일 대화 조건을 충족하여 일반시민권이 자동 발급되었습니다. 일반시민 로그인 화면에서 특별시민 후보 조건을 확인할 수 있습니다.",now)
   ]);
   rightsChanged=true;
   messageAdded=true;
  }
 }
 const issueDate=current.citizenship_issued_at||current.created_at;
 const revokeDate=latestRevoke;
 const specialBaselineDate=revokeDate&&Date.parse(revokeDate)>Date.parse(issueDate)?revokeDate:issueDate;
 const issueDay=dateKeyFor(specialBaselineDate);
 const specialProgress=await env.DB.prepare(`
 WITH p AS (SELECT ? AS account_id,? AS issue_day)
 SELECT
  (SELECT COUNT(*) FROM citizen_attendance WHERE account_id=p.account_id AND visit_date>p.issue_day) AS visit_days,
  (SELECT COUNT(*) FROM citizen_conversation_days WHERE account_id=p.account_id AND conversation_date>p.issue_day) AS conversation_days
 FROM p
 `).bind(account.id,issueDay).first();
 const specialVisitDays=Number(specialProgress?.visit_days||0)+Number(metrics?.special_test_visits||0);
 const specialConversationDays=Number(specialProgress?.conversation_days||0)+Number(metrics?.special_test_conversations||0);
 const specialEligible=current.citizenship_type==="general"&&specialVisitDays>=30&&specialConversationDays>=30;
 if(specialEligible){
  const marker=await env.DB.prepare("INSERT OR IGNORE INTO citizen_rights_audit(id,account_id,actor,action,previous_type,next_type,created_at) VALUES(?,?,'system','special_invitation_sent','general','general',?) RETURNING id").bind(crypto.randomUUID(),account.id,now).first();
  if(marker){
   const inserted=await env.DB.prepare("INSERT INTO citizen_messages(id,recipient_account_id,sender_type,message_kind,subject,body,created_at) SELECT ?,?,'admin','special_invitation','특별시민 후보 공모 제안','축하합니다. 일반시민으로서 30일 출석과 30일 대화 조건을 충족했습니다. TOWN 2070 관리자가 특별시민 후보 공모를 제안합니다. 참여 의사를 받은 메시지함에서 답장해 주세요.',? WHERE NOT EXISTS (SELECT 1 FROM citizen_messages WHERE recipient_account_id=? AND message_kind='special_invitation')").bind(crypto.randomUUID(),account.id,now,account.id).run();
   if(inserted.meta?.changes)messageAdded=true;
  }
 }
 let finalRight=latest,unreadNow=unread;
 if(rightsChanged||messageAdded){
  const refreshed=await env.DB.prepare(`
   WITH p AS (SELECT ? AS account_id)
   SELECT
    (SELECT id FROM citizen_rights_audit WHERE account_id=p.account_id AND action IN ('grant_general','revoke_general','grant_special','revoke_special') ORDER BY created_at DESC LIMIT 1) AS id,
    (SELECT action FROM citizen_rights_audit WHERE account_id=p.account_id AND action IN ('grant_general','revoke_general','grant_special','revoke_special') ORDER BY created_at DESC LIMIT 1) AS action,
    (SELECT previous_type FROM citizen_rights_audit WHERE account_id=p.account_id AND action IN ('grant_general','revoke_general','grant_special','revoke_special') ORDER BY created_at DESC LIMIT 1) AS previous_type,
    (SELECT next_type FROM citizen_rights_audit WHERE account_id=p.account_id AND action IN ('grant_general','revoke_general','grant_special','revoke_special') ORDER BY created_at DESC LIMIT 1) AS next_type,
    (SELECT created_at FROM citizen_rights_audit WHERE account_id=p.account_id AND action IN ('grant_general','revoke_general','grant_special','revoke_special') ORDER BY created_at DESC LIMIT 1) AS created_at,
    (SELECT COUNT(*) FROM citizen_messages WHERE recipient_account_id=p.account_id AND sender_type='admin' AND read_at IS NULL) AS unread
   FROM p
  `).bind(account.id).first();
  if(rightsChanged)finalRight=refreshed?.id?{id:refreshed.id,action:refreshed.action,previous_type:refreshed.previous_type,next_type:refreshed.next_type,created_at:refreshed.created_at}:null;
  if(messageAdded)unreadNow=Number(refreshed?.unread||0);
 }
 return json({authenticated:true,account:{...publicAccount(current,generalVisits,conversations),conversationDays:current.citizenship_type==="general"||current.citizenship_type==="special"?specialConversationDays:generalTalkDays,specialProgress:{visitDays:specialVisitDays,conversationDays:specialConversationDays,required:30},unreadMessageCount:unreadNow,latestRightsChange:finalRight?{id:finalRight.id,action:finalRight.action,previousType:finalRight.previous_type,nextType:finalRight.next_type,occurredAt:finalRight.created_at}:null}});
}
export default async function citizenHandler(request,env){const url=new URL(request.url),action=url.searchParams.get("action")||"";const origin=request.headers.get("Origin");if(origin&&origin!==url.origin)return json({error:"요청 출처가 올바르지 않습니다."},403);if(request.headers.get("Sec-Fetch-Site")==="cross-site")return json({error:"요청 출처가 올바르지 않습니다."},403);let body={};if(request.method==="POST"){const declared=Number(request.headers.get("Content-Length")||0);if(declared>524288)return json({error:"요청 데이터가 너무 큽니다."},413);try{body=await request.json()}catch{return json({error:"요청 본문이 올바르지 않습니다."},400)}}try{
if(action==="username-check"&&request.method==="GET"){const username=clean(url.searchParams.get("username"),24);if(!/^[A-Za-z0-9가-힣_-]{3,24}$/u.test(username)||identityViolation(username))return json({available:false,error:"사용할 수 없는 시민 아이디입니다."},400);const row=await env.DB.prepare("SELECT 1 AS found FROM citizen_accounts WHERE username_key=?").bind(username.toLocaleLowerCase("ko-KR")).first();return json({available:!row});}
if(action==="nickname-check"&&request.method==="GET"){const nickname=clean(url.searchParams.get("nickname"),16);if(!validNickname(nickname)||identityViolation(nickname))return json({available:false,error:"사용할 수 없는 닉네임입니다."},400);const row=await env.DB.prepare("SELECT 1 AS found FROM citizen_accounts WHERE nickname_key=?").bind(nickname.toLocaleLowerCase("ko-KR")).first();return json({available:!row});}
if(action==="register"&&request.method==="POST"){const username=clean(body.username,24),nickname=clean(body.nickname,16),passwordHash=passwordHashFromVerifier(body.passwordSalt,body.passwordVerifier);if(!/^[A-Za-z0-9가-힣_-]{3,24}$/u.test(username))return json({error:"시민 아이디는 한글·영문·숫자·밑줄·하이픈으로 3~24자 입력해 주세요."},400);if(!validNickname(nickname))return json({error:"닉네임은 2~16자로 입력해 주세요."},400);if(identityViolation(username)||identityViolation(nickname))return json({error:"운영 주체를 사칭하거나 제한되는 아이디와 닉네임은 사용할 수 없습니다."},400);if(!passwordHash)return json({error:"비밀번호 보안 정보를 확인할 수 없습니다. 다시 시도해 주세요."},400);const ipAllowed=await rateAllowed(request,env,"signup-ip-10m",20,600);if(!ipAllowed)return json({error:"이 네트워크에서 가입 요청이 집중되었습니다. 10분 후 다시 시도해 주세요."},429,{"retry-after":"600"});const cs=cookies(request);let device=cs[DEVICE_COOKIE];const setDevice=!device||!/^[A-Za-z0-9_-]{40,100}$/.test(device);if(setDevice)device=randomBytes(32).toString("base64url");if(!await rateAllowed(request,env,"signup-device",10,3600,hash("device:"+device,env)))return json({error:"이 브라우저에서 가입 요청이 많습니다. 잠시 후 다시 시도해 주세요."},429,{"retry-after":"3600"});const ipHash=hash("signup-ip:"+getIp(request),env),now=nowIso();const guard=await env.DB.prepare("SELECT * FROM citizen_signup_guard WHERE ip_hash=?").bind(ipHash).first();if(guard?.blocked_until&&Date.parse(guard.blocked_until)>Date.now())return json({error:"가입 정책 위반으로 이 네트워크의 가입이 일시 제한되었습니다."},429,{"retry-after":"86400"});if(guard?.last_registered_at&&Date.now()-Date.parse(guard.last_registered_at)<86400000)return json({error:"이 네트워크에서는 하루에 한 번만 가입할 수 있습니다."},429,{"retry-after":"3600"});await env.DB.prepare("INSERT INTO citizen_signup_guard(ip_hash,attempt_window_started_at,attempts,violation_window_started_at,violations,updated_at) VALUES(?,?,1,?,0,?) ON CONFLICT(ip_hash) DO UPDATE SET attempts=CASE WHEN attempt_window_started_at<? THEN 1 ELSE attempts+1 END,attempt_window_started_at=CASE WHEN attempt_window_started_at<? THEN excluded.attempt_window_started_at ELSE attempt_window_started_at END,updated_at=excluded.updated_at").bind(ipHash,now,now,now,new Date(Date.now()-86400000).toISOString(),new Date(Date.now()-86400000).toISOString()).run();try{const row={id:crypto.randomUUID(),username,username_key:username.toLocaleLowerCase("ko-KR"),nickname,nickname_key:nickname.toLocaleLowerCase("ko-KR"),password_hash:encryptPasswordHash(passwordHash,env),status:"active",citizenship_type:"none",token_version:1,created_at:now,updated_at:now};await env.DB.prepare("INSERT INTO citizen_accounts(id,username,username_key,nickname,nickname_key,password_hash,status,citizenship_type,token_version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(row.id,row.username,row.username_key,row.nickname,row.nickname_key,row.password_hash,row.status,row.citizenship_type,row.token_version,row.created_at,row.updated_at).run();await env.DB.prepare("UPDATE citizen_signup_guard SET last_registered_at=?,updated_at=? WHERE ip_hash=?").bind(now,now,ipHash).run();return json({success:true,account:publicAccount(row)},201,setDevice?{"set-cookie":cookie(DEVICE_COOKIE,device,31536000)}:{});}catch(e){if(String(e.message).includes("UNIQUE"))return json({error:"이미 사용 중인 시민 아이디 또는 닉네임입니다."},409);throw e;}}

if(action==="login-challenge"&&request.method==="POST"){
 const username=clean(body.username,24);
 if(!username||username.length>24)return json({error:"시민 아이디를 입력해 주세요."},400);
 if(!await rateAllowed(request,env,"login-ip",20,900))return json({error:"로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요."},429,{"retry-after":"900"});
 if(!await rateAllowed(request,env,"login-account",10,900,username))return json({error:"이 아이디의 로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요."},429,{"retry-after":"900"});
 const usernameKey=username.toLocaleLowerCase("ko-KR");
 const account=await env.DB.prepare("SELECT id,status,password_hash FROM citizen_accounts WHERE username_key=?").bind(usernameKey).first();
 let passwordVerifier="";
 if(account?.status==="active"){
  const current=String(account.password_hash||"");
  if(current.startsWith("scrypt$")){
   const encrypted=encryptPasswordHash(current,env);
   await env.DB.prepare("UPDATE citizen_accounts SET password_hash=? WHERE id=? AND password_hash=?").bind(encrypted,account.id,current).run();
   passwordVerifier=current;
  }else passwordVerifier=decryptPasswordHash(current,env);
 }
 const parts=passwordVerifier.split("$");
 const valid=account?.status==="active"&&parts.length===6&&parts[0]==="scrypt"&&/^[0-9a-f]{32}$/i.test(parts[4])&&/^[0-9a-f]{128}$/i.test(parts[5])&&Number(parts[1])===16384&&Number(parts[2])===8&&Number(parts[3])===1;
 const salt=valid?parts[4]:randomBytes(16).toString("hex");
 const payload={jti:randomBytes(16).toString("hex"),sub:valid?account.id:null,usernameKey,salt,N:16384,r:8,p:1,dkLen:64,exp:Math.floor(Date.now()/1000)+120};
 const encoded=Buffer.from(JSON.stringify(payload)).toString("base64url");
 const challenge=encoded+"."+sign("citizen-login-v1:"+encoded,env);
 return json({challenge,salt,N:payload.N,r:payload.r,p:payload.p,dkLen:payload.dkLen});
}
if(action==="login"&&request.method==="POST"){
 const username=clean(body.username,24),usernameKey=username.toLocaleLowerCase("ko-KR"),challenge=String(body.challenge||""),proof=String(body.proof||"");
 if(!username||!challenge||!/^[0-9a-f]{64}$/i.test(proof))return json({error:"시민 아이디 또는 시민 비밀번호가 올바르지 않습니다."},401);
 const challengeParts=challenge.split(".");
 if(challengeParts.length!==2)return json({error:"시민 아이디 또는 시민 비밀번호가 올바르지 않습니다."},401);
 const expectedSignature=Buffer.from(sign("citizen-login-v1:"+challengeParts[0],env));
 const suppliedSignature=Buffer.from(challengeParts[1]);
 if(expectedSignature.length!==suppliedSignature.length||!timingSafeEqual(expectedSignature,suppliedSignature))return json({error:"시민 아이디 또는 시민 비밀번호가 올바르지 않습니다."},401);
 let payload;
 try{payload=JSON.parse(Buffer.from(challengeParts[0],"base64url").toString("utf8"));}catch{return json({error:"시민 아이디 또는 시민 비밀번호가 올바르지 않습니다."},401);}
 if(payload?.usernameKey!==usernameKey||Number(payload.exp)<=Math.floor(Date.now()/1000)||!payload.jti)return json({error:"시민 아이디 또는 시민 비밀번호가 올바르지 않습니다."},401);
 const consumed=await env.DB.prepare("INSERT OR IGNORE INTO citizen_auth_rate_limits(rate_key,action,window_started_at,request_count,updated_at) VALUES(?,?,?,1,?) RETURNING rate_key").bind(hash("login-challenge:"+payload.jti,env),"login-challenge-used",Math.floor(Date.now()/1000),nowIso()).first();
 if(!consumed||!payload.sub)return json({error:"시민 아이디 또는 시민 비밀번호가 올바르지 않습니다."},401);
 const account=await env.DB.prepare("SELECT id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at,password_hash FROM citizen_accounts WHERE id=? AND username_key=?").bind(payload.sub,usernameKey).first();
 if(!account||account.status!=="active")return json({error:"시민 아이디 또는 시민 비밀번호가 올바르지 않습니다."},401);
 const stored=decryptPasswordHash(account.password_hash,env).split("$");
 if(stored.length!==6||stored[0]!=="scrypt"||stored[4]!==payload.salt||Number(stored[1])!==Number(payload.N)||Number(stored[2])!==Number(payload.r)||Number(stored[3])!==Number(payload.p))return json({error:"시민 아이디 또는 시민 비밀번호가 올바르지 않습니다."},401);
 const message="town2070-citizen-login-v1|"+challenge+"|"+usernameKey;
 const expectedProof=createHmac("sha256",Buffer.from(stored[5],"hex")).update(message).digest();
 const suppliedProof=Buffer.from(proof,"hex");
 if(expectedProof.length!==suppliedProof.length||!timingSafeEqual(expectedProof,suppliedProof))return json({error:"시민 아이디 또는 시민 비밀번호가 올바르지 않습니다."},401);
 await env.DB.prepare("UPDATE citizen_accounts SET last_login_at=? WHERE id=?").bind(nowIso(),account.id).run();
 return json({success:true,account:publicAccount(account)},200,{"set-cookie":setSession(account,env)});
}
if(action==="logout"&&request.method==="POST")return json({success:true},200,{"set-cookie":cookie(COOKIE,"",0)});
if(action==="me"&&request.method==="GET"){const account=await readAccount(request,env);return account?await me(request,env,account):json({authenticated:false});}
if(action==="pending-login-notices"&&request.method==="GET"){const a=await readAccount(request,env);if(!a)return json({error:"시민 로그인이 필요합니다."},401);const rows=await env.DB.prepare("SELECT id,title,body,created_at FROM citizen_login_notices WHERE recipient_account_id=? AND acknowledged_at IS NULL ORDER BY created_at LIMIT 50").bind(a.id).all();return json({notices:rows.results||[]});}
if(action==="acknowledge-login-notice"&&request.method==="POST"){const a=await readAccount(request,env);if(!a)return json({error:"시민 로그인이 필요합니다."},401);await env.DB.prepare("UPDATE citizen_login_notices SET acknowledged_at=? WHERE id=? AND recipient_account_id=? AND acknowledged_at IS NULL").bind(nowIso(),clean(body.id,64),a.id).run();return json({acknowledged:true});}
if(action==="profile"&&request.method==="POST"){const a=await readAccount(request,env);if(!a)return json({error:"시민 로그인이 필요합니다."},401);const nickname=clean(body.nickname,16),avatar=String(body.avatarDataUrl||"");if(!validNickname(nickname)||identityViolation(nickname))return json({error:"닉네임은 2~16자로 입력해 주세요."},400);if(avatar&&(!/^data:image\/(jpeg|png|webp);base64,/.test(avatar)||avatar.length>450000))return json({error:"프로필 이미지는 JPG·PNG·WebP 형식, 압축 후 330KB 이하로 등록해 주세요."},400);try{const updated=await env.DB.prepare("UPDATE citizen_accounts SET nickname=?,nickname_key=?,avatar_data_url=?,updated_at=? WHERE id=? RETURNING id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at").bind(nickname,nickname.toLocaleLowerCase("ko-KR"),avatar||null,nowIso(),a.id).first();return json({success:true,account:publicAccount(updated)});}catch(e){if(String(e.message).includes("UNIQUE"))return json({error:"이미 사용 중인 닉네임입니다."},409);throw e;}}
if(action==="password-change"&&request.method==="POST"){const a=await readAccount(request,env);if(!a)return json({error:"시민 로그인이 필요합니다."},401);if(!await rateAllowed(request,env,"password-change-ip",10,900)||!await rateAllowed(request,env,"password-change-account",5,900,a.username))return json({error:"비밀번호 변경 요청이 많습니다. 15분 후 다시 시도해 주세요."},429);const nextHash=passwordHashFromVerifier(body.newPasswordSalt,body.newPasswordVerifier),challenge=String(body.challenge||""),proof=String(body.proof||"");if(!nextHash)return json({error:"새 비밀번호 보안 정보를 확인할 수 없습니다."},400);const row=await env.DB.prepare("SELECT password_hash,username_key FROM citizen_accounts WHERE id=? AND status='active'").bind(a.id).first();if(!row||!await consumePasswordProof(env,{...a,...row},challenge,proof))return json({error:"현재 비밀번호 확인이 만료되었거나 올바르지 않습니다. 다시 시도해 주세요."},401);const result=await env.DB.prepare("UPDATE citizen_accounts SET password_hash=?,token_version=token_version+1,updated_at=? WHERE id=? AND token_version=?").bind(encryptPasswordHash(nextHash,env),nowIso(),a.id,a.token_version).run();if(!result.meta?.changes)return json({error:"계정 상태가 변경되었습니다. 다시 로그인해 주세요."},409);return json({success:true,reLoginRequired:true},200,{"set-cookie":cookie(COOKIE,"",0)});}
if(action==="delete-account"&&request.method==="POST"){const a=await readAccount(request,env);if(!a)return json({error:"시민 로그인이 필요합니다."},401);if(!await rateAllowed(request,env,"account-delete-ip",5,3600)||!await rateAllowed(request,env,"account-delete-id",3,3600,a.username))return json({error:"탈퇴 확인 요청이 많습니다. 잠시 후 다시 시도해 주세요."},429);const row=await env.DB.prepare("SELECT password_hash,username_key FROM citizen_accounts WHERE id=? AND status='active'").bind(a.id).first();if(!row||!await consumePasswordProof(env,{...a,...row},String(body.challenge||""),String(body.proof||"")))return json({error:"시민 비밀번호 확인이 만료되었거나 올바르지 않습니다."},401);const deleted=await env.DB.prepare("DELETE FROM citizen_accounts WHERE id=? AND token_version=?").bind(a.id,a.token_version).run();if(!deleted.meta?.changes)return json({error:"계정 상태가 변경되어 탈퇴를 완료하지 못했습니다."},409);return json({success:true},200,{"set-cookie":cookie(COOKIE,"",0)});}
return json({error:"요청한 시민 계정 기능을 찾을 수 없습니다."},404);
}catch(error){console.error("D1 citizen API error:",error?.message||error);return json({error:"시민 계정 처리 중 서버 오류가 발생했습니다."},500);}}
