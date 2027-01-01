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

app.post("/api/chat", async (req, res) => {
  try {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "Sunucuda GROQ_API_KEY tanımlı değil." });
    }

    const { model, temperature, max_tokens, messages } = req.body || {};

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Geçerli bir messages dizisi gerekli." });
    }

    const safeModel = ALLOWED_MODELS.has(model) ? model : "openai/gpt-oss-120b";
    const safeTemp = Math.min(1.4, Math.max(0.2, Number(temperature) || 0.7));
    const safeMaxTokens = Math.min(500, Math.max(50, Number(max_tokens) || 260));

    const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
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
    });

    if (!groqRes.ok) {
      const errText = await groqRes.text();
      return res.status(groqRes.status).json({
        error: `Groq HTTP ${groqRes.status}: ${errText.slice(0, 220)}`
      });
    }

    const data = await groqRes.json();
    const content = data.choices?.[0]?.message?.content?.trim() || "(Boş yanıt)";
    return res.json({ content, model: safeModel });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Bilinmeyen sunucu hatası." });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`AI Sohbet Odası çalışıyor: http://localhost:${PORT}`);
});
