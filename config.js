// All settings come from environment variables, so nothing secret lives in the code.
// Set them in Hostinger: Websites > (your site) > Node.js > Environment variables.
export const config = {
  assistantName: process.env.ASSISTANT_NAME || "Lexa",
  // Which AI powers Lexa: "claude" (default) or "gemini".
  provider: (process.env.AI_PROVIDER || "claude").toLowerCase(),
  // Claude Haiku 5.5: the cheapest current Claude model, ideal for a chat assistant.
  model: process.env.CLAUDE_MODEL || "claude-haiku-5-5",
  // Gemini model used when AI_PROVIDER=gemini. Flash-Lite has the most generous free tier.
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  port: Number(process.env.PORT) || 3000,
  // Websites allowed to embed the chat widget (comma separated).
  allowedOrigins: (process.env.ALLOWED_ORIGINS ||
    "https://iamlespa.com,https://www.iamlespa.com,https://ai.iamlespa.com,http://localhost:3000")
    .split(",").map((s) => s.trim()).filter(Boolean),
  // Optional: a URL that receives every new lead as JSON (e.g. a Make/Zapier/n8n webhook).
  leadWebhookUrl: process.env.LEAD_WEBHOOK_URL || "",
  // New leads are emailed here through Resend.
  leadEmail: {
    apiKey: process.env.RESEND_API_KEY || "",
    to: process.env.LEAD_EMAIL_TO || "",
    from: process.env.LEAD_EMAIL_FROM || "Lexa <onboarding@resend.dev>",
  },
  // On Vercel only /tmp is writable, and it is temporary: use LEAD_WEBHOOK_URL to keep leads.
  leadsFile: process.env.LEADS_FILE || (process.env.VERCEL ? "/tmp/leads.jsonl" : "./data/leads.jsonl"),
  // Telegram bot token from @BotFather. Leave empty to turn Telegram off.
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || "",
  // This server's public address, used to register the Telegram webhook.
  publicUrl: (process.env.PUBLIC_URL || "https://ai.iamlespa.com").replace(/\/$/, ""),
  // Facebook Messenger and Instagram, through one Meta app.
  meta: {
    pageToken: process.env.META_PAGE_TOKEN || "",
    appSecret: process.env.META_APP_SECRET || "",
    verifyToken: process.env.META_VERIFY_TOKEN || "",
    graphVersion: process.env.META_GRAPH_VERSION || "v24.0",
  },
  // WhatsApp Business Cloud API (Lexa's number). Uses the Meta app's secret and verify token.
  whatsapp: {
    token: process.env.WHATSAPP_TOKEN || "",
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || "",
    // Where Lexa sends people who want Lespa personally.
    handoffLink: process.env.WHATSAPP_HANDOFF_LINK || "https://wa.me/237679682626",
    // Lexa sends Lespa a WhatsApp alert here for every new lead (digits only). Set to "off" to stop.
    leadAlertTo: process.env.LEAD_WHATSAPP_TO || "237679682626",
    // The WhatsApp Business Account that owns Lexa's number (used to create the alert template).
    wabaId: process.env.WHATSAPP_WABA_ID || "4941595066069301",
  },
  // Abuse limits.
  maxMessagesPerConversation: 30,
  maxCharsPerMessage: 2000,
  requestsPerMinutePerIp: 12,
};
