const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const clean = (value, limit) => String(value || "").normalize("NFKC").trim().slice(0, limit);
async function digest(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map(v => v.toString(16).padStart(2, "0")).join("");
}
async function rateLimit(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = await digest("public-inquiry-lookup:" + ip);
  const now = Math.floor(Date.now() / 1000), windowSeconds = 3600;
  await env.DB.prepare(`
    INSERT INTO request_rate_limits (key, action, window_started_at, request_count) VALUES (?, 'public-inquiry-lookup', ?, 1)
    ON CONFLICT(key) DO UPDATE SET
      request_count = CASE WHEN excluded.window_started_at - request_rate_limits.window_started_at >= ?
        THEN 1 ELSE request_rate_limits.request_count + 1 END,
      window_started_at = CASE WHEN excluded.window_started_at - request_rate_limits.window_started_at >= ?
        THEN excluded.window_started_at ELSE request_rate_limits.window_started_at END,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  `).bind(key, now, windowSeconds, windowSeconds).run();
  const row = await env.DB.prepare("SELECT request_count FROM request_rate_limits WHERE key = ?").bind(key).first();
  return Number(row?.request_count || 0) <= 8;
}
async function verifyPassword(password, encoded) {
  const parts = String(encoded || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256" || parts[1] !== "100000" || !/^[a-f0-9]{32}$/i.test(parts[2]) || !/^[a-f0-9]{64}$/i.test(parts[3])) return false;
  const salt = new Uint8Array(parts[2].match(/../g).map(v => parseInt(v, 16)));
  const expected = new Uint8Array(parts[3].match(/../g).map(v => parseInt(v, 16)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const actual = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: Number(parts[1]), hash: "SHA-256" }, key, 256));
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}
export default async function handleInquiryLookup(request, env) {
  if (request.method !== "POST") return json({ error: "POST 요청만 허용됩니다." }, 405);
  try {
    if (!await rateLimit(request, env)) return json({ error: "문의 조회 시도가 많습니다. 한 시간 후 다시 시도해 주세요." }, 429);
    const body = await request.json();
    const reference = clean(body.reference, 80), password = String(body.password || "");
    if (!reference || password.length < 8 || password.length > 128) return json({ error: "문의 번호와 비밀번호를 확인해 주세요." }, 400);
    const row = await env.DB.prepare("SELECT id, reference, title, message, status, created_at, password_hash, admin_reply FROM inquiries WHERE reference = ?")
      .bind(reference).first();
    if (!row || !await verifyPassword(password, row.password_hash)) return json({ error: "문의 번호 또는 비밀번호가 올바르지 않습니다." }, 401);
    if (body.action === "delete") {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM inquiry_ai_logs WHERE inquiry_id = ?").bind(row.id),
        env.DB.prepare("DELETE FROM inquiries WHERE id = ?").bind(row.id)
      ]);
      return json({ deleted: true, reference: row.reference });
    }
    return json({ reference: row.reference, title: row.title, message: row.message, adminReply: row.admin_reply || "", status: row.status, createdAt: row.created_at });
  } catch (error) {
    console.error("D1 inquiry lookup failed:", error?.message || error);
    return json({ error: "문의 조회 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요." }, 500);
  }
}
