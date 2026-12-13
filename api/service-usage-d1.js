import { valid as adminValid } from "./admin-auth-d1.js";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
async function count(env,table){const r=await env.DB.prepare("SELECT COUNT(*) AS n FROM "+table).first();return Number(r?.n||0);}
export default async function serviceUsage(request,env){
 if(request.method!=="GET")return json({error:"GET 요청만 지원합니다."},405);
 if(!await adminValid(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 try{
  const names=["citizen_accounts","citizen_posts","citizen_likes","citizen_conversations","citizen_messages","citizen_attendance","citizen_memory","media_assets","town_events","town_event_reactions","city_announcements","archive_comments","archive_recommendations","inquiries"];
  const [values,mediaResult]=await Promise.all([
   Promise.all(names.map(async name=>[name,await count(env,name)])),
   env.DB.prepare("SELECT COUNT(*) AS files, COALESCE(SUM(byte_length),0) AS bytes, COALESCE(MAX(byte_length),0) AS largest_file FROM media_assets").all()
  ]);
  const counts=Object.fromEntries(values),totalRows=values.reduce((sum,x)=>sum+x[1],0);
  const media=mediaResult.results?.[0]||{};
  const databaseBytes=Number(mediaResult.meta?.size_after||0)||null;
  return json({
   generatedAt:new Date().toISOString(),
   cloudflare:{status:"partial",plan:"Workers Free",requestLimitPerDay:100000,message:"Worker 요청량은 관리자 페이지에서 별도 계정 API 인증 없이 직접 집계할 수 없어 Cloudflare 대시보드에서 확인합니다.",dashboardUrl:"https://dash.cloudflare.com/"},
   d1:{status:"measured",plan:"Workers Free · town2070",counts,totalRows,databaseId:"14a44b1d-3103-4f84-a21c-7ac292b5ebcd",databaseBytes,databaseLimitBytes:500*1024*1024,accountStorageLimitBytes:5*1024*1024*1024,mediaFiles:Number(media.files||0),mediaBytes:Number(media.bytes||0),largestMediaBytes:Number(media.largest_file||0),maxImageBytes:1500000,dailyReadLimit:5000000,dailyWriteLimit:100000,dailyUsageStatus:"dashboard_only",message:"DB 파일 크기와 이미지 저장량은 이번 조회에서 실측합니다. 일일 행 읽기·쓰기 사용량은 Cloudflare 계정 분석 데이터가 필요해 대시보드에서 확인합니다.",dashboardUrl:"https://dash.cloudflare.com/"},
   gemini:{status:"dashboard_only",plan:"Gemini API",dashboardUrl:"https://aistudio.google.com/usage",message:"모델별 RPM·TPM·일일 요청 한도는 계정 및 모델에 따라 달라집니다. Google AI Studio에서 확인하세요."}
  });
 }catch(error){console.error("D1 service usage error:",error?.message||error);return json({error:"서비스 사용량을 조회하지 못했습니다."},500);}
}