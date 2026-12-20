import { test } from "node:test";
import assert from "node:assert/strict";
import { rm, readFile } from "node:fs/promises";
import { reply } from "../chat.js";
import { makeLeadSaver } from "../leads.js";
import { createApp } from "../server.js";
import { config } from "../config.js";
import { kindLabel as kindLabelFor } from "../lead-email.js";

// A fake Claude client that returns scripted responses, so tests cost nothing.
function fakeClient(responses) {
  const calls = [];
  return {
    calls,
    messages: {
      create: async (params) => {
        calls.push(structuredClone(params));
        return responses.shift();
      },
    },
  };
}
const text = (t) => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });

test("returns Claude's text reply", async () => {
  const client = fakeClient([text("Lespa designs brands and builds apps.")]);
  const out = await reply({ client, model: "m", system: "s", messages: [{ role: "user", content: "hi" }], saveLead: async () => {} });
  assert.equal(out.text, "Lespa designs brands and builds apps.");
  assert.equal(client.calls[0].tools[0].name, "save_lead");
  assert.equal(client.calls[0].system[0].cache_control.type, "ephemeral");
});

test("runs save_lead and sends the result back", async () => {
  const input = { name: "Ada", contact: "ada@example.com", kind: "project", need: "Logo", budget: "", timeline: "" };
  const client = fakeClient([
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "save_lead", input }] },
    text("Thanks Ada, Lespa will be in touch."),
  ]);
  const saved = [];
  const out = await reply({ client, model: "m", system: "s", messages: [{ role: "user", content: "I need a logo" }], saveLead: async (l) => (saved.push(l), l) });
  assert.deepEqual(saved, [input]);
  assert.equal(out.text, "Thanks Ada, Lespa will be in touch.");
  const second = client.calls[1].messages;
  assert.equal(second.at(-1).content[0].type, "tool_result");
  assert.equal(second.at(-1).content[0].tool_use_id, "t1");
});

test("refusal falls back to a safe message", async () => {
  const client = fakeClient([{ stop_reason: "refusal", content: [] }]);
  const out = await reply({ client, model: "m", system: "s", messages: [{ role: "user", content: "x" }], saveLead: async () => {} });
  assert.match(out.text, /wa\.me/);
});

test("lead saver writes JSON lines", async () => {
  const file = "./data/test-leads.jsonl";
  await rm(file, { force: true });
  await makeLeadSaver({ leadsFile: file, webhookUrl: "", channel: "website" })({ name: "Bo" });
  const line = JSON.parse((await readFile(file, "utf8")).trim());
  assert.equal(line.name, "Bo");
  assert.equal(line.channel, "website");
  await rm(file, { force: true });
});

