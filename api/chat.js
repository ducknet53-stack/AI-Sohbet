const ALLOWED_MODELS = new Set([
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b"
]);

function normalizeMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const clean = [];
  for (const m of messages.slice(-12)) {
    if (!m || typeof m !== "object") continue;
    const role =
      m.role === "system" || m.role === "assistant" || m.role === "user"
        ? m.role
        : "user";
    const content = typeof m.content === "string" ? m.content.trim() : "";
    if (content) clean.push({ role, content: content.slice(0, 2000) });
  }
  return clean.length > 0 ? clean : null;
}

function sanitizeModelOutput(text) {
  if (typeof text !== "string") return "";
  return text
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, "")
    .replace(/<\/?tool_call[^>]*>/gi, "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Sadece POST destekleniyor." });
  }

  try {
    const apiKey = (process.env.GROQ_API_KEY || "").trim();
    if (!apiKey) {
      return res.status(500).json({ error: "GROQ_API_KEY eksik." });
    }

    const body =
      typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const messages = normalizeMessages(body.messages);
    if (!messages) {
      return res
        .status(400)
        .json({ error: "Geçerli messages dizisi gerekli." });
    }

    const safeModel = ALLOWED_MODELS.has(body.model)
      ? body.model
      : "openai/gpt-oss-20b";

    const rawTemp = Number(body.temperature);
    const safeTemp = Number.isFinite(rawTemp)
      ? Math.min(1.4, Math.max(0.2, +rawTemp.toFixed(2)))
      : 0.7;

    const rawMaxTokens = Number(body.max_tokens);
    const safeMaxTokens = Number.isFinite(rawMaxTokens)
      ? Math.min(600, Math.max(240, Math.floor(rawMaxTokens)))
      : 320;

    const payload = {
      model: safeModel,
      temperature: safeTemp,
      max_tokens: safeMaxTokens,
      tool_choice: "none",
      messages
    };

    if (safeModel.startsWith("openai/gpt-oss-")) {
      payload.reasoning_effort = "low";
    }

    const groqRes = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(payload)
      }
    );

    const rawText = await groqRes.text();
    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch (_) {}

    if (!groqRes.ok) {
      return res.status(groqRes.status).json({
        error:
          parsed?.error?.message ||
          rawText.slice(0, 240) ||
          `Groq HTTP ${groqRes.status}`
      });
    }

    const msg = parsed?.choices?.[0]?.message || {};
    const rawContent =
      (typeof msg.content === "string" ? msg.content.trim() : "") ||
      (typeof msg.reasoning === "string" ? msg.reasoning.trim() : "");

    const cleaned = sanitizeModelOutput(rawContent);
    const content = cleaned || rawContent || "(Yanıt alınamadı)";

    return res
      .status(200)
      .json({ content, model: parsed?.model || safeModel });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Sunucu hatası." });
  }
};
