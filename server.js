import express from "express";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFileSync } from "node:fs";
import { config } from "./config.js";
import { buildSystemPrompt } from "./prompt.js";
import { reply, createClient } from "./chat.js";
import { makeLeadSaver } from "./leads.js";
import { geminiReply, createGeminiClient } from "./gemini.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp({ cfg = config, client } = {}) {
  const useGemini = cfg.provider === "gemini";
  // Create the AI client on first use, so the server starts even before an API key is set.
  const getClient = () => (client ??= useGemini ? createGeminiClient() : createClient());
  const answer = useGemini ? geminiReply : reply;
  const model = useGemini ? cfg.geminiModel : cfg.model;
  const app = express();
  const system = buildSystemPrompt(cfg.assistantName);
  const saveLead = makeLeadSaver({ leadsFile: cfg.leadsFile, webhookUrl: cfg.leadWebhookUrl, channel: "website", email: cfg.leadEmail });

  app.set("trust proxy", true);
  app.use(express.json({ limit: "100kb" }));

  // Allow only Lespa's own websites to call the chat API from a browser.
  app.use("/api", (req, res, next) => {
    const origin = req.get("origin");
    if (origin && cfg.allowedOrigins.includes(origin)) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Vary", "Origin");
      res.set("Access-Control-Allow-Headers", "content-type");
      res.set("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  // Simple per-visitor rate limit so nobody can run up the AI bill.
  const hits = new Map();
  function rateLimited(ip) {
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
    recent.push(now);
    hits.set(ip, recent);
    return recent.length > cfg.requestsPerMinutePerIp;
  }

  app.get("/api/health", (_req, res) => res.json({ ok: true, name: cfg.assistantName }));

  app.post("/api/chat", async (req, res) => {
    if (rateLimited(req.ip)) return res.status(429).json({ error: "Too many messages. Please wait a minute." });

    const messages = req.body?.messages;
    const valid =
      Array.isArray(messages) &&
      messages.length > 0 &&
      messages.length <= cfg.maxMessagesPerConversation &&
      messages.every(
        (m) =>
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string" &&
          m.content.length > 0 &&
          m.content.length <= cfg.maxCharsPerMessage,
      ) &&
      messages[messages.length - 1].role === "user";
    if (!valid) return res.status(400).json({ error: "Invalid conversation." });

    try {
      const result = await answer({
        client: getClient(),
        model,
        system,
        messages: messages.map(({ role, content }) => ({ role, content })),
        saveLead,
      });
      res.json({ reply: result.text, leadSaved: Boolean(result.lead) });
    } catch (err) {
      console.error("Chat error:", err?.status, err?.message);
      res.status(502).json({ error: "The assistant is unavailable right now. Please message Lespa on WhatsApp: https://wa.me/237679682626" });
    }
  });

  // The chat widget and the assistant's own page (e.g. iamlespa.com/ai).
  const page = readFileSync(path.join(here, "public", "index.html"), "utf8").replaceAll("{{NAME}}", cfg.assistantName);
  const sendPage = (_req, res) => res.type("html").send(page);
  app.get(["/", "/ai"], sendPage);
  app.use(express.static(path.join(here, "public"), { index: false }));

  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createApp().listen(config.port, () =>
    console.log(`${config.assistantName} is listening on http://localhost:${config.port}`),
  );
}
