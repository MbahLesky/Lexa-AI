import { splitMessage } from "./telegram.js";
import { extractImages } from "./images.js";

// Lexa on WhatsApp, through the WhatsApp Business Cloud API (same Meta app and webhook as Messenger).

export function whatsappApi(token, phoneNumberId, { version = "v24.0", fetchImpl = fetch } = {}) {
  return async function send(body) {
    const res = await fetchImpl(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(`WhatsApp send failed: ${res.status} ${data.error?.message || ""}`);
    return data;
  };
}

export function makeWhatsAppHandler({ send, history, answer, maxChars = 2000, limited = () => false, handoffLink, ownerNumber = "", baseUrl = "https://ai.iamlespa.com" }) {
  const seen = new Set();

  const reply = async (to, text) => {
    for (const part of splitMessage(text, 4000)) {
      await send({ to, type: "text", text: { body: part, preview_url: false } });
    }
  };

  return async function handle(body) {
    if (body?.object !== "whatsapp_business_account") return { handled: 0 };
    let handled = 0;
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        for (const st of value.statuses || []) {
          if (st.status === "failed") console.error(`WhatsApp delivery failed to +${st.recipient_id}: ${(st.errors || []).map((e) => `${e.code} ${e.title} ${e.error_data?.details || ""}`).join("; ")}`);
          else console.log(`WhatsApp status: ${st.status} to +${st.recipient_id}`);
        }
        const names = Object.fromEntries((value.contacts || []).map((c) => [c.wa_id, c.profile?.name]));
        for (const msg of value.messages || []) {
          const from = msg.from;
          if (!from || seen.has(msg.id)) continue;
          seen.add(msg.id);
          if (seen.size > 2000) seen.delete(seen.values().next().value);
          send({ status: "read", message_id: msg.id }).catch(() => {});
          // Lespa's own business number receives lead alerts here; Lexa does not chat with it.
          if (ownerNumber && from === ownerNumber) continue;

          if (limited(`wa:${from}`)) {
            await reply(from, "You're sending messages quickly. Please wait a minute and try again.");
            continue;
          }
          const text = msg.type === "text" ? (msg.text?.body || "").trim() : "";
          if (!text) {
            await reply(from, "I can only read text messages for now. Please type your question.");
            handled++;
            continue;
          }
          const name = names[from];
          const extraSystem =
            `This conversation is on WhatsApp, not the website. The visitor's WhatsApp number is +${from}` +
            (name ? ` and their WhatsApp name is ${name}` : "") +
            `; you can use that number as their contact when saving a lead. ` +
            `If they want to talk to Lespa personally, give them Lespa's business WhatsApp: ${handoffLink}. ` +
            `Keep replies short and use plain text; *single asterisks* make bold on WhatsApp.`;
          const key = `wa:${from}`;
          const messages = [...history.get(key), { role: "user", content: text.slice(0, maxChars) }];
          const answerText = await answer(messages, extraSystem);
          history.set(key, [...messages, { role: "assistant", content: answerText }]);
          const { text: replyText, images } = extractImages(answerText, baseUrl);
          if (replyText) await reply(from, replyText);
          for (const img of images) {
            await send({ to: from, type: "image", image: { link: img.url, caption: `${img.alt}\n${img.page}` } }).catch((e) => console.error("WhatsApp image failed:", e.message));
          }
          handled++;
        }
      }
    }
    return { handled };
  };
}
