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
function monthStart(){const d=new Date();return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)).toISOString();}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET')return res.status(405).json({error:'GET 요청만 지원합니다.'});
 if(!authorized(req))return res.status(401).json({error:'관리자 로그인이 필요합니다.'});
 const now=new Date(),from=monthStart(),to=now.toISOString();
 const result={generatedAt:to,supabase:{status:'not_configured',message:'Supabase 관리 API 토큰이 설정되지 않았습니다.'},vercel:{status:'not_configured',message:'Vercel API 토큰이 설정되지 않았습니다.'},gemini:{status:'dashboard_only',message:'Gemini 사용량과 모델별 한도는 Google AI Studio 대시보드에서 확인할 수 있습니다.'}};
 const supabaseToken=process.env.SUPABASE_ACCESS_TOKEN;
 const projectRef=process.env.SUPABASE_PROJECT_REF||(process.env.SUPABASE_URL||'').match(/^https?:\/\/([^.]+)/)?.[1];
 if(supabaseToken&&projectRef){
  const base='https://api.supabase.com/v1/projects/'+encodeURIComponent(projectRef);
  const tasks=await Promise.allSettled([
   getJson(base+'/config/disk/util',supabaseToken),
   getJson(base+'/analytics/endpoints/usage.api-counts?interval=1d',supabaseToken),
   getJson(base+'/analytics/endpoints/usage.api-requests-count',supabaseToken)
  ]);
  const disk=tasks[0].status==='fulfilled'?tasks[0].value:null;
  const counts=tasks[1].status==='fulfilled'?tasks[1].value:null;
  const total=tasks[2].status==='fulfilled'?tasks[2].value:null;
  const errors=tasks.filter(x=>x.status==='rejected').map(x=>String(x.reason?.message||'요청 실패').slice(0,160));
  result.supabase={status:disk||counts||total?'connected':'error',projectRef,databaseDisk:disk?.metrics||null,apiCounts:counts?.result||null,totalApiRequests:total?.result||null,errors,message:errors.length?'일부 지표를 가져오지 못했습니다.':'Supabase 프로젝트 사용량을 조회했습니다.'};
 }else if(!projectRef){result.supabase.message='SUPABASE_URL 또는 SUPABASE_PROJECT_REF가 필요합니다.';}
 const vercelToken=process.env.VERCEL_API_TOKEN;
 if(vercelToken){
  try{
   const params=new URLSearchParams({from,to});if(process.env.VERCEL_TEAM_ID)params.set('teamId',process.env.VERCEL_TEAM_ID);
   const response=await fetch('https://api.vercel.com/v1/billing/charges?'+params.toString(),{headers:{Authorization:'Bearer '+vercelToken,Accept:'application/json'},signal:AbortSignal.timeout(15000)});
   const body=await response.text();
   if(!response.ok)throw new Error('Vercel Billing API HTTP '+response.status+(response.status===403?' (현재 팀 요금제 또는 권한에서 Billing API를 지원하지 않을 수 있습니다.)':''));
   const rows=body.split('\n').filter(Boolean).map(line=>{try{return JSON.parse(line);}catch{return null;}}).filter(Boolean);
   const totals={};for(const row of rows){const currency=row.BillingCurrency||row.Currency||'USD';const amount=Number(row.BilledCost??row.EffectiveCost??0);totals[currency]=(totals[currency]||0)+amount;}
   result.vercel={status:'connected',from,to,chargeCount:rows.length,totals,charges:rows.slice(-12).map(x=>({service:x.ServiceName||x.SkuId||'Vercel',cost:Number(x.BilledCost??x.EffectiveCost??0),currency:x.BillingCurrency||x.Currency||'USD',date:x.ChargePeriodStart||x.ChargePeriodEnd||null})),message:'이번 달 1일부터 현재까지의 청구 데이터를 조회했습니다. 이는 잔여 사용 한도가 아니라 청구 집계입니다.'};
  }catch(error){result.vercel={status:'error',message:String(error?.message||'Vercel 사용량 조회 실패').slice(0,220)};}
 }
 if(process.env.GEMINI_API_KEY)result.gemini={status:'dashboard_only',message:'Gemini API 키가 서버에 설정되어 있습니다. 모델별 RPM·TPM·RPD와 비용은 Google AI Studio에서 확인하세요.'};
 return res.status(200).json(result);
}
