import { extractImages } from "./images.js";
import { createHmac, timingSafeEqual } from "node:crypto";
import { splitMessage } from "./telegram.js";

// Lexa on Facebook Messenger and Instagram DMs, through one Meta app and one Page token.

export function signatureValid(appSecret, rawBody, header) {
  if (!appSecret || !rawBody || typeof header !== "string" || !header.startsWith("sha256=")) return false;
  const expected = Buffer.from("sha256=" + createHmac("sha256", appSecret).update(rawBody).digest("hex"));
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function metaApi(token, { version = "v24.0", fetchImpl = fetch } = {}) {
  return async function send(body) {
    const res = await fetchImpl(`https://graph.facebook.com/${version}/me/messages?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(`Meta send failed: ${res.status} ${data.error?.message || ""}`);
    return data;
  };
}

// Remembers recent ids in a bounded set.
function recentSet(max = 2000) {
  const set = new Set();
  return {
    has: (v) => set.has(v),
    add(v) {
      set.add(v);
      if (set.size > max) set.delete(set.values().next().value);
    },
  };
}

// When Lespa replies to someone personally (from the Page inbox or the Instagram app),
// Lexa stays quiet in that conversation for a while, so the two never talk over each other.
export function makePause({ ms = 12 * 60 * 60 * 1000, now = Date.now } = {}) {
  const until = new Map();
  return {
    pause(userId) {
      until.set(userId, now() + ms);
      if (until.size > 5000) until.delete(until.keys().next().value);
    },
    isPaused: (userId) => (until.get(userId) || 0) > now(),
  };
}

const LIMITS = { messenger: 2000, instagram: 1000 };

export function makeMetaHandler({ send, history, answer, pause = makePause(), maxChars = 2000, limited = () => false, baseUrl = "https://ai.iamlespa.com" }) {
  const seen = recentSet();
  const ours = recentSet();

  async function reply(channel, userId, text) {
    for (const part of splitMessage(text, LIMITS[channel] - 50)) {
      const out = await send({ recipient: { id: userId }, messaging_type: "RESPONSE", message: { text: part } });
      if (out?.message_id) ours.add(out.message_id);
    }
  }

  return async function handle(body) {
    const channel = body?.object === "instagram" ? "instagram" : body?.object === "page" ? "messenger" : null;
    if (!channel) return { handled: 0 };
    let handled = 0;
    for (const entry of body.entry || []) {
      for (const event of entry.messaging || []) {
        const msg = event.message;
        if (!msg) continue;

        if (msg.is_echo) {
          // An echo we did not send means Lespa answered personally.
          if (msg.mid && !ours.has(msg.mid)) pause.pause(event.recipient?.id);
          continue;
        }

        const userId = event.sender?.id;
        if (!userId || (msg.mid && seen.has(msg.mid))) continue;
        if (msg.mid) seen.add(msg.mid);
        if (pause.isPaused(userId)) continue;

        const key = `${channel}:${userId}`;
        if (limited(key)) {
          await reply(channel, userId, "You're sending messages quickly. Please wait a minute and try again.");
          continue;
        }
        const text = typeof msg.text === "string" ? msg.text.trim() : "";
        if (!text) {
          await reply(channel, userId, "I can only read text messages for now. Please type your question.");
          handled++;
          continue;
        }
        const where = channel === "instagram" ? "Instagram direct messages" : "Facebook Messenger";
        const extraSystem =
          `This conversation is on ${where}, not the website. You cannot see the visitor's email or phone number, ` +
          `so ask for one before saving a lead. Keep replies short and use plain text without Markdown.`;
        const messages = [...history.get(key), { role: "user", content: text.slice(0, maxChars) }];
        if (channel === "messenger") send({ recipient: { id: userId }, sender_action: "typing_on" }).catch(() => {});
        const answerText = await answer(channel, messages, extraSystem);
        history.set(key, [...messages, { role: "assistant", content: answerText }]);
        const { text: replyText, images } = extractImages(answerText, baseUrl);
        if (replyText) await reply(channel, userId, replyText);
        for (const img of images) {
          try {
            const out = await send({ recipient: { id: userId }, messaging_type: "RESPONSE", message: { attachment: { type: "image", payload: { url: img.url, is_reusable: true } } } });
            if (out?.message_id) ours.add(out.message_id);
          } catch (e) {
            console.error(`${channel} image failed:`, e.message);
          }
        }
        handled++;
      }
    }
    return { handled };
  };
}