test("HTTP: validates input, allows only known origins, serves page", async () => {
  const client = fakeClient([text("Hello!")]);
  const server = createApp({ client, cfg: { ...config, leadsFile: "./data/test2.jsonl" } }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  try {
    let r = await fetch(`${base}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(r.status, 400);
    r = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://iamlespa.com" },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("access-control-allow-origin"), "https://iamlespa.com");
    assert.equal((await r.json()).reply, "Hello!");
    r = await fetch(`${base}/api/health`, { headers: { origin: "https://evil.example" } });
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    const page = await (await fetch(`${base}/ai`)).text();
    assert.match(page, /Meet <span>Lexa<\/span>/);
    
  } finally {
    server.close();
  }
});

test("Gemini provider: text reply and save_lead round trip", async () => {
  const { geminiReply } = await import("../gemini.js");
  const input = { name: "Ada", contact: "ada@example.com", kind: "project", need: "App", budget: "", timeline: "" };
  const calls = [];
  const responses = [
    { functionCalls: [{ id: "c1", name: "save_lead", args: input }], candidates: [{ content: { role: "model", parts: [{ functionCall: { id: "c1", name: "save_lead", args: input } }] } }] },
    { functionCalls: undefined, text: "Thanks Ada!" },
  ];
  const client = { models: { generateContent: async (p) => (calls.push(structuredClone(p)), responses.shift()) } };
  const saved = [];
  const out = await geminiReply({ client, model: "g", system: "s", messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }, { role: "user", content: "I need an app" }], saveLead: async (l) => (saved.push(l), l) });
  assert.equal(out.text, "Thanks Ada!");
  assert.deepEqual(saved, [input]);
  assert.equal(calls[0].contents[1].role, "model");
  assert.equal(calls[0].config.systemInstruction, "s");
  assert.equal(calls[1].contents.at(-1).parts[0].functionResponse.name, "save_lead");
});

test("emails a lead through Resend when configured", async () => {
  const { emailLead } = await import("../leads.js");
  const sent = [];
  const fetchImpl = async (url, init) => (sent.push({ url, init }), { ok: true });
  const lead = { name: "Ada", contact: "ada@example.com", kind: "project", need: "Logo", budget: "", timeline: "", channel: "website", received_at: "now" };
  assert.equal(await emailLead(lead, { apiKey: "", to: "x@y.z", from: "f", fetchImpl }), false);
  assert.equal(await emailLead(lead, { apiKey: "k", to: "x@y.z", from: "f", fetchImpl }), true);
  const body = JSON.parse(sent[0].init.body);
  assert.equal(sent[0].url, "https://api.resend.com/emails");
  assert.deepEqual(body.to, ["x@y.z"]);
  assert.equal(body.reply_to, "ada@example.com");
  assert.match(body.text, /Need: Logo/);
  assert.match(body.html, /New lead: Ada/);
  assert.match(body.html, /mailto:ada@example.com/);
  const { renderLeadHtml } = await import("../lead-email.js");
  const html = renderLeadHtml({ ...lead, name: "<b>x</b>", contact: "+237 6 79 69 26 26" });
  assert.ok(!html.includes("<b>x</b>"));
  assert.match(html, /wa\.me\/237679692626/);
});

test("Telegram: webhook checks the secret, answers, and remembers the chat", async () => {
  const { webhookSecret } = await import("../telegram.js");
  const sent = [];
  const api = async (method, body) => (sent.push({ method, body }), method === "getMe" ? { username: "LexaBot" } : true);
  const client = fakeClient([text("Hello from Lexa"), text("Second answer")]);
  const app = createApp({ cfg: { ...config, provider: "claude", telegramBotToken: "123:abc", telegramApi: api, leadsFile: "./data/test-tg.jsonl" }, client });
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  const post = (body, secret) =>
    fetch(`${base}/api/telegram/webhook`, { method: "POST", headers: { "content-type": "application/json", ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}) }, body: JSON.stringify(body) });
  const update = (t) => ({ message: { chat: { id: 42, type: "private" }, from: { first_name: "Ada", username: "ada" }, text: t } });
  try {
    assert.equal((await post(update("hi"), "wrong")).status, 401);
    const secret = webhookSecret("123:abc");
    assert.equal((await post(update("/start"), secret)).status, 200);
    assert.match(sent.find((s) => s.method === "sendMessage").body.text, /I'm Lexa/);
    await post(update("What do you do?"), secret);
    await post(update("And prices?"), secret);
    const replies = sent.filter((s) => s.method === "sendMessage").map((s) => s.body.text);
    assert.deepEqual(replies.slice(-2), ["Hello from Lexa", "Second answer"]);
    assert.equal(client.calls[1].messages.length, 3); // remembers the earlier turn
    assert.match(client.calls[0].system[0].text, /Telegram username is @ada/);
    const setup = await (await fetch(`${base}/api/telegram/setup`)).json();
    assert.equal(setup.bot, "@LexaBot");
    assert.equal(sent.find((s) => s.method === "setWebhook").body.secret_token, secret);
  } finally {
    server.close();
  }
});

test("Telegram: long replies are split under the limit", async () => {
  const { splitMessage } = await import("../telegram.js");
  const parts = splitMessage("word ".repeat(2000), 4000);
  assert.ok(parts.length >= 3 && parts.every((p) => p.length <= 4000));
});

test("Meta: verifies webhook, checks signature, replies, and goes quiet after a human reply", async () => {
  const { createHmac } = await import("node:crypto");
  const sent = [];
  let n = 0;
  const send = async (body) => (sent.push(body), body.message ? { message_id: `bot-${++n}` } : {});
  const client = fakeClient([text("Hi from Lexa on Messenger"), text("IG answer")]);
  const meta = { pageToken: "pt", appSecret: "shh", verifyToken: "vt", send };
  const app = createApp({ cfg: { ...config, provider: "claude", meta, leadsFile: "./data/test-meta.jsonl" }, client });
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  const post = (obj, secret = "shh") => {
    const raw = JSON.stringify(obj);
    const sig = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
    return fetch(`${base}/api/meta/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig }, body: raw });
  };
  const msg = (object, user, mid, t) => ({ object, entry: [{ messaging: [{ sender: { id: user }, recipient: { id: "page" }, message: { mid, text: t } }] }] });
  try {
    const v = await fetch(`${base}/api/meta/webhook?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=123`);
    assert.equal(await v.text(), "123");
    assert.equal((await fetch(`${base}/api/meta/webhook?hub.mode=subscribe&hub.verify_token=no&hub.challenge=1`)).status, 403);
    assert.equal((await post(msg("page", "u1", "m1", "hi"), "wrong")).status, 401);

    await post(msg("page", "u1", "m1", "hi"));
    await post(msg("page", "u1", "m1", "hi")); // duplicate delivery is ignored
    const texts = () => sent.filter((b) => b.message).map((b) => b.message.text);
    assert.deepEqual(texts(), ["Hi from Lexa on Messenger"]);
    assert.match(client.calls[0].system[0].text, /Facebook Messenger/);

    // Lespa replies personally (an echo Lexa did not send): Lexa stays quiet for u1.
    await post({ object: "page", entry: [{ messaging: [{ sender: { id: "page" }, recipient: { id: "u1" }, message: { mid: "human-1", is_echo: true, text: "Lespa here" } }] }] });
    await post(msg("page", "u1", "m2", "thanks"));
    assert.equal(texts().length, 1);

    await post(msg("instagram", "u2", "m3", "price?"));
    assert.deepEqual(texts().slice(-1), ["IG answer"]);
    assert.match(client.calls[1].system[0].text, /Instagram/);
  } finally {
    server.close();
  }
});

