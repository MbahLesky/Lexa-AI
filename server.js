import express from "express";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFileSync } from "node:fs";
import { config } from "./config.js";
import { buildSystemPrompt } from "./prompt.js";
import { reply, createClient } from "./chat.js";
import { makeLeadSaver, LEAD_TEMPLATE, whatsappLead } from "./leads.js";
import { extractImages } from "./images.js";
import { geminiReply, createGeminiClient } from "./gemini.js";
import { makeWhatsAppHandler, whatsappApi } from "./whatsapp.js";
import { makeMetaHandler, metaApi, signatureValid } from "./meta.js";
import { handleUpdate, makeHistory, secretMatches, telegramApi, webhookSecret, TG_ABOUT, TG_DESCRIPTION } from "./telegram.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp({ cfg = config, client } = {}) {
  const useGemini = cfg.provider === "gemini";
  // Create the AI client on first use, so the server starts even before an API key is set.
  const getClient = () => (client ??= useGemini ? createGeminiClient() : createClient());
  const answer = useGemini ? geminiReply : reply;
  const model = useGemini ? cfg.geminiModel : cfg.model;
  const app = express();
  const system = buildSystemPrompt(cfg.assistantName);
  // WhatsApp (Lexa's number). Also used to alert Lespa about new leads.
  const wa = cfg.whatsapp || {};
  const waSend = wa.token && wa.phoneNumberId ? (wa.send ?? whatsappApi(wa.token, wa.phoneNumberId, { version: cfg.meta?.graphVersion })) : null;
  const alertTo = /^\d{6,20}$/.test(String(wa.leadAlertTo || "")) ? String(wa.leadAlertTo) : "";
  const newSaver = (channel) =>
    makeLeadSaver({ leadsFile: cfg.leadsFile, webhookUrl: cfg.leadWebhookUrl, channel, email: cfg.leadEmail, whatsapp: { send: waSend, to: alertTo } });
  const saveLead = newSaver("website");

  app.set("trust proxy", true);
  // Keep the raw body too: Meta signs it, and the signature must be checked on the exact bytes.
  app.use(express.json({ limit: "100kb", verify: (req, _res, buf) => { req.rawBody = buf; } }));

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
      const { text, images } = extractImages(result.text, cfg.publicUrl);
      res.json({ reply: text, images, leadSaved: Boolean(result.lead) });
    } catch (err) {
      console.error("Chat error:", err?.status, err?.message);
      res.status(502).json({ error: "The assistant is unavailable right now. Please message Lespa on WhatsApp: https://wa.me/237679682626" });
    }
  });

  // Lexa on Telegram (needs TELEGRAM_BOT_TOKEN).
  const tgToken = cfg.telegramBotToken;
  const tgApi = tgToken ? (cfg.telegramApi ?? telegramApi(tgToken)) : null;
  const tgHistory = makeHistory();
  const tgSaveLead = newSaver("telegram");

  app.post("/api/telegram/webhook", async (req, res) => {
    if (!tgApi) return res.sendStatus(404);
    if (!secretMatches(tgToken, req.get("x-telegram-bot-api-secret-token"))) return res.sendStatus(401);
    const chatId = req.body?.message?.chat?.id;
    try {
      if (chatId && rateLimited(`tg:${chatId}`)) {
        await tgApi("sendMessage", { chat_id: chatId, text: "You're sending messages quickly. Please wait a minute and try again." });
      } else {
        await handleUpdate(req.body, {
          baseUrl: cfg.publicUrl,
          api: tgApi,
          history: tgHistory,
          maxChars: cfg.maxCharsPerMessage,
          answer: async (messages, extraSystem) => {
            const result = await answer({ client: getClient(), model, system: `${system}\n\n${extraSystem}`, messages, saveLead: tgSaveLead });
            return result.text;
          },
        });
      }
    } catch (err) {
      console.error("Telegram error:", err?.message);
      if (chatId) await tgApi("sendMessage", { chat_id: chatId, text: "Sorry, I'm unavailable right now. Please message Lespa on WhatsApp: https://wa.me/237679682626" }).catch(() => {});
    }
    // Always 200, so Telegram does not resend the same message.
    res.sendStatus(200);
  });

  // Points the bot at this server. Safe to call again: it only ever sets this fixed URL.
  app.get("/api/telegram/setup", async (req, res) => {
    if (!tgApi) return res.status(404).json({ ok: false, error: "TELEGRAM_BOT_TOKEN is not set." });
    if (rateLimited(`setup:${req.ip}`)) return res.sendStatus(429);
    try {
      const url = `${cfg.publicUrl}/api/telegram/webhook`;
      await tgApi("setWebhook", { url, secret_token: webhookSecret(tgToken), allowed_updates: ["message"], drop_pending_updates: true });
      await tgApi("setMyCommands", { commands: [{ command: "start", description: "Start over" }] });
      await tgApi("setMyDescription", { description: TG_DESCRIPTION }).catch(() => {});
      await tgApi("setMyShortDescription", { short_description: TG_ABOUT }).catch(() => {});
      const me = await tgApi("getMe", {});
      res.json({ ok: true, bot: `@${me.username}`, webhook: url });
    } catch (err) {
      console.error("Telegram setup failed:", err?.message);
      res.status(502).json({ ok: false, error: "Telegram setup failed. Check the bot token." });
    }
  });

  // Lexa on Facebook Messenger and Instagram (needs META_PAGE_TOKEN, META_APP_SECRET, META_VERIFY_TOKEN).
  const meta = cfg.meta || {};
  const metaSend = meta.pageToken ? (meta.send ?? metaApi(meta.pageToken, { version: meta.graphVersion })) : null;
  const metaSavers = {
    messenger: newSaver("messenger"),
    instagram: newSaver("instagram"),
  };
  const metaHandle = metaSend
    ? makeMetaHandler({
        baseUrl: cfg.publicUrl,
        send: metaSend,
        history: makeHistory(),
        maxChars: cfg.maxCharsPerMessage,
        limited: (key) => rateLimited(key),
        answer: async (channel, messages, extraSystem) => {
          const result = await answer({ client: getClient(), model, system: `${system}\n\n${extraSystem}`, messages, saveLead: metaSavers[channel] });
          return result.text;
        },
      })
    : null;

  // Lexa on WhatsApp (needs WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID; same webhook and app secret).
  const waSaveLead = newSaver("whatsapp");
  const waHandle = waSend
    ? makeWhatsAppHandler({
        baseUrl: cfg.publicUrl,
        send: waSend,
        history: makeHistory(),
        maxChars: cfg.maxCharsPerMessage,
        limited: (key) => rateLimited(key),
        handoffLink: wa.handoffLink,
        ownerNumber: alertTo,
        answer: async (messages, extraSystem) => {
          const result = await answer({ client: getClient(), model, system: `${system}\n\n${extraSystem}`, messages, saveLead: waSaveLead });
          return result.text;
        },
      })
    : null;

  // Meta calls this once to confirm the webhook belongs to us.
  app.get("/api/meta/webhook", (req, res) => {
    const ok = meta.verifyToken && req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === meta.verifyToken;
    console.log(`Meta webhook verification: ${ok ? "accepted" : "rejected (verify token does not match META_VERIFY_TOKEN)"}`);
    if (!ok) return res.sendStatus(403);
    res.type("text/plain").send(String(req.query["hub.challenge"] ?? ""));
  });

  app.post("/api/meta/webhook", async (req, res) => {
    if (!metaHandle && !waHandle) return res.sendStatus(404);
    const events = (req.body?.entry || []).reduce((n, e) => n + (e.messaging?.length || 0) + (e.changes?.length || 0), 0);
    if (!signatureValid(meta.appSecret, req.rawBody, req.get("x-hub-signature-256"))) {
      console.warn(`Meta webhook: bad signature (object=${req.body?.object}). Check META_APP_SECRET.`);
      return res.sendStatus(401);
    }
    console.log(`Meta webhook: object=${req.body?.object} events=${events}`);
    try {
      if (req.body?.object === "whatsapp_business_account") {
        if (waHandle) await waHandle(req.body);
      } else if (metaHandle) {
        await metaHandle(req.body);
      }
    } catch (err) {
      console.error("Meta error:", err?.message);
    }
    // Always 200, so Meta does not resend the same message.
    res.sendStatus(200);
  });

  // Subscribes the Page to this app's message events. Safe to call again.
  app.get("/api/meta/setup", async (req, res) => {
    if (!meta.pageToken) return res.status(404).json({ ok: false, error: "META_PAGE_TOKEN is not set." });
    if (rateLimited(`metasetup:${req.ip}`)) return res.sendStatus(429);
    const fields = "messages,messaging_postbacks,message_echoes";
    try {
      const r = await fetch(`https://graph.facebook.com/${meta.graphVersion || "v24.0"}/me/subscribed_apps?subscribed_fields=${fields}&access_token=${encodeURIComponent(meta.pageToken)}`, { method: "POST" });
      const data = await r.json();
      if (data.error) return res.status(502).json({ ok: false, error: data.error.message });
      res.json({ ok: Boolean(data.success), subscribed: fields.split(",") });
    } catch (err) {
      res.status(502).json({ ok: false, error: err.message });
    }
  });

  // WhatsApp setup check: number status, and make sure the WhatsApp account sends messages to this app.
  // Shows no secrets.
  app.get("/api/whatsapp/setup", async (req, res) => {
    if (!wa.token || !wa.phoneNumberId) return res.status(404).json({ ok: false, error: "WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID is not set." });
    if (rateLimited(`wasetup:${req.ip}`)) return res.sendStatus(429);
    const v = meta.graphVersion || "v24.0";
    const call = (path, init = {}) =>
      fetch(`https://graph.facebook.com/${v}/${path}`, { ...init, headers: { authorization: `Bearer ${wa.token}` } }).then((r) => r.json());
    const out = {};
    try {
      const num = await call(`${wa.phoneNumberId}?fields=display_phone_number,verified_name,name_status,code_verification_status,quality_rating,platform_type,status`);
      out.number = num.error ? { error: num.error.message } : num;
      const dbg = await call(`debug_token?input_token=${encodeURIComponent(wa.token)}`);
      const scopes = dbg.data?.granular_scopes || [];
      out.tokenScopes = scopes.map((s) => s.scope);
      out.tokenExpires = dbg.data?.expires_at === 0 ? "never" : dbg.data?.expires_at;
      const fromQuery = /^\d{6,20}$/.test(String(req.query.waba || "")) ? [String(req.query.waba)] : [];
      const wabas = [...new Set([...fromQuery, ...scopes.filter((s) => s.scope.startsWith("whatsapp_business")).flatMap((s) => s.target_ids || [])])];
      out.accounts = [];
      for (const id of wabas) {
        const sub = await call(`${id}/subscribed_apps`, { method: "POST" });
        const list = await call(`${id}/subscribed_apps`);
        out.accounts.push({ id, subscribed: Boolean(sub.success), error: sub.error?.message, apps: (list.data || []).map((a) => a.whatsapp_business_api_data?.name || a.name) });
      }
    } catch (err) {
      out.error = err.message;
    }
    res.json(out);
  });

  // Creates the WhatsApp lead-alert template (if missing) and shows whether Meta approved it. Shows no secrets.
  app.get("/api/whatsapp/template-setup", async (req, res) => {
    if (!wa.token) return res.status(404).json({ ok: false, error: "WHATSAPP_TOKEN is not set." });
    if (rateLimited(`watpl:${req.ip}`)) return res.sendStatus(429);
    const waba = /^\d{6,20}$/.test(String(req.query.waba || "")) ? String(req.query.waba) : wa.wabaId;
    if (!waba) return res.status(400).json({ ok: false, error: "Set WHATSAPP_WABA_ID or pass ?waba=ID." });
    const url = `https://graph.facebook.com/${meta.graphVersion || "v24.0"}/${waba}/message_templates`;
    const headers = { authorization: `Bearer ${wa.token}`, "content-type": "application/json" };
    try {
      const find = async () => (await (await fetch(`${url}?name=${LEAD_TEMPLATE.name}&fields=name,status,category,language,rejected_reason`, { headers })).json());
      let found = await find();
      if (found.error) return res.status(502).json({ ok: false, error: found.error.message });
      let created = false;
      if (!(found.data || []).length) {
        const made = await (await fetch(url, { method: "POST", headers, body: JSON.stringify(LEAD_TEMPLATE) })).json();
        if (made.error) return res.status(502).json({ ok: false, error: made.error.error_user_msg || made.error.message });
        created = true;
        found = await find();
      }
      res.json({ ok: true, created, alertTo: alertTo ? `+${alertTo}` : "off", templates: found.data || [] });
    } catch (err) {
      res.status(502).json({ ok: false, error: err.message });
    }
  });

  // Sends one sample lead alert to Lespa's alert number, to test delivery. Shows no secrets.
  app.get("/api/whatsapp/test-alert", async (req, res) => {
    if (!waSend || !alertTo) return res.status(404).json({ ok: false, error: "WhatsApp or LEAD_WHATSAPP_TO is not set." });
    if (rateLimited(`watest:${req.ip}`)) return res.sendStatus(429);
    try {
      await whatsappLead({ channel: "website", name: "Test lead", kind: "project", need: "This is a test alert from Lexa.", contact: "-", budget: "", timeline: "" }, { send: waSend, to: alertTo });
      res.json({ ok: true, sentTo: `+${alertTo}`, note: "Accepted by Meta. Delivery result appears in the logs as 'WhatsApp status'." });
    } catch (err) {
      res.status(502).json({ ok: false, error: err.message });
    }
  });

  // Health check for the Meta setup: is the Page token valid, and is the Page subscribed to this app?
  // Shows no secrets.
  app.get("/api/meta/status", async (req, res) => {
    if (rateLimited(`metastatus:${req.ip}`)) return res.sendStatus(429);
    const out = { pageToken: Boolean(meta.pageToken), appSecret: Boolean(meta.appSecret), verifyToken: Boolean(meta.verifyToken) };
    if (!meta.pageToken) return res.json(out);
    const graph = (path) =>
      fetch(`https://graph.facebook.com/${meta.graphVersion || "v24.0"}/${path}${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(meta.pageToken)}`).then((r) => r.json());
    try {
      const me = await graph("me?fields=id,name");
      if (me.error) out.tokenError = me.error.message;
      else out.page = me.name;
      const ig = await graph("me?fields=instagram_business_account{username}");
      out.instagram = ig.instagram_business_account?.username || (ig.error ? `error: ${ig.error.message}` : null);
      const subs = await graph("me/subscribed_apps");
      out.subscribedApps = (subs.data || []).map((a) => ({ name: a.name, fields: a.subscribed_fields }));
      if (subs.error) out.subscriptionError = subs.error.message;
    } catch (err) {
      out.error = err.message;
    }
    res.json(out);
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
