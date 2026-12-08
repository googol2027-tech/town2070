import { GoogleGenAI } from "@google/genai";
import { contentViolation } from "../lib/content-moderation.js";
import { createClient } from "@supabase/supabase-js";

function cleanString(value, maxLength = 500) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

async function recordModeration(visitorId, violation) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(visitorId || "")) {
    throw new Error("대화 세션 식별자를 확인할 수 없습니다.");
  }
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    throw new Error("대화 가이드라인 데이터베이스 설정이 필요합니다.");
  }
  const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data, error } = await supabase.rpc("town2070_chat_moderation", {
    p_visitor_id: visitorId,
    p_violation: Boolean(violation)
  });
  if (error) throw error;
  return data || {};
}

function getKoreaTimeContext() {
  const now = new Date();
  const date = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric",
    weekday: "long"
  }).format(now);
  const time = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit",
    hour12: false
  }).format(now);
  return `${date} ${time}`;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "POST 요청만 허용됩니다." });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: "서버의 Gemini API 키 설정을 확인해 주세요." });

    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const citizen = body.citizen || {};
    const context = body.context || {};

    const name = cleanString(citizen.name, 30);
    if (!name) return res.status(400).json({ error: "시민 정보가 없습니다." });

    const kind = context.kind === "opening" ? "opening" : context.kind === "move" ? "move" : "chat";
    const userMessage = cleanString(context.message, 500);
    if (kind === "chat") {
      const violation = contentViolation(userMessage);
      try {
        const moderation = await recordModeration(cleanString(body.visitorId || context.visitorId, 80), violation);
        if (moderation.blocked || moderation.violation) {
          return res.status(200).json({
            moderated: true,
            source: "visitor",
            violation: Boolean(moderation.violation),
            violationCount: Number(moderation.violation_count) || 0,
            blockedUntil: moderation.blocked_until || null,
            error: moderation.blocked
              ? "반복적인 커뮤니티 가이드라인 위반으로 대화가 10분간 정지되었습니다."
              : "폭력·잔혹 묘사, 성적 표현, 혐오·인신공격 및 강력범죄를 연상시키는 표현은 사용할 수 없습니다."
          });
        }
      } catch (moderationError) {
        console.error("Gomoku moderation error:", moderationError?.message);
        if (violation) {
          return res.status(200).json({
            moderated: true,
            source: "visitor",
            violation: true,
            violationCount: 1,
            blockedUntil: null,
            error: "부적절한 표현은 사용할 수 없습니다. (가이드라인 기록 서비스 일시 장애)"
          });
        }
      }
    }
    const level = cleanString(context.levelLabel, 20) || "중급";
    const recentMoves = Array.isArray(context.recentMoves)
      ? context.recentMoves.slice(-8).map(v => cleanString(v, 30)).join(", ")
      : "아직 둔 수가 없습니다.";
    const recentDialogue = Array.isArray(context.recentDialogue)
      ? context.recentDialogue.slice(-8).map(v => `${cleanString(v.name, 30)}: ${cleanString(v.text, 300)}`).join("\n")
      : "";
    const board = cleanString(context.board, 300);

    const task = kind === "opening"
      ? "대국 시작 인사를 해 주세요. 렌주를 두게 되어 반갑다는 식으로 짧고 자연스럽게 말하세요."
      : kind === "move"
      ? "방금 수를 둔 뒤의 짧은 반응을 말하세요. 실제 수읽기를 과장하지 말고 성격에 맞게 한두 문장으로 말하세요."
      : `사용자의 말에 대국 중인 시민으로 답하세요. 사용자의 질문에 자연스럽게 답하고, 필요하면 오목 이야기도 섞으세요.\n사용자 메시지: ${userMessage}`;

    const prompt = `
당신은 TOWN 2070의 가상 시민 "${name}"입니다.
시민의 정체성과 말투를 계속 유지하세요. AI, 모델, 프롬프트라는 표현으로 정체를 설명하지 마세요.

[시민 정보]
이름: ${name}
직업: ${cleanString(citizen.job, 80)}
나이: ${cleanString(citizen.age, 10)}
성격: ${cleanString(citizen.personality, 300)}
배경: ${cleanString(citizen.bio, 500)}
관심사: ${cleanString(citizen.likes, 200)}

[현재 상황]
한국 시간: ${getKoreaTimeContext()}
게임: 렌주 오목
난이도: ${level}
내 돌: 백돌
상대 돌: 흑돌
최근 수: ${recentMoves}
현재 판(B=흑, W=백, .=빈칸):
${board || "대국 시작 전"}
이전 대화:
${recentDialogue || "없음"}

[응답 지시]
${task}
한국어로 답하세요. 너무 길게 말하지 말고 1~3문장으로 답하세요.
시민의 성격과 직업에 맞는 자연스러운 표현을 사용하세요.
대화 중에 보드 상태를 직접 바꾸거나 규칙을 임의로 만들었다고 주장하지 마세요.
`;

    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: {
        temperature: 0.85,
        maxOutputTokens: 220
      }
    });

    const reply = cleanString(result.text, 700);
    if (!reply) return res.status(502).json({ error: "시민의 답변이 비어 있습니다." });
    if (contentViolation(reply)) return res.status(200).json({ moderated: true, source: "citizen", error: "시민의 부적절한 표현을 블라인드 처리했습니다." });

    return res.status(200).json({ reply });
  } catch (error) {
    console.error("gomoku-chat error:", error);
    return res.status(500).json({ error: "시민 대화 처리 중 오류가 발생했습니다." });
  }
}
