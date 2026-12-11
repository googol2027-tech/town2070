import { valid as adminValid } from "./admin-auth-d1.js";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
async function count(env,table){const r=await env.DB.prepare("SELECT COUNT(*) AS n FROM "+table).first();return Number(r?.n||0);}
export default async function serviceUsage(request,env){
 if(request.method!=="GET")return json({error:"GET 요청만 지원합니다."},405);
 if(!await adminValid(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 try{
  const names=["citizen_accounts","citizen_posts","citizen_likes","citizen_conversations","citizen_messages","citizen_attendance","citizen_memory","media_assets","town_events","town_event_reactions","city_announcements","archive_comments","archive_recommendations","inquiries"];
  const values=await Promise.all(names.map(async name=>[name,await count(env,name)]));
  const counts=Object.fromEntries(values),totalRows=values.reduce((sum,x)=>sum+x[1],0);
  return json({
   generatedAt:new Date().toISOString(),
   cloudflare:{status:"dashboard_only",plan:"Workers + D1",dashboardUrl:"https://dash.cloudflare.com/",message:"Worker 요청량과 계정별 무료 한도는 Cloudflare 대시보드에서 확인합니다. 여기서는 TOWN 2070 D1 데이터 현황을 함께 제공합니다."},
   d1:{status:"measured",plan:"town2070 database",counts,totalRows,databaseId:"14a44b1d-3103-4f84-a21c-7ac292b5ebcd",dashboardUrl:"https://dash.cloudflare.com/"},
   gemini:{status:"dashboard_only",plan:"Gemini API",dashboardUrl:"https://aistudio.google.com/usage",message:"모델별 RPM·TPM·일일 요청 한도는 계정 및 모델에 따라 달라집니다. Google AI Studio에서 실시간 사용량을 확인하세요."}
  });
 }catch(error){console.error("D1 service usage error:",error?.message||error);return json({error:"서비스 사용량을 조회하지 못했습니다."},500);}
}