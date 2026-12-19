import { valid as adminValid } from "./admin-auth-d1.js";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const SEOUL_DATE_FORMATTER=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"});
let analyticsCache=null,analyticsCacheAt=0,analyticsInFlight=null;
const ANALYTICS_CACHE_TTL_MS=15000;
async function cloudflareAnalytics(env){
 if(!env.CLOUDFLARE_ANALYTICS_TOKEN)return {status:"not_configured",message:"Cloudflare Analytics Secret이 설정되지 않았습니다."};
 const now=Date.now();
 if(analyticsCache&&now-analyticsCacheAt<ANALYTICS_CACHE_TTL_MS)return analyticsCache;
 if(analyticsInFlight)return analyticsInFlight;
 const pending=cloudflareAnalyticsUncached(env);
 analyticsInFlight=pending;
 try{
  const value=await pending;
  if(value.status==="measured"){analyticsCache=value;analyticsCacheAt=Date.now();}
  return value;
 }finally{if(analyticsInFlight===pending)analyticsInFlight=null;}
}
async function cloudflareAnalyticsUncached(env){
 const token=env.CLOUDFLARE_ANALYTICS_TOKEN;
 if(!token)return {status:"not_configured",message:"Cloudflare Analytics Secret이 설정되지 않았습니다."};
 const now=new Date();
 const dayStart=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())).toISOString();
 const nextDay=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1)).toISOString();
 const monthStart=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1)).toISOString();
 const today=dayStart.slice(0,10),month=monthStart.slice(0,10);
 const query=`query {
  viewer { accounts(filter:{accountTag:"020d0cda3b248cd5b9e8324cd83b5c9c"}) {
   workersToday:workersInvocationsAdaptive(limit:1,filter:{scriptName:"town2070",datetime_geq:"${dayStart}",datetime_lt:"${nextDay}"}) {
    sum { requests errors subrequests cpuTimeUs }
    quantiles { cpuTimeP50 cpuTimeP95 cpuTimeP99 }
   }
   workersMonth:workersInvocationsAdaptive(limit:1,filter:{scriptName:"town2070",datetime_geq:"${monthStart}",datetime_lt:"${nextDay}"}) {
    sum { requests errors subrequests cpuTimeUs }
   }
   workersAccountToday:workersInvocationsAdaptive(limit:1,filter:{datetime_geq:"${dayStart}",datetime_lt:"${nextDay}"}) {
    sum { requests errors cpuTimeUs }
   }
   workersAccountMonth:workersInvocationsAdaptive(limit:1,filter:{datetime_geq:"${monthStart}",datetime_lt:"${nextDay}"}) {
    sum { requests errors cpuTimeUs }
   }
   d1Today:d1AnalyticsAdaptiveGroups(limit:1,filter:{databaseId:"14a44b1d-3103-4f84-a21c-7ac292b5ebcd",datetime_geq:"${dayStart}",datetime_lt:"${nextDay}"}) {
    sum { rowsRead rowsWritten readQueries writeQueries }
   }
   d1Month:d1AnalyticsAdaptiveGroups(limit:1,filter:{databaseId:"14a44b1d-3103-4f84-a21c-7ac292b5ebcd",datetime_geq:"${monthStart}",datetime_lt:"${nextDay}"}) {
    sum { rowsRead rowsWritten readQueries writeQueries }
   }
   d1AccountToday:d1AnalyticsAdaptiveGroups(limit:1,filter:{datetime_geq:"${dayStart}",datetime_lt:"${nextDay}"}) {
    sum { rowsRead rowsWritten readQueries writeQueries }
   }
   d1AccountMonth:d1AnalyticsAdaptiveGroups(limit:1,filter:{datetime_geq:"${monthStart}",datetime_lt:"${nextDay}"}) {
    sum { rowsRead rowsWritten readQueries writeQueries }
   }
  }}
 }`;
 try{
  const response=await fetch("https://api.cloudflare.com/client/v4/graphql",{method:"POST",headers:{"authorization":"Bearer "+token,"content-type":"application/json","accept":"application/json"},body:JSON.stringify({query}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)return {status:"error",message:"Cloudflare Analytics API 인증 또는 조회에 실패했습니다. 토큰 권한과 API 응답을 확인하세요."};
  const payload=await response.json();
  if(payload.errors?.length)return {status:"error",message:"Cloudflare Analytics GraphQL 조회에 실패했습니다."};
  const account=payload.data?.viewer?.accounts?.[0];
  if(!account)return {status:"error",message:"Cloudflare 계정 분석 데이터를 찾지 못했습니다."};
  let usageModel="unknown";
  try{
   const modelResponse=await fetch("https://api.cloudflare.com/client/v4/accounts/020d0cda3b248cd5b9e8324cd83b5c9c/workers/scripts/town2070/usage-model",{headers:{"authorization":"Bearer "+token,"accept":"application/json","content-type":"application/json"},signal:AbortSignal.timeout(5000)});
   if(modelResponse.ok){const modelPayload=await modelResponse.json();usageModel=modelPayload.result?.usage_model||"unknown";}
  }catch{}
  let d1AccountStorageBytes=null,d1DatabaseCount=null;
  try{
   const storageResponse=await fetch("https://api.cloudflare.com/client/v4/accounts/020d0cda3b248cd5b9e8324cd83b5c9c/d1/database?per_page=1000&fields=uuid%2Cname%2Cfile_size",{headers:{"authorization":"Bearer "+token,"accept":"application/json"},signal:AbortSignal.timeout(5000)});
   if(storageResponse.ok){
    const storagePayload=await storageResponse.json();
    if(storagePayload.success&&Array.isArray(storagePayload.result)){
     d1DatabaseCount=storagePayload.result.length;
     d1AccountStorageBytes=storagePayload.result.reduce((sum,database)=>sum+Number(database.file_size||0),0);
    }
   }
  }catch{}
  const first=(rows)=>rows?.[0]||{};
  const workersToday=first(account.workersToday),workersMonth=first(account.workersMonth);
  const d1Today=first(account.d1Today),d1Month=first(account.d1Month);
  const workersAccountToday=first(account.workersAccountToday),workersAccountMonth=first(account.workersAccountMonth);
  const d1AccountToday=first(account.d1AccountToday),d1AccountMonth=first(account.d1AccountMonth);
  return {
   status:"measured",period:"UTC",today,month,usageModel,
   workers:{today:workersToday.sum||{},month:workersMonth.sum||{},accountToday:workersAccountToday.sum||{},accountMonth:workersAccountMonth.sum||{},cpuQuantiles:workersToday.quantiles||{}},
   d1:{today:d1Today.sum||{},month:d1Month.sum||{},accountToday:d1AccountToday.sum||{},accountMonth:d1AccountMonth.sum||{},accountStorageBytes:d1AccountStorageBytes,databaseCount:d1DatabaseCount},
   message:"Cloudflare GraphQL Analytics API 실측치입니다. 분석 데이터는 수 분 지연될 수 있습니다."
  };
 }catch(error){
  return {status:"error",message:error?.name==="TimeoutError"?"Cloudflare Analytics 조회 시간이 초과되었습니다.":"Cloudflare Analytics API에 연결하지 못했습니다."};
 }
}
export default async function serviceUsage(request,env){
 if(request.method!=="GET")return json({error:"GET 요청만 지원합니다."},405);
 if(!await adminValid(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 try{
  const names=["citizen_accounts","citizen_posts","citizen_likes","citizen_conversations","citizen_messages","citizen_attendance","citizen_memory","media_assets","town_events","town_event_reactions","city_announcements","archive_comments","archive_recommendations","inquiries"];
  const today=SEOUL_DATE_FORMATTER.format(new Date());
  const since=today.slice(0,7)+"-01";
  const cfAnalytics=await cloudflareAnalytics(env);
  // Read all 14 table counts in one D1 statement instead of 14 concurrent round trips.
  const countSql="SELECT "+names.map(name=>"(SELECT COUNT(*) FROM "+name+") AS "+name).join(", ");
  const [countResult,mediaResult,geminiResult]=await Promise.all([
   env.DB.prepare(countSql).first(),
   env.DB.prepare("SELECT COUNT(*) AS files, COALESCE(SUM(byte_length),0) AS bytes, COALESCE(MAX(byte_length),0) AS largest_file FROM media_assets").all(),
   env.DB.prepare("SELECT 'total' AS kind, '' AS name, SUM(requests) AS requests, SUM(successes) AS successes, SUM(failures) AS failures, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(total_tokens) AS total_tokens, SUM(unknown_token_calls) AS unknown_token_calls, SUM(total_latency_ms) AS total_latency_ms FROM gemini_usage_daily WHERE usage_date>=? UNION ALL SELECT 'today', '', SUM(requests), SUM(successes), SUM(failures), SUM(input_tokens), SUM(output_tokens), SUM(total_tokens), SUM(unknown_token_calls), SUM(total_latency_ms) FROM gemini_usage_daily WHERE usage_date=? UNION ALL SELECT 'capped', '', COUNT(*), 0, 0, 0, 0, 0, 0, 0 FROM gemini_usage_daily WHERE usage_date>=? AND requests>=5000 UNION ALL SELECT 'model', COALESCE(model,'unknown'), SUM(requests), SUM(successes), SUM(failures), SUM(input_tokens), SUM(output_tokens), SUM(total_tokens), SUM(unknown_token_calls), SUM(total_latency_ms) FROM gemini_usage_daily WHERE usage_date>=? GROUP BY model UNION ALL SELECT 'feature', COALESCE(feature,'unknown'), SUM(requests), SUM(successes), SUM(failures), SUM(input_tokens), SUM(output_tokens), SUM(total_tokens), SUM(unknown_token_calls), SUM(total_latency_ms) FROM gemini_usage_daily WHERE usage_date>=? GROUP BY feature").bind(since,today,since,since,since).all()
  ]);
  const counts=Object.fromEntries(names.map(name=>[name,Number(countResult?.[name]||0)]));
  const totalRows=Object.values(counts).reduce((sum,value)=>sum+value,0);
  const media=mediaResult.results?.[0]||{};
  const geminiRows=geminiResult.results||[];
  const geminiFields=["requests","successes","failures","input_tokens","output_tokens","total_tokens","unknown_token_calls","total_latency_ms"];
  const geminiTotal={},geminiToday={},modelGroups=[],featureGroups=[];let cappedBuckets=0;
  for(const row of geminiRows){
   if(row.kind==="capped"){cappedBuckets=Number(row.requests||0);continue;}
   const target=row.kind==="total"?geminiTotal:row.kind==="today"?geminiToday:null;
   if(target){for(const key of geminiFields)target[key]=Number(row[key]||0);continue;}
   if(row.kind==="model"||row.kind==="feature"){
    const group={name:String(row.name||"unknown")};
    for(const key of geminiFields)group[key]=Number(row[key]||0);
    (row.kind==="model"?modelGroups:featureGroups).push(group);
   }
  }
  const sortGroups=groups=>groups.sort((a,b)=>b.requests-a.requests);
  const databaseBytes=Number(mediaResult.meta?.size_after||0)||null;
  return json({
   generatedAt:new Date().toISOString(),
   cloudflare:{status:cfAnalytics.status==="measured"?"measured":cfAnalytics.status,usageModel:cfAnalytics.usageModel||"unknown",plan:"Workers Free 플랜",requestLimitPerDay:100000,requestLimitPerMonth:null,cpuLimitPerMonthMs:null,cpuLimitPerInvocationMs:10,accountCpuTimeMonthMs:Number(cfAnalytics.workers?.accountMonth?.cpuTimeUs||0)/1000,requestsToday:cfAnalytics.workers?.today?.requests??null,requestsMonth:cfAnalytics.workers?.month?.requests??null,accountRequestsToday:cfAnalytics.workers?.accountToday?.requests??null,accountRequestsMonth:cfAnalytics.workers?.accountMonth?.requests??null,errorsToday:cfAnalytics.workers?.today?.errors??null,subrequestsToday:cfAnalytics.workers?.today?.subrequests??null,cpuTimeTodayUs:cfAnalytics.workers?.today?.cpuTimeUs??null,cpuP50Us:cfAnalytics.workers?.cpuQuantiles?.cpuTimeP50??null,cpuP95Us:cfAnalytics.workers?.cpuQuantiles?.cpuTimeP95??null,cpuP99Us:cfAnalytics.workers?.cpuQuantiles?.cpuTimeP99??null,period:cfAnalytics.period||null,today:cfAnalytics.today||null,month:cfAnalytics.month||null,message:cfAnalytics.message||"Cloudflare Analytics 조회 대기 중",dashboardUrl:"https://dash.cloudflare.com/"},
   d1:{status:"measured",analyticsStatus:cfAnalytics.status,plan:"D1 Free 플랜",counts,totalRows,databaseId:"14a44b1d-3103-4f84-a21c-7ac292b5ebcd",databaseBytes,databaseLimitBytes:500*1024*1024,accountStorageLimitBytes:5*1024*1024*1024,accountStorageUsedBytes:cfAnalytics.d1?.accountStorageBytes??null,databaseCount:cfAnalytics.d1?.databaseCount??null,maxDatabases:10,timeTravelDays:7,maxQueriesPerInvocation:50,mediaFiles:Number(media.files||0),mediaBytes:Number(media.bytes||0),largestMediaBytes:Number(media.largest_file||0),maxImageBytes:1500000,dailyReadLimit:5000000,dailyWriteLimit:100000,monthlyReadLimit:null,monthlyWriteLimit:null,dailyRowsRead:cfAnalytics.d1?.today?.rowsRead??null,dailyRowsWritten:cfAnalytics.d1?.today?.rowsWritten??null,monthlyRowsRead:cfAnalytics.d1?.month?.rowsRead??null,monthlyRowsWritten:cfAnalytics.d1?.month?.rowsWritten??null,accountDailyRowsRead:cfAnalytics.d1?.accountToday?.rowsRead??null,accountDailyRowsWritten:cfAnalytics.d1?.accountToday?.rowsWritten??null,accountMonthlyRowsRead:cfAnalytics.d1?.accountMonth?.rowsRead??null,accountMonthlyRowsWritten:cfAnalytics.d1?.accountMonth?.rowsWritten??null,dailyReadQueries:cfAnalytics.d1?.today?.readQueries??null,dailyWriteQueries:cfAnalytics.d1?.today?.writeQueries??null,period:cfAnalytics.period||null,today:cfAnalytics.today||null,month:cfAnalytics.month||null,message:cfAnalytics.message||"Cloudflare Analytics 조회 대기 중",dashboardUrl:"https://dash.cloudflare.com/"},
   gemini:{status:"measured",plan:"TOWN 2070 내부 추적 · 이번 달 누적",period:"calendar_month_to_date",fromDate:since,today,requests:geminiTotal.requests||0,successes:geminiTotal.successes||0,failures:geminiTotal.failures||0,inputTokens:geminiTotal.input_tokens||0,outputTokens:geminiTotal.output_tokens||0,totalTokens:geminiTotal.total_tokens||0,unknownTokenCalls:geminiTotal.unknown_token_calls||0,totalLatencyMs:geminiTotal.total_latency_ms||0,dailyBucketLimit:5000,cappedBuckets,todayRequests:geminiToday.requests||0,todayInputTokens:geminiToday.input_tokens||0,todayOutputTokens:geminiToday.output_tokens||0,todayTotalTokens:geminiToday.total_tokens||0,byModel:sortGroups(modelGroups),byFeature:sortGroups(featureGroups),dashboardUrl:"https://aistudio.google.com/usage",message:"TOWN 2070에서 실제로 발생한 Gemini 호출만 집계합니다. Google 프로젝트 전체 사용량과 공식 쿼터 잔여량은 AI Studio에서 확인하세요."}
  });
 }catch(error){console.error("D1 service usage error:",error?.message||error);return json({error:"서비스 사용량을 조회하지 못했습니다."},500);}
}