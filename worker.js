import adminHandler from "./api/admin.js";
import inquiryHandler from "./api/inquiry.js";
import inquiryLookupHandler from "./api/inquiry-lookup.js";
import serviceUsageHandler from "./api/service-usage.js";
import d1InquiryHandler from "./api/inquiry-d1.js";
import d1InquiryLookupHandler from "./api/inquiry-lookup-d1.js";
import d1AdminInquiryHandler from "./api/admin-inquiry-d1.js";

const API_HANDLERS = new Map([
  ["/api/admin", adminHandler],
  ["/api/inquiry", inquiryHandler],
  ["/api/inquiry-lookup", inquiryLookupHandler],
  ["/api/service-usage", serviceUsageHandler],
]);

const DISABLED_ADMIN_ACTION = /citizen|signup|progress|rights|event|city|gomoku|feed|like/i;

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
    if (url.pathname === "/api/admin" && ["inquiries","inquiry-ai-logs","inquiry-filter-logs","inquiry-filter-log-delete","inquiry-ai-check","inquiry-update","inquiry-reply","inquiry-delete","inquiry-ai-log-delete","inquiry-status"].includes(url.searchParams.get("action"))) return d1AdminInquiryHandler(request, env);
    if (url.pathname === "/api/inquiry") return d1InquiryHandler(request, env);
    if (url.pathname === "/api/inquiry-lookup") return d1InquiryLookupHandler(request, env);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
