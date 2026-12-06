import crypto from 'node:crypto';

const COOKIE = 'town2070_admin';
function safeEqual(a,b){const aa=Buffer.from(String(a||''));const bb=Buffer.from(String(b||''));return aa.length===bb.length&&crypto.timingSafeEqual(aa,bb);}
function cookies(req){return Object.fromEntries(String(req.headers.cookie||'').split(';').map(v=>{const i=v.indexOf('=');return i<0?['','']:[v.slice(0,i).trim(),decodeURIComponent(v.slice(i+1).trim())];}).filter(([k])=>k));}
function authorized(req){
 const token=cookies(req)[COOKIE];if(typeof token!=='string')return false;
 const [payload,signature,...extra]=token.split('.');if(!payload||!signature||extra.length)return false;
 const secret=process.env.ADMIN_SESSION_SECRET;if(!secret||secret.length<32)return false;
 const expected=crypto.createHmac('sha256',secret).update(payload).digest('base64url');
 if(!safeEqual(expected,signature))return false;
 try{return Number(JSON.parse(Buffer.from(payload,'base64url').toString('utf8')).exp)>Math.floor(Date.now()/1000);}catch{return false;}
}
async function getJson(url,token){
 const response=await fetch(url,{headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
 const text=await response.text();let data={};try{data=text?JSON.parse(text):{};}catch{}
 if(!response.ok)throw new Error(data.message||data.error||('HTTP '+response.status));
 return data;
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET')return res.status(405).json({error:'GET 요청만 지원합니다.'});
 if(!authorized(req))return res.status(401).json({error:'관리자 로그인이 필요합니다.'});
 const now=new Date().toISOString();
 const result={
  generatedAt:now,
  supabase:{
   status:'dashboard_only',
   plan:'Free',
   quotas:{databaseMb:500,storageGb:1,uncachedEgressGb:5,cachedEgressGb:5,monthlyActiveUsers:50000},
   dashboardUrl:'https://supabase.com/dashboard',
   message:'무료 플랜 기준 한도입니다. DB·Storage·전송량의 현재 사용량은 아래 대시보드에서 확인해야 합니다.'
  },
  vercel:{
   status:'dashboard_only',
   plan:'Hobby',
   quotas:{functionInvocations:1000000,functionDurationGbHours:100,activeCpuHours:4,provisionedMemoryGbHours:360},
   dashboardUrl:'https://vercel.com/dashboard',
   message:'무료 플랜에 포함된 제공량입니다. 현재 사용량과 잔여량은 Vercel 대시보드에서 확인해야 하며, 이 값은 실측치가 아닙니다.'
  },
  gemini:{
   status:'dashboard_only',
   plan:'Free tier',
   dashboardUrl:'https://aistudio.google.com/usage',
   message:'모델별 RPM·TPM·일일 요청 한도가 다르고 변경될 수 있어 고정 한도를 표시하지 않습니다. AI Studio에서 현재 모델별 한도를 확인하세요.'
  }
 };
 const supabaseToken=process.env.SUPABASE_ACCESS_TOKEN;
 const projectRef=process.env.SUPABASE_PROJECT_REF||(process.env.SUPABASE_URL||'').match(/^https?:\/\/([^.]+)/)?.[1];
 if(supabaseToken&&projectRef){
  const base='https://api.supabase.com/v1/projects/'+encodeURIComponent(projectRef);
  const tasks=await Promise.allSettled([
   getJson(base+'/analytics/endpoints/usage.api-counts?interval=1d',supabaseToken),
   getJson(base+'/analytics/endpoints/usage.api-requests-count',supabaseToken)
  ]);
  const counts=tasks[0].status==='fulfilled'?tasks[0].value:null;
  const total=tasks[1].status==='fulfilled'?tasks[1].value:null;
  const errors=tasks.filter(x=>x.status==='rejected').map(x=>String(x.reason?.message||'요청 실패').slice(0,160));
  result.supabase={...result.supabase,status:counts||total?'partial':'error',projectRef,apiCounts:counts?.result||null,totalApiRequests:total?.result||null,errors,message:errors.length?'일부 API 통계를 가져오지 못했습니다. DB·Storage·전송량의 실제 사용량은 대시보드에서 확인하세요.':'일부 API 요청 통계를 조회했습니다. DB·Storage·전송량의 실제 사용량은 대시보드에서 확인하세요.'};
 }else if(!projectRef){
  result.supabase.message='SUPABASE_URL 또는 SUPABASE_PROJECT_REF가 설정되지 않았습니다. 무료 한도는 표시하며 실제 사용량은 Supabase 대시보드에서 확인하세요.';
 }
 return res.status(200).json(result);
}
