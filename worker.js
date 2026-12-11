import adminHandler from "./api/admin.js";
import inquiryHandler from "./api/inquiry.js";
import inquiryLookupHandler from "./api/inquiry-lookup.js";
import serviceUsageHandler from "./api/service-usage.js";
import d1InquiryHandler from "./api/inquiry-d1.js";
import d1InquiryLookupHandler from "./api/inquiry-lookup-d1.js";
import d1AdminInquiryHandler from "./api/admin-inquiry-d1.js";
import d1ArchiveCommentsHandler from "./api/archive-comments-d1.js";
import d1AdminArchiveCommentsHandler from "./api/admin-archive-d1.js";
import d1AdminSettingsHandler from "./api/admin-settings-d1.js";

const API_HANDLERS = new Map([
  ["/api/admin", adminHandler],
  ["/api/inquiry", inquiryHandler],
  ["/api/inquiry-lookup", inquiryLookupHandler],
  ["/api/service-usage", serviceUsageHandler],
]);

const DISABLED_ADMIN_ACTION = /citizen|signup|progress|rights|event|city|gomoku|feed|like/i;

async function readJsonAsset(env, request, path) {
  const response = await env.ASSETS.fetch(new Request(new URL(path, request.url)));
  if (!response.ok) return null;
  try { return await response.json(); } catch { return null; }
}
async function publicConfig(request, env) {
  const row = await env.DB.prepare("SELECT config_json FROM app_settings WHERE id = 1").first();
  let config = {};
  try { config = JSON.parse(row?.config_json || "{}"); } catch {}
  const publication = await readJsonAsset(env, request, "/publications/publication-first-issue-2070.json");
  const publications = Array.isArray(config.archive?.publications) && config.archive.publications.length
    ? config.archive.publications
    : (publication ? [{ ...publication, published: true }] : []);
  return { config: { ...config, archive: { ...(config.archive || {}), publications } } };
}
async function archiveRecommendations(request, env) {
  const url = new URL(request.url), type = url.searchParams.get("type") || "";
  if (!["library","publication"].includes(type)) return json({ error:"잘못된 자료 유형입니다." },400);
  if (request.method === "GET") {
    const ids = (url.searchParams.get("ids") || "").split(",").filter(Boolean).slice(0,200);
    const visitorId = (url.searchParams.get("visitorId") || "").slice(0,80);
    if (!ids.length) return json({ counts:{}, mine:[] });
    const marks = ids.map(() => "?").join(",");
    const rows = await env.DB.prepare("SELECT item_id,visitor_id FROM archive_recommendations WHERE item_type=? AND item_id IN ("+marks+")").bind(type,...ids).all();
    const counts={},mine=[];
    for (const row of rows.results || []) { counts[row.item_id]=(counts[row.item_id]||0)+1; if(visitorId&&row.visitor_id===visitorId)mine.push(row.item_id); }
    return json({ counts,mine });
  }
  if (request.method === "POST") {
    const body=await request.json(),id=String(body.id||"").slice(0,80),visitorId=String(body.visitorId||"").slice(0,80);
    if(!id||!/^[0-9a-f-]{36}$/i.test(visitorId))return json({error:"추천 정보를 확인해 주세요."},400);
    let published=false;
    if(type==="library"){const catalog=await readJsonAsset(env,request,"/books/catalog.json");published=(catalog?.books||[]).some(book=>book.id===id&&book.published!==false);}
    else {const publication=await readJsonAsset(env,request,"/publications/publication-first-issue-2070.json");published=publication?.id===id;}
    if(!published)return json({error:"공개된 자료를 찾을 수 없습니다."},404);
    if(body.active===true)await env.DB.prepare("INSERT INTO archive_recommendations(item_type,item_id,visitor_id) VALUES(?,?,?) ON CONFLICT(item_type,item_id,visitor_id) DO NOTHING").bind(type,id,visitorId).run();
    else await env.DB.prepare("DELETE FROM archive_recommendations WHERE item_type=? AND item_id=? AND visitor_id=?").bind(type,id,visitorId).run();
    const row=await env.DB.prepare("SELECT COUNT(*) AS count FROM archive_recommendations WHERE item_type=? AND item_id=?").bind(type,id).first();
    return json({count:Number(row?.count||0),active:body.active===true});
  }
  return json({error:"지원하지 않는 요청입니다."},405);
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

async function toLegacyRequest(request) {
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers.entries());
  let body = {};
  if (request.method !== "GET" && request.method !== "HEAD") {
    const raw = await request.text();
    if (raw) {
      const type = request.headers.get("content-type") || "";
      if (type.includes("application/json")) {
        try { body = JSON.parse(raw); }
        catch { throw new Error("요청 JSON 형식이 올바르지 않습니다."); }
      } else {
        body = raw;
      }
    }
  }
  return {
    method: request.method,
    headers,
    query: Object.fromEntries(url.searchParams.entries()),
    body,
    url: request.url,
  };
}

