// Keep the Gemini SDK out of ordinary request startup; generation modules load it lazily.

const json = (data,status=200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store" }
});

const STATIC_ASSET_CACHE=new Map();
async function readJsonAsset(env,request,path) {
  const cached=STATIC_ASSET_CACHE.get(path);if(cached)return cached;
  const pending=(async()=>{const response=await env.ASSETS.fetch(new Request(new URL(path,request.url)));if(!response.ok)return null;try{return await response.json();}catch{return null;}})();
  STATIC_ASSET_CACHE.set(path,pending);
  try{const value=await pending;if(value)STATIC_ASSET_CACHE.set(path,Promise.resolve(value));else STATIC_ASSET_CACHE.delete(path);return value;}catch(error){STATIC_ASSET_CACHE.delete(path);throw error;}
}
async function publicConfig(request,env) {
  const row=await env.DB.prepare("SELECT config_json FROM app_settings WHERE id=1").first();
  let config={};try{config=JSON.parse(row?.config_json||"{}");}catch{}
  const publication=await readJsonAsset(env,request,"/publications/publication-first-issue-2070.json");
  const publications=Array.isArray(config.archive?.publications)&&config.archive.publications.length
    ?config.archive.publications:(publication?[{...publication,published:true}]:[]);
  return {config:{...config,archive:{...(config.archive||{}),publications}}};
}
async function archiveRecommendations(request,env) {
  const url=new URL(request.url),type=url.searchParams.get("type")||"";
  if(!["library","publication"].includes(type))return json({error:"잘못된 자료 유형입니다."},400);
  if(request.method==="GET"){
    const ids=(url.searchParams.get("ids")||"").split(",").filter(Boolean).slice(0,200);
    const visitorId=(url.searchParams.get("visitorId")||"").slice(0,80);
    if(!ids.length)return json({counts:{},mine:[]});
    const marks=ids.map(()=>"?").join(",");
    const rows=await env.DB.prepare("SELECT item_id,visitor_id FROM archive_recommendations WHERE item_type=? AND item_id IN ("+marks+")").bind(type,...ids).all();
    const counts={},mine=[];
    for(const row of rows.results||[]){counts[row.item_id]=(counts[row.item_id]||0)+1;if(visitorId&&row.visitor_id===visitorId)mine.push(row.item_id);}
    return json({counts,mine});
  }
  if(request.method==="POST"){
    const body=await request.json(),id=String(body.id||"").slice(0,80),visitorId=String(body.visitorId||"").slice(0,80);
    if(!id||!/^[0-9a-f-]{36}$/i.test(visitorId))return json({error:"추천 정보를 확인해 주세요."},400);
    let published=false;
    const settingsRow=await env.DB.prepare("SELECT config_json FROM app_settings WHERE id=1").first();
    let savedConfig={};try{savedConfig=JSON.parse(settingsRow?.config_json||"{}");}catch{}
    if(type==="library"){
      const catalog=await readJsonAsset(env,request,"/books/catalog.json");
      published=(catalog?.books||[]).some(book=>book.id===id&&book.published!==false)
        ||(savedConfig.archive?.library||[]).some(book=>book.id===id&&book.published!==false);
    }else{
      const publication=await readJsonAsset(env,request,"/publications/publication-first-issue-2070.json");
      published=publication?.id===id||(savedConfig.archive?.publications||[]).some(item=>item.id===id&&item.published!==false);
    }
    if(!published)return json({error:"공개된 자료를 찾을 수 없습니다."},404);
    if(body.active===true)await env.DB.prepare("INSERT INTO archive_recommendations(item_type,item_id,visitor_id) VALUES(?,?,?) ON CONFLICT(item_type,item_id,visitor_id) DO NOTHING").bind(type,id,visitorId).run();
    else await env.DB.prepare("DELETE FROM archive_recommendations WHERE item_type=? AND item_id=? AND visitor_id=?").bind(type,id,visitorId).run();
    const row=await env.DB.prepare("SELECT COUNT(*) AS count FROM archive_recommendations WHERE item_type=? AND item_id=?").bind(type,id).first();
    return json({count:Number(row?.count||0),active:body.active===true});
  }
  return json({error:"지원하지 않는 요청입니다."},405);
}

