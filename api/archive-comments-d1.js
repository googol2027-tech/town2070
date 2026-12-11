import { contentViolation } from "../lib/content-moderation.js";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const clean = (value, limit) => String(value || "").normalize("NFKC").trim().slice(0, limit);
const validVisitor = value => /^[0-9a-f-]{36}$/i.test(String(value || ""));
async function rateLimit(request,env){
 const ip=request.headers.get("CF-Connecting-IP")||"unknown",raw="archive-comment:"+ip;
 const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw));
 const key=[...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,"0")).join("");
 const now=Math.floor(Date.now()/1000),windowSeconds=3600;
 await env.DB.prepare(`INSERT INTO request_rate_limits(key,action,window_started_at,request_count) VALUES(?,'archive-comment',?,1)
 ON CONFLICT(key) DO UPDATE SET request_count=CASE WHEN excluded.window_started_at-request_rate_limits.window_started_at>=? THEN 1 ELSE request_rate_limits.request_count+1 END,
 window_started_at=CASE WHEN excluded.window_started_at-request_rate_limits.window_started_at>=? THEN excluded.window_started_at ELSE request_rate_limits.window_started_at END,
 updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`).bind(key,now,windowSeconds,windowSeconds).run();
 const row=await env.DB.prepare("SELECT request_count FROM request_rate_limits WHERE key=?").bind(key).first();
 return Number(row?.request_count||0)<=10;
}
async function publishedItem(env, request, type, id) {
  const row = await env.DB.prepare("SELECT config_json FROM app_settings WHERE id=1").first();
  let config={};try{config=JSON.parse(row?.config_json||"{}");}catch{}
  const overrides=type==="library"?config.archive?.library:config.archive?.publications;
  if(Array.isArray(overrides)&&overrides.some(item=>item.id===id&&item.published!==false))return true;
  const path = type === "library" ? "/books/catalog.json" : "/publications/publication-first-issue-2070.json";
  const response = await env.ASSETS.fetch(new Request(new URL(path, request.url)));
  if (!response.ok) return false;
  const data = await response.json();
  return type === "library" ? (data.books || []).some(item => item.id === id && item.published !== false) : data.id === id;
}
export default async function handleArchiveComments(request, env) {
  const url = new URL(request.url), action = url.searchParams.get("action") || "";
  try {
    if (action === "archive-comments" && request.method === "GET") {
      const type = url.searchParams.get("type") || "", itemId = clean(url.searchParams.get("itemId"), 80);
      const page = Math.min(100, Math.max(1, Number(url.searchParams.get("page")) || 1));
      const visitorId = url.searchParams.get("visitorId") || "";
      if (!["library","publication"].includes(type) || !itemId) return json({ error: "댓글 대상 정보가 올바르지 않습니다." }, 400);
      if (!await publishedItem(env, request, type, itemId)) return json({ error: "공개된 자료를 찾을 수 없습니다." }, 404);
      const rows = await env.DB.prepare(`
        SELECT id,item_type,item_id,page_number,parent_id,author_name,author_type,citizenship_type,
          author_avatar,author_profile_username,comment,status,is_private,created_at,updated_at,visitor_id
        FROM archive_comments WHERE item_type=? AND item_id=? AND page_number=?
          AND status IN ('visible','resolved') AND (is_private=0 OR visitor_id=?)
        ORDER BY created_at ASC LIMIT 200
      `).bind(type,itemId,page,validVisitor(visitorId)?visitorId:"").all();
      const comments = (rows.results || []).map(row => ({ ...row, is_private: Boolean(row.is_private),
        mine: validVisitor(visitorId) && row.visitor_id === visitorId,
        system_notice: row.author_profile_username === "__town2070_system_resolved__" }));
      return json({ comments, viewer: { authenticated: false, canParticipate: true, nickname: "" } });
    }
    if (action === "archive-comment" && request.method === "POST") {
      if(!await rateLimit(request,env))return json({error:"검수 의견은 한 시간에 최대 10회 등록할 수 있습니다."},429);
      const body = await request.json();
      const type = String(body.type || ""), itemId = clean(body.itemId,80), page = Math.min(100,Math.max(1,Number(body.page)||1));
      const visitorId = String(body.visitorId || ""), authorName = clean(body.authorName,40), comment = clean(body.comment,1200);
      const parentId = clean(body.parentId,80), isPrivate = body.isPrivate === true;
      if (!["library","publication"].includes(type) || !itemId || !validVisitor(visitorId) || authorName.length < 1 || comment.length < 3) return json({ error: "작성자 이름과 검수 의견을 확인해 주세요." },400);
      if (!await publishedItem(env,request,type,itemId)) return json({ error: "공개된 자료를 찾을 수 없습니다." },404);
      if (contentViolation(authorName + "\n" + comment)) return json({ error: "작성 내용에 커뮤니티 가이드라인에 맞지 않는 표현이 포함되어 있습니다." },400);
      if (parentId) {
        const parent = await env.DB.prepare("SELECT id FROM archive_comments WHERE id=? AND item_type=? AND item_id=? AND page_number=? AND parent_id IS NULL AND is_private=0 AND status='visible'")
          .bind(parentId,type,itemId,page).first();
        if (!parent) return json({ error: "답글을 작성할 원본 의견을 찾을 수 없습니다." },404);
      }
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO archive_comments (id,item_type,item_id,page_number,parent_id,visitor_id,author_name,author_type,comment,is_private,status) VALUES (?,?,?,?,?,?,?,'visitor',?,?,'visible')")
        .bind(id,type,itemId,page,parentId||null,visitorId,authorName,comment,isPrivate?1:0).run();
      return json({ success: true, id, message: "검수 의견이 등록되었습니다." },201);
    }
    if (action === "archive-comment-update" && request.method === "POST") {
      const body = await request.json(), id = clean(body.id,80), visitorId = String(body.visitorId||""), comment = clean(body.comment,1200);
      if (!id || !validVisitor(visitorId) || comment.length < 3) return json({ error: "수정할 의견을 확인해 주세요." },400);
      if (contentViolation(comment)) return json({ error: "작성 내용에 부적절한 표현이 포함되어 있습니다." },400);
      const result = await env.DB.prepare("UPDATE archive_comments SET comment=?,is_private=?,updated_at=? WHERE id=? AND visitor_id=? RETURNING id")
        .bind(comment,body.isPrivate===true?1:0,new Date().toISOString(),id,visitorId).first();
      return result ? json({ success:true,id }) : json({ error:"본인이 작성한 의견만 수정할 수 있습니다." },403);
    }
    if (action === "archive-comment-delete" && request.method === "POST") {
      const body = await request.json(), id = clean(body.id,80), visitorId = String(body.visitorId||"");
      if (!id || !validVisitor(visitorId)) return json({ error:"삭제할 의견을 확인해 주세요." },400);
      const result = await env.DB.prepare("DELETE FROM archive_comments WHERE id=? AND visitor_id=? RETURNING id").bind(id,visitorId).first();
      return result ? json({ success:true,id }) : json({ error:"본인이 작성한 의견만 삭제할 수 있습니다." },403);
    }
    return json({ error:"지원하지 않는 요청입니다." },405);
  } catch (error) {
    console.error("D1 archive comment error:",error?.message||error);
    return json({ error:"검수 의견 처리 중 서버 오류가 발생했습니다." },500);
  }
}
