// Example server-side dialogue adapter.
//
// Deploy this on your own server or cloud function; it is the ONLY place that
// holds a language-model API key. The client app never sees the key and only
// sends a compact, non-sensitive character summary.
//
// Run:
//   MODEL_API_KEY=... MODEL_BASE_URL=https://api.openai.com/v1 MODEL=gpt-4o-mini \
//     node server/dialogue.example.mjs
//
// Then point the app's "Dialogue server URL" setting at http://<host>:8787.

import http from "node:http";

const PORT = Number(process.env.PORT ?? 8787);
const BASE = (process.env.MODEL_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "");
const MODEL = process.env.MODEL ?? "gpt-4o-mini";
const KEY = process.env.MODEL_API_KEY ?? "";

function systemPrompt(character, context) {
  return [
    "You are a short, in-world character in a small settlement simulation.",
    "Reply with ONE short line of dialogue (1-2 sentences) that fits this character's situation.",
    `Character: ${character.name}, ${character.role} (education: ${character.education}).`,
    `Current action: ${character.action}, emotion: ${character.emotion}, cash: ${character.cash}.`,
    `Needs (0-100): ${JSON.stringify(character.needs)}.`,
    `Notices bad air: ${character.noticesBadAir}.`,
    context ? `Context: ${context}` : "",
    "Stay in character; do not give medical, financial, or real-world advice.",
  ]
    .filter(Boolean)
    .join("\n");
}

const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/dialogue") {
    try {
      let body = "";
      for await (const chunk of req) body += chunk;
      const { character, context, maxTokens } = JSON.parse(body);
      if (!KEY) throw new Error("MODEL_API_KEY is not configured on the server");

      const upstream = await fetch(`${BASE}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: Math.min(120, maxTokens ?? 80),
          messages: [
            { role: "system", content: systemPrompt(character, context) },
            { role: "user", content: "Say something." },
          ],
        }),
      });
      if (!upstream.ok) throw new Error(`upstream ${upstream.status}`);
      const data = await upstream.json();
      const text = data.choices?.[0]?.message?.content?.trim() ?? "";
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ text }));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: String(e) }));
    }
    return;
  }

  if (req.method === "POST" && req.url === "/api/scenario") {
    try {
      let body = "";
      for await (const chunk of req) body += chunk;
      const { text } = JSON.parse(body);
      if (!KEY) throw new Error("MODEL_API_KEY is not configured on the server");
      const upstream = await fetch(`${BASE}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 300,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                'You build simulation scenarios. Reply with ONLY a JSON object shaped exactly as {"config":{"seed":"<string>","population":<number|omit>,"factoryFilter":<boolean|omit>,"overrides":{"wageDaily":<number|omit>,"rentDaily":<number|omit>,"dailyEssentialExpense":<number|omit>,"factoryBaseEmission":<number|omit>,"factoryDailyRevenue":<number|omit>}},"goal":"<short goal>","note":"<what you changed>"}. Population 2..2000.',
            },
            { role: "user", content: text },
          ],
        }),
      });
      if (!upstream.ok) throw new Error(`upstream ${upstream.status}`);
      const data = await upstream.json();
      const content = data.choices?.[0]?.message?.content?.trim() ?? "";
      const parsed = JSON.parse(content);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(parsed));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: String(e) }));
    }
    return;
  }
  res.writeHead(404);
  res.end();
});

server.listen(PORT, () => console.log(`dialogue adapter listening on :${PORT}`));