test("WhatsApp: answers a text, marks it read, and knows the sender's number", async () => {
  const { createHmac } = await import("node:crypto");
  const sent = [];
  const send = async (body) => (sent.push(body), {});
  const client = fakeClient([text("Hello from Lexa on WhatsApp")]);
  const cfg = { ...config, provider: "claude", meta: { appSecret: "shh", verifyToken: "vt" }, whatsapp: { token: "t", phoneNumberId: "1", send, handoffLink: "https://wa.me/237679682626" }, leadsFile: "./data/test-wa.jsonl" };
  const server = createApp({ cfg, client }).listen(0);
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { contacts: [{ wa_id: "237600000000", profile: { name: "Ada" } }], messages: [{ id: "wamid.1", from: "237600000000", type: "text", text: { body: "Hi" } }] } }] }] });
  const sig = "sha256=" + createHmac("sha256", "shh").update(raw).digest("hex");
  try {
    const r = await fetch(`http://localhost:${server.address().port}/api/meta/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig }, body: raw });
    assert.equal(r.status, 200);
    assert.ok(sent.some((b) => b.status === "read" && b.message_id === "wamid.1"));
    const out = sent.find((b) => b.type === "text");
    assert.equal(out.to, "237600000000");
    assert.equal(out.text.body, "Hello from Lexa on WhatsApp");
    assert.match(client.calls[0].system[0].text, /\+237600000000/);
    assert.match(client.calls[0].system[0].text, /wa\.me\/237679682626/);
  } finally {
    server.close();
  }
});

test("whatsappLead sends Lespa a template alert with clean parameters", async () => {
  const { whatsappLead, LEAD_TEMPLATE_NAME } = await import("../leads.js");
  const sent = [];
  const ok = await whatsappLead(
    { name: "Ada\nBello", kind: "project", need: "A logo", contact: "ada@example.com", budget: "", timeline: "2 weeks", channel: "website" },
    { send: async (b) => sent.push(b), to: "237679682626" },
  );
  assert.equal(ok, true);
  assert.equal(sent[0].to, "237679682626");
  assert.equal(sent[0].template.name, LEAD_TEMPLATE_NAME);
  const texts = sent[0].template.components[0].parameters.map((p) => p.text);
  assert.deepEqual(texts, ["the website", "Ada Bello", kindLabelFor("project"), "A logo", "ada@example.com", "-", "2 weeks"]);
  assert.equal(await whatsappLead({}, { send: null, to: "1" }), false);
});

test("Lexa does not chat with Lespa's own alert number on WhatsApp", async () => {
  const { makeWhatsAppHandler } = await import("../whatsapp.js");
  const sent = [];
  let asked = 0;
  const handle = makeWhatsAppHandler({
    send: async (b) => sent.push(b), history: { get: () => [], set: () => {} },
    answer: async () => { asked++; return "hi"; }, ownerNumber: "237679682626", handoffLink: "x",
  });
  await handle({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [{ id: "w9", from: "237679682626", type: "text", text: { body: "ok" } }] } }] }] });
  assert.equal(asked, 0);
  assert.ok(sent.every((b) => b.status === "read"));
});

test("extractImages turns picture tags into URLs and drops unknown ones", async () => {
  const { extractImages, IMAGES } = await import("../images.js");
  const id = IMAGES[0].id;
  const out = extractImages(`Here is the work.\n[img:${id}]\n[img:nope-99]`, "https://ai.iamlespa.com");
  assert.equal(out.text, "Here is the work.");
  assert.equal(out.images.length, 1);
  assert.ok(out.images[0].url.startsWith("https://ai.iamlespa.com/work/"));
  assert.ok(!IMAGES.some((i) => /moniilog|yisi/i.test(i.src)));
});

test("WhatsApp sends pictures as image messages", async () => {
  const { makeWhatsAppHandler } = await import("../whatsapp.js");
  const { IMAGES } = await import("../images.js");
  const sent = [];
  const handle = makeWhatsAppHandler({
    send: async (b) => { sent.push(b); return {}; }, history: { get: () => [], set: () => {} },
    answer: async () => `Sure.\n[img:${IMAGES[0].id}]`, handoffLink: "x",
  });
  await handle({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [{ id: "w10", from: "237600000001", type: "text", text: { body: "show me" } }] } }] }] });
  const img = sent.find((b) => b.type === "image");
  assert.ok(img && img.image.link.endsWith(".jpg"));
});