export default {
  async fetch(request,env,ctx) {
    const url=new URL(request.url);
    if(url.pathname==="/api/admin"){
      const action=url.searchParams.get("action")||"";
      if(["login","logout","me"].includes(action)){const {default:handler}=await import("./api/admin-auth-d1.js");return handler(request,env);}
      if(action==="upload"&&request.method==="POST"){const {default:handler}=await import("./api/media-d1.js");return handler(request,env,ctx);}
      if(!action&&["GET","PUT"].includes(request.method)){const {default:handler}=await import("./api/admin-settings-d1.js");return handler(request,env);}
      if(action==="public"&&request.method==="GET")return json(await publicConfig(request,env));
      if(["archive-comments-admin","archive-comment-status","archive-comment-admin-delete","archive-comment-resolve"].includes(action)){const {default:handler}=await import("./api/admin-archive-d1.js");return handler(request,env);}
      if(["archive-comments","archive-comment","archive-comment-update","archive-comment-delete"].includes(action)){const {default:handler}=await import("./api/archive-comments-d1.js");return handler(request,env);}
      if(["archive-recommendations","archive-recommendation"].includes(action))return archiveRecommendations(request,env);
      if(["inquiries","inquiry-ai-logs","inquiry-filter-logs","inquiry-filter-log-delete","inquiry-ai-check","inquiry-update","inquiry-reply","inquiry-delete","inquiry-ai-log-delete","inquiry-status"].includes(action)){const {default:handler}=await import("./api/admin-inquiry-d1.js");return handler(request,env);}
      if(["citizen-signup-policy","citizen-accounts","citizen-progress","citizen-test-progress","citizen-admin-messages","citizen-admin-message-update","citizen-admin-message-delete","citizen-admin-message-delete-all","citizen-admin-message-read","citizen-rights","moderated-message-delete","moderated-messages","events","event-save","event-moderation-status","event-delete","event-reaction-delete","stats","knowledge-base"].includes(action)){const {default:handler}=await import("./api/admin-citizen-d1.js");return handler(request,env);}
      if(["public-events","event-reaction","citizen-event-submit"].includes(action)){const {default:handler}=await import("./api/admin-citizen-d1.js");return handler(request,env);}
      return json({error:"관리자 API 작업을 찾을 수 없습니다."},404);
    }
    if(url.pathname==="/api/music"){const {default:handler}=await import("./api/music-github.js");return handler(request,env);}
    if(url.pathname==="/api/citizen"){const {default:handler}=await import("./api/citizen-d1.js");return handler(request,env);}
    if(url.pathname==="/api/chat"){const {default:handler}=await import("./api/chat-d1.js");return handler(request,env);}
    if(url.pathname==="/api/feed"){const {default:handler}=await import("./api/feed-d1.js");return handler(request,env);}
    if(url.pathname==="/api/citizen-messages"){const {default:handler}=await import("./api/citizen-messages-d1.js");return handler(request,env);}
    if(url.pathname==="/api/like"){const {default:handler}=await import("./api/like-d1.js");return handler(request,env);}
    if(url.pathname==="/api/inquiry"){const {default:handler}=await import("./api/inquiry-d1.js");return handler(request,env);}
    if(url.pathname==="/api/inquiry-lookup"){const {default:handler}=await import("./api/inquiry-lookup-d1.js");return handler(request,env);}
    if(url.pathname==="/api/service-usage"){const {default:handler}=await import("./api/service-usage-d1.js");return handler(request,env);}
    if(url.pathname==="/api/media"){const {default:handler}=await import("./api/media-d1.js");return handler(request,env,ctx);}
    if(url.pathname.startsWith("/api/"))return json({error:"API endpoint not found."},404);
    if(["/admin","/admin/","/admin/index.html"].includes(url.pathname)){
      const response=await env.ASSETS.fetch(request);
      const headers=new Headers(response.headers);
      headers.set("Cache-Control","no-store, max-age=0, must-revalidate");
      headers.set("Pragma","no-cache");
      headers.delete("Expires");
      return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
    }
    return env.ASSETS.fetch(request);
  },
  // Measure the lazy feed module import separately from feed-generation work.
  async scheduled(controller,env,ctx) {
    if(controller.cron==="0 * * * *")ctx.waitUntil((async()=>{
      const moduleImportStart=performance.now();
      const {runFeedGeneration}=await import("./api/feed-d1.js");
      const feedModuleImportWallMs=Number((performance.now()-moduleImportStart).toFixed(6));
      await runFeedGeneration(env,{feedModuleImportWallMs,scheduled:true});
    })());
    if(controller.cron==="0 15 * * SUN")ctx.waitUntil(import("./api/publication-d1.js").then(({runPublicationGeneration})=>runPublicationGeneration(env)));
  }
};
