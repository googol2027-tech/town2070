import { contentViolation } from "../lib/content-moderation.js";
import { readAccount } from "./citizen-d1.js";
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
      if (!["library","publication"].includes(type) || !itemId) return json({ error: "댓글 대상 정보가 올바르지 않습니다." }, 400);
      if (!await publishedItem(env, request, type, itemId)) return json({ error: "공개된 자료를 찾을 수 없습니다." }, 404);
      const account = await readAccount(request,env);
      const rows = await env.DB.prepare(`
        SELECT c.id,c.item_type,c.item_id,c.page_number,c.parent_id,c.author_name,c.author_type,
          CASE WHEN c.owner_account_id IS NOT NULL OR a.id IS NOT NULL THEN COALESCE(a.citizenship_type,'deleted') ELSE c.citizenship_type END AS citizenship_type,
          COALESCE(a.avatar_data_url,c.author_avatar) AS author_avatar,c.author_profile_username,
          c.comment,c.status,c.is_private,c.created_at,c.updated_at,c.visitor_id,c.owner_account_id
        FROM archive_comments c
        LEFT JOIN citizen_accounts a ON a.id=c.owner_account_id OR (c.owner_account_id IS NULL AND c.author_profile_username=a.username)
        WHERE c.item_type=? AND c.item_id=? AND c.page_number=?
          AND c.status IN ('visible','resolved') AND (c.is_private=0 OR c.owner_account_id=? OR c.author_profile_username=?)
        ORDER BY c.created_at ASC LIMIT 200
      `).bind(type,itemId,page,account?.id||"",account?.username||"").all();
      const comments = (rows.results || []).map(row => ({ ...row, is_private: Boolean(row.is_private),
        mine: Boolean(account?.id && (row.owner_account_id === account.id || (!row.owner_account_id && row.author_profile_username === account.username))),
        system_notice: row.author_profile_username === "__town2070_system_resolved__" }));
      const canParticipate=Boolean(account&&account.status==="active"&&["none","general","special"].includes(account.citizenship_type));
      return json({ comments, viewer: { authenticated: Boolean(account), canParticipate, nickname: account?.nickname||"" } });
    }
    if (action === "archive-comment" && request.method === "POST") {
      if(!await rateLimit(request,env))return json({error:"검수 의견은 한 시간에 최대 10회 등록할 수 있습니다."},429);
      const account=await readAccount(request,env);
      if(!account||account.status!=="active"||!["none","general","special"].includes(account.citizenship_type))
        return json({error:"검수 댓글은 시민 가입 후 예비시민부터 이용할 수 있습니다."},403);
      const body = await request.json();
      const type = String(body.type || ""), itemId = clean(body.itemId,80), page = Math.min(100,Math.max(1,Number(body.page)||1));
      const comment = clean(body.comment,1200), parentId = clean(body.parentId,80), isPrivate = body.isPrivate === true;
      if (["library","publication"].indexOf(type)<0 || !itemId || comment.length < 3) return json({ error: "검수 의견을 확인해 주세요." },400);
      if (!await publishedItem(env,request,type,itemId)) return json({ error: "공개된 자료를 찾을 수 없습니다." },404);
      if (contentViolation((account.nickname||account.username) + "\n" + comment)) return json({ error: "작성 내용에 커뮤니티 가이드라인에 맞지 않는 표현이 포함되어 있습니다." },400);
      if (parentId) {
        const parent = await env.DB.prepare("SELECT id FROM archive_comments WHERE id=? AND item_type=? AND item_id=? AND page_number=? AND is_private=0 AND status='visible' AND COALESCE(author_profile_username,'') NOT IN ('__town2070_system_deleted__','__town2070_system_resolved__')")
          .bind(parentId,type,itemId,page).first();
        if (!parent) return json({ error: "답글을 작성할 의견을 찾을 수 없습니다." },404);
      }
      const id = crypto.randomUUID(),now=new Date().toISOString();
      const inserted = await env.DB.prepare("INSERT INTO archive_comments (id,item_type,item_id,page_number,parent_id,visitor_id,owner_account_id,author_name,author_type,citizenship_type,author_avatar,author_profile_username,comment,is_private,status,created_at,updated_at) VALUES (?,?,?,?,?,NULL,?,?, 'citizen',?,?,?,?,?,'visible',?,?) RETURNING id,parent_id,author_name,citizenship_type,author_avatar,author_profile_username,comment,is_private,status,created_at,owner_account_id")
        .bind(id,type,itemId,page,parentId||null,account.id,account.nickname||account.username,account.citizenship_type,account.avatar_data_url||null,account.username,comment,isPrivate?1:0,now,now).first();
      return json({ success: true, id: inserted.id, parentId: inserted.parent_id || "", comment: {...inserted,is_private:Boolean(inserted.is_private),mine:true,system_notice:false}, message: "검수 의견이 등록되었습니다." },201);
    }
    if (action === "archive-comment-update" && request.method === "POST") {
      const account=await readAccount(request,env),body = await request.json(), id = clean(body.id,80), comment = clean(body.comment,1200),visitorId=String(body.visitorId||"");
      if (!id||comment.length < 3||(!account&&!validVisitor(visitorId))) return json({ error: "수정할 의견을 확인해 주세요." },400);
      if (contentViolation(comment)) return json({ error: "작성 내용에 부적절한 표현이 포함되어 있습니다." },400);
      const ownerClause=account?"(owner_account_id=? OR (owner_account_id IS NULL AND author_profile_username=?))":"(visitor_id=? AND owner_account_id IS NULL)";
      const ownerValue=account?[account.id,account.username]:[visitorId];
      const result = await env.DB.prepare("UPDATE archive_comments SET comment=?,is_private=?,updated_at=? WHERE id=? AND "+ownerClause+" RETURNING id")
        .bind(comment,body.isPrivate===true?1:0,new Date().toISOString(),id,...ownerValue).first();
      return result ? json({ success:true,id }) : json({ error:"본인이 작성한 의견만 수정할 수 있습니다." },403);
    }
    if (action === "archive-comment-delete" && request.method === "POST") {
      const body = await request.json(), id = clean(body.id,80), account=await readAccount(request,env),visitorId=String(body.visitorId||"");
      if (!id||(!account&&!validVisitor(visitorId))) return json({ error:"삭제할 의견을 확인해 주세요." },400);
      const ownerClause=account?"(owner_account_id=? OR (owner_account_id IS NULL AND author_profile_username=?))":"(visitor_id=? AND owner_account_id IS NULL)";
      const ownerValue=account?[account.id,account.username]:[visitorId];
      const result = await env.DB.prepare("DELETE FROM archive_comments WHERE id=? AND "+ownerClause+" RETURNING id").bind(id,...ownerValue).first();
      return result ? json({ success:true,id }) : json({ error:"본인이 작성한 의견만 삭제할 수 있습니다." },403);
    }
    return json({ error:"지원하지 않는 요청입니다." },405);
  } catch (error) {
    console.error("D1 archive comment error:",error?.message||error);
    return json({ error:"검수 의견 처리 중 서버 오류가 발생했습니다." },500);
  }
}