function createLegacyResponse() {
  let statusCode = 200;
  const headers = new Headers();
  let responseBody = null;
  let finished = false;
  return {
    status(code) { statusCode = Number(code) || 200; return this; },
    setHeader(name, value) { headers.set(name, String(value)); return this; },
    json(value) {
      headers.set("content-type", "application/json; charset=utf-8");
      responseBody = JSON.stringify(value);
      finished = true;
      return this;
    },
    send(value) {
      responseBody = value == null ? "" : String(value);
      finished = true;
      return this;
    },
    end(value = "") {
      responseBody = value;
      finished = true;
      return this;
    },
    toResponse() {
      return new Response(finished ? responseBody : null, { status: statusCode, headers });
    },
  };
}

async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const handler = API_HANDLERS.get(url.pathname);
  if (!handler) return json({ error: "API endpoint not found." }, 404);

  if (url.pathname === "/api/admin") {
    const action = url.searchParams.get("action") || "";
    if (action && DISABLED_ADMIN_ACTION.test(action)) {
      return json({ error: "이 기능은 TOWN 2070 Cloudflare 이전본에서 제공하지 않습니다." }, 404);
    }
  }

  try {
    const req = await toLegacyRequest(request);
    const res = createLegacyResponse();
    await handler(req, res);
    return res.toResponse();
  } catch (error) {
    console.error("API adapter error:", error?.message || error);
    return json({ error: "서버 처리 중 오류가 발생했습니다." }, 500);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/admin" && !url.searchParams.has("action") && ["GET","PUT"].includes(request.method)) return d1AdminSettingsHandler(request, env);
    if (url.pathname === "/api/admin" && ["archive-comments-admin","archive-comment-status","archive-comment-admin-delete","archive-comment-resolve"].includes(url.searchParams.get("action"))) return d1AdminArchiveCommentsHandler(request, env);
    if (url.pathname === "/api/admin" && ["archive-comments","archive-comment","archive-comment-update","archive-comment-delete"].includes(url.searchParams.get("action"))) return d1ArchiveCommentsHandler(request, env);
    if (url.pathname === "/api/admin" && url.searchParams.get("action") === "public" && request.method === "GET") return json(await publicConfig(request, env));
    if (url.pathname === "/api/admin" && ["archive-recommendations","archive-recommendation"].includes(url.searchParams.get("action"))) return archiveRecommendations(request, env);
    if (url.pathname === "/api/admin" && ["inquiries","inquiry-ai-logs","inquiry-filter-logs","inquiry-filter-log-delete","inquiry-ai-check","inquiry-update","inquiry-reply","inquiry-delete","inquiry-ai-log-delete","inquiry-status"].includes(url.searchParams.get("action"))) return d1AdminInquiryHandler(request, env);
    if (url.pathname === "/api/inquiry") return d1InquiryHandler(request, env);
    if (url.pathname === "/api/inquiry-lookup") return d1InquiryLookupHandler(request, env);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
