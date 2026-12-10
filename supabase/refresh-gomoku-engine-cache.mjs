/**
 * Reapply long-lived browser cache headers to the public Rapfi engine assets.
 *
 * Required environment:
 *   SUPABASE_URL
 *   SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY)
 *
 * Run:
 *   node supabase/refresh-gomoku-engine-cache.mjs
 *
 * This downloads the existing public objects and uploads the same bytes to the
 * same paths with Cache-Control: max-age=31536000. No asset is deleted or renamed.
 */
const baseUrl = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!baseUrl || !key) {
  console.error("SUPABASE_URL과 SUPABASE_SECRET_KEY(또는 SUPABASE_SERVICE_ROLE_KEY)가 필요합니다.");
  process.exit(1);
}

const bucket = "gomoku-engine";
const files = [
  { path: "rapfi-single-simd128.data", contentType: "application/octet-stream" },
  { path: "rapfi-single-simd128.wasm", contentType: "application/wasm" },
  { path: "rapfi-single-simd128.js", contentType: "text/javascript" },
];

for (const file of files) {
  const publicUrl = `${baseUrl}/storage/v1/object/public/${bucket}/${encodeURIComponent(file.path)}`;
  const download = await fetch(publicUrl, { cache: "no-store" });
  if (!download.ok) {
    throw new Error(`${file.path} 다운로드 실패: HTTP ${download.status}`);
  }

  const bytes = Buffer.from(await download.arrayBuffer());
  const uploadUrl = `${baseUrl}/storage/v1/object/${bucket}/${encodeURIComponent(file.path)}`;
  const upload = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": file.contentType,
      "Cache-Control": "max-age=31536000",
      "x-upsert": "true",
    },
    body: bytes,
  });

  if (!upload.ok) {
    const detail = await upload.text();
    throw new Error(`${file.path} 재업로드 실패: HTTP ${upload.status} ${detail}`);
  }

  console.log(`완료: ${file.path} (${(bytes.length / 1024 / 1024).toFixed(2)} MiB), Cache-Control max-age=31536000`);
}

console.log("Rapfi 엔진 3개 파일의 캐시 설정 갱신이 끝났습니다.");
