require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const ALLOWED_MODELS = new Set([
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b"
]);

function normalizeMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return null;
  }

  const clean = [];
  for (const m of messages.slice(-16)) {
    if (!m || typeof m !== "object") continue;
    const role =
      m.role === "system" || m.role === "assistant" || m.role === "user"
        ? m.role
        : "user";
    const content = typeof m.content === "string" ? m.content.trim() : "";
    if (content) {
      clean.push({ role, content: content.slice(0, 4000) });
    }
  }
  return clean.length > 0 ? clean : null;
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    hasKey: Boolean(process.env.GROQ_API_KEY),
    allowedModels: Array.from(ALLOWED_MODELS)
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    const apiKey = (process.env.GROQ_API_KEY || "").trim();
    if (!apiKey) {
      return res
        .status(500)
        .json({ error: "Sunucuda GROQ_API_KEY tanımlı değil." });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const messages = normalizeMessages(body.messages);
    if (!messages) {
      return res
        .status(400)
        .json({ error: "Geçerli bir messages dizisi gerekli." });
    }

    const safeModel =
      typeof body.model === "string" && ALLOWED_MODELS.has(body.model)
        ? body.model
        : "openai/gpt-oss-20b";

    const rawTemp = Number(body.temperature);
    const safeTemp = Number.isFinite(rawTemp)
      ? Math.min(1.4, Math.max(0.2, +rawTemp.toFixed(2)))
      : 0.7;

    const rawMaxTokens = Number(body.max_tokens);
    const safeMaxTokens = Number.isFinite(rawMaxTokens)
      ? Math.min(400, Math.max(64, Math.floor(rawMaxTokens)))
      : 220;

    const groqRes = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: safeModel,
          temperature: safeTemp,
          max_tokens: safeMaxTokens,
          messages
        })
      }
    );

    const rawText = await groqRes.text();
    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch (_) {
      parsed = null;
    }

    if (!groqRes.ok) {
      const apiErr =
        parsed?.error?.message ||
        parsed?.error ||
        rawText.slice(0, 240) ||
        `Groq HTTP ${groqRes.status}`;
      return res.status(groqRes.status).json({ error: String(apiErr) });
    }

    const content =
      parsed?.choices?.[0]?.message?.content?.trim() || "(Boş yanıt)";

    return res.json({
      content,
      model: parsed?.model || safeModel
    });
  } catch (err) {
    return res
      .status(500)
      .json({ error: err?.message || "Bilinmeyen sunucu hatası." });
  }
});

// Express hata yakalayıcı (HTML/pattern yerine JSON döner)
app.use((err, _req, res, _next) => {
  res
    .status(err?.status || 500)
    .json({ error: err?.message || "İstek işlenirken hata oluştu." });
});

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`AI Sohbet Odası çalışıyor: http://localhost:${PORT}`);
  });
}

module.exports = app;
