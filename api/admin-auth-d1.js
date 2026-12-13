const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}});
const enc=new TextEncoder(),decoder=new TextDecoder(),COOKIE="town2070_admin",DAY=86400;
let signingKeySecret="",signingKeyPromise=null;
function getSigningKey(secret){if(secret!==signingKeySecret){signingKeySecret=secret;signingKeyPromise=crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);}return signingKeyPromise;}
function b64url(bytes){let raw="";for(const b of new Uint8Array(bytes))raw+=String.fromCharCode(b);return btoa(raw).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
function fromB64url(value){const raw=atob(value.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-value.length%4)%4));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
async function signature(payload,secret){const key=await getSigningKey(secret);return b64url(await crypto.subtle.sign("HMAC",key,enc.encode(payload)));}
function equal(a,b){a=String(a||"");b=String(b||"");if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
function ip(request){return (request.headers.get("CF-Connecting-IP")||"unknown").slice(0,128);}
async function rateAllowed(request,env,action,limit,seconds,subject=""){
 const secret=env.ADMIN_SESSION_SECRET;if(!env.DB||typeof secret!=="string"||secret.length<32)return false;
 const identity=subject?"subject:"+String(subject).trim().toLowerCase():"ip:"+ip(request),key=await signature(identity,secret),now=Math.floor(Date.now()/1000);
 const row=await env.DB.prepare("INSERT INTO citizen_auth_rate_limits(rate_key,action,window_started_at,request_count,updated_at) VALUES(?,?,?,1,?) ON CONFLICT(rate_key,action) DO UPDATE SET request_count=CASE WHEN citizen_auth_rate_limits.window_started_at<=? THEN 1 ELSE citizen_auth_rate_limits.request_count+1 END,window_started_at=CASE WHEN citizen_auth_rate_limits.window_started_at<=? THEN excluded.window_started_at ELSE citizen_auth_rate_limits.window_started_at END,updated_at=excluded.updated_at RETURNING request_count").bind(key,"admin-"+action,now,new Date().toISOString(),now-seconds,now-seconds).first();
 return Number(row?.request_count||0)<=limit;
}
export async function valid(request,env){
 const secret=env.ADMIN_SESSION_SECRET;if(typeof secret!=="string"||secret.length<32)return false;
 const cookie=request.headers.get("Cookie")||"",token=cookie.split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="))?.slice(COOKIE.length+1);
 if(!token)return false;let decoded;try{decoded=decodeURIComponent(token);}catch{return false;}
 const parts=decoded.split(".");if(parts.length!==2)return false;
 try{if(!equal(await signature(parts[0],secret),parts[1]))return false;const payload=JSON.parse(decoder.decode(fromB64url(parts[0])));return Number(payload.exp)>Math.floor(Date.now()/1000);}catch{return false;}
}
export default async function handleAdminAuth(request,env){
 const url=new URL(request.url),action=url.searchParams.get("action")||"";
 const origin=request.headers.get("Origin");if(origin&&origin!==url.origin)return json({error:"요청 출처가 올바르지 않습니다."},403);
 if(action==="me"&&request.method==="GET")return json({authenticated:await valid(request,env)});
 if(action==="logout"&&request.method==="POST")return json({success:true},200,{"Set-Cookie":COOKIE+"=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0"});
 if(action==="login"&&request.method==="POST"){
  if(typeof env.ADMIN_SESSION_SECRET!=="string"||env.ADMIN_SESSION_SECRET.length<32)return json({error:"관리자 세션 비밀키가 설정되지 않았습니다."},500);
  if(!env.ADMIN_USERNAME||!env.ADMIN_PASSWORD)return json({error:"관리자 로그인 환경변수가 설정되지 않았습니다."},500);
  if(request.headers.get("Sec-Fetch-Site")==="cross-site")return json({error:"요청 출처가 올바르지 않습니다."},403);
  if(!await rateAllowed(request,env,"login-ip",10,900)||!await rateAllowed(request,env,"login-account",5,900,env.ADMIN_USERNAME))return json({error:"관리자 로그인 시도가 많습니다. 15분 후 다시 시도해 주세요."},429,{"retry-after":"900"});
  let body;try{body=await request.json();}catch{return json({error:"로그인 요청 형식이 올바르지 않습니다."},400);}
  if(!equal(body.username,env.ADMIN_USERNAME)||!equal(body.password,env.ADMIN_PASSWORD))return json({error:"아이디 또는 비밀번호가 올바르지 않습니다."},401);
  const ttl=body.rememberMe===true?30*DAY:DAY,payload=b64url(enc.encode(JSON.stringify({exp:Math.floor(Date.now()/1000)+ttl}))),token=payload+"."+await signature(payload,env.ADMIN_SESSION_SECRET);
  return json({success:true,rememberMe:body.rememberMe===true},200,{"Set-Cookie":COOKIE+"="+encodeURIComponent(token)+"; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age="+ttl});
 }
 return json({error:"지원하지 않는 인증 요청입니다."},404);
}
