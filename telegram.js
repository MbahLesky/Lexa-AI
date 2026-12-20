import { extractImages } from "./images.js";
import { createHash, timingSafeEqual } from "node:crypto";

// Lexa on Telegram. Telegram sends each message to our webhook; we answer with sendMessage.
// The webhook secret is derived from the bot token, so only TELEGRAM_BOT_TOKEN needs setting.

export function webhookSecret(token) {
  return createHash("sha256").update(`lexa-telegram:${token}`).digest("hex").slice(0, 48);
}

export function secretMatches(token, given) {
  if (!token || typeof given !== "string") return false;
  const a = Buffer.from(webhookSecret(token));
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function telegramApi(token, fetchImpl = fetch) {
  return async function call(method, body) {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(`Telegram ${method} failed: ${res.status} ${data.description || ""}`);
    return data.result;
  };
}

// Short-term memory per chat. Serverless instances are reused, so this keeps context for an
// ongoing conversation; it resets after an hour of silence or when the instance restarts.
export function makeHistory({ maxMessages = 20, ttlMs = 60 * 60 * 1000, now = Date.now } = {}) {
  const chats = new Map();
  return {
    get(chatId) {
      const entry = chats.get(chatId);
      if (!entry || now() - entry.at > ttlMs) return [];
      return entry.messages;
    },
    set(chatId, messages) {
      chats.set(chatId, { at: now(), messages: messages.slice(-maxMessages) });
      if (chats.size > 5000) chats.delete(chats.keys().next().value);
    },
    clear(chatId) {
      chats.delete(chatId);
    },
  };
}

// Shown on the bot's profile (max 120 characters).
export const TG_ABOUT =
  "Lespa's AI assistant. Ask about branding, websites, apps, prices and process. English & français.";

// Shown in an empty chat before the visitor taps Start (max 512 characters).
export const TG_DESCRIPTION =
  "Hi, I'm Lexa, the AI assistant of Lespa (Mbah Lesky), a graphic designer and software developer based in Cameroon.\n\n" +
  "I can tell you about Lespa's services (branding, logos, websites, web and mobile apps, UI/UX), prices, process and past work, and pass your project straight to Lespa.\n\n" +
  "Tap Start to begin. Vous pouvez aussi m'écrire en français.";

export const WELCOME =
  "Hi, I'm Lexa, Lespa's AI assistant. 👋\n\n" +
  "Ask me about Lespa's services, prices, process or past work, or tell me about your project and I'll pass it to Lespa.\n\n" +
  "Bonjour ! Vous pouvez aussi m'écrire en français.";

// Telegram's limit is 4096 characters per message.
export function splitMessage(text, limit = 4000) {
  const parts = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n", limit);
    if (cut < limit / 2) cut = rest.lastIndexOf(" ", limit);
    if (cut < limit / 2) cut = limit;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

// Handle one Telegram update. `answer` is (messages, extraSystem) => reply text.
export async function handleUpdate(update, { api, history, answer, maxChars = 2000, baseUrl = "https://ai.iamlespa.com" }) {
  const msg = update?.message;
  if (!msg || msg.chat?.type !== "private") return { handled: false };
  const chatId = msg.chat.id;
  const text = typeof msg.text === "string" ? msg.text.trim() : "";

  if (text === "/start" || text === "/reset") {
    history.clear(chatId);
    await api("sendMessage", { chat_id: chatId, text: WELCOME });
    return { handled: true, command: text };
  }
  if (!text) {
    await api("sendMessage", { chat_id: chatId, text: "I can only read text messages for now. Please type your question." });
    return { handled: true };
  }

  const user = msg.from || {};
  const who = [user.first_name, user.last_name].filter(Boolean).join(" ");
  const extraSystem =
    `This conversation is on Telegram, not the website.` +
    (who ? ` The visitor's Telegram name is ${who}.` : "") +
    (user.username ? ` Their Telegram username is @${user.username}; if they want Lespa to reply on Telegram, you can use "Telegram @${user.username}" as their contact.` : "");

  const messages = [...history.get(chatId), { role: "user", content: text.slice(0, maxChars) }];
  api("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
  const reply = await answer(messages, extraSystem);
  history.set(chatId, [...messages, { role: "assistant", content: reply }]);
  const { text: replyText, images } = extractImages(reply, baseUrl);
  for (const part of replyText ? splitMessage(replyText) : []) {
    await api("sendMessage", { chat_id: chatId, text: part, link_preview_options: { is_disabled: true } });
  }
  for (const img of images) {
    await api("sendPhoto", { chat_id: chatId, photo: img.url, caption: `${img.alt}\n${img.page}` }).catch((e) => console.error("Telegram photo failed:", e.message));
  }
  return { handled: true };
}
