// Minimal aggregate-only Gemini usage tracking. Never stores prompts, responses, keys, or user identifiers.

export function koreaUsageDate(date = new Date()) {
  // Korea is UTC+9 year-round; avoid Intl formatting on every Gemini attempt.
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
function tokenCount(...values) {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return null;
}

function readUsage(response) {
  const usage = response?.usage || response?.usageMetadata || response?.usage_metadata || response?.metadata?.usage || {};
  const input = tokenCount(usage.total_input_tokens, usage.input_tokens, usage.inputTokens, usage.prompt_tokens, usage.promptTokenCount);
  const output = tokenCount(usage.total_output_tokens, usage.output_tokens, usage.outputTokens, usage.candidatesTokenCount, usage.outputTokenCount);
  const total = tokenCount(usage.total_tokens, usage.totalTokens, usage.totalTokenCount) ??
    (input !== null && output !== null ? input + output : null);
  return { input, output, total, known: input !== null || output !== null || total !== null };
}

function statusCode(error) {
  const value = Number(error?.status || error?.statusCode || error?.code || error?.response?.status || 0);
  return Number.isFinite(value) && value >= 100 && value <= 599 ? value : 0;
}

export async function trackGeminiInteraction(env, ai, options, feature = "other", profile = null) {
  const started = Date.now();
  let outcome = "success";
  let httpStatus = 200;
  let usage = { input: null, output: null, total: null, known: false };
  const model = String(options?.model || "unknown").slice(0, 80);
  const source = String(feature || "other").slice(0, 40);
  try {
    const requestSetupStart = performance.now();
    const requestPromise = ai.interactions.create(options);
    if (profile) profile.geminiRequestSetupSyncMs = Number((performance.now() - requestSetupStart).toFixed(6));
    const response = await requestPromise;
    const usageParseStart = performance.now();
    usage = readUsage(response);
    if (profile) profile.geminiUsageParseSyncMs = Number((performance.now() - usageParseStart).toFixed(6));
    return response;
  } catch (error) {
    outcome = "failure";
    httpStatus = statusCode(error);
    if (profile) profile.geminiHttpStatus = httpStatus;
    throw error;
  } finally {
    if (env?.DB) {
      try {
        const usageWriteSetupStart = performance.now();
        const completedAt = new Date();
        const usageDate = koreaUsageDate(completedAt);
        const updatedAt = completedAt.toISOString();
        const usageStatement = env.DB.prepare(`
          INSERT INTO gemini_usage_daily
            (usage_date, model, feature, requests, successes, failures,
             input_tokens, output_tokens, total_tokens, unknown_token_calls,
             total_latency_ms, last_http_status, updated_at)
          VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(usage_date, model, feature) DO UPDATE SET
            requests = requests + 1,
            successes = successes + excluded.successes,
            failures = failures + excluded.failures,
            input_tokens = input_tokens + excluded.input_tokens,
            output_tokens = output_tokens + excluded.output_tokens,
            total_tokens = total_tokens + excluded.total_tokens,
            unknown_token_calls = unknown_token_calls + excluded.unknown_token_calls,
            total_latency_ms = total_latency_ms + excluded.total_latency_ms,
            last_http_status = excluded.last_http_status,
            updated_at = excluded.updated_at
          WHERE gemini_usage_daily.requests < 5000
        `).bind(
          usageDate, model, source, outcome === "success" ? 1 : 0, outcome === "failure" ? 1 : 0,
          usage.input || 0, usage.output || 0, usage.total || 0, usage.known ? 0 : 1,
          Math.max(0, Date.now() - started), httpStatus, updatedAt
        );
        if (profile) profile.geminiUsageWriteSetupSyncMs = Number((performance.now() - usageWriteSetupStart).toFixed(6));
        const usageWriteStart = performance.now();
        await usageStatement.run();
        if (profile) profile.geminiUsageWriteWallMs = Number((performance.now() - usageWriteStart).toFixed(3));
      } catch (trackingError) {
        // Analytics must never break the primary Gemini feature.
        console.warn("Gemini usage tracking skipped:", trackingError?.message || trackingError);
      }
    }
  }
}
