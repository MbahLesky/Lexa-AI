# Lexa: Lespa's AI assistant

Lexa answers website visitors' questions about Lespa (projects, skills, services,
experience) and turns interested visitors into leads: quote requests, job offers
and call requests. WhatsApp comes next and reuses the same brain.

## How it works (the 6 building blocks)

| # | Block | File | What it does |
|---|-------|------|--------------|
| 1 | **Knowledge** | `knowledge/profile.md` | Everything Lexa knows about Lespa. Lexa answers only from this file. **Edit this to update Lexa.** |
| 2 | **Personality** | `prompt.js` | The "system prompt": Lexa's name, tone (formal yet friendly), goals (get Lespa hired), and rules (never invent prices, stay on topic). |
| 3 | **Brain** | `chat.js` / `gemini.js` | Sends the conversation plus knowledge to the AI and returns the answer. Claude (`claude-haiku-5-5`) by default, or Google Gemini with `AI_PROVIDER=gemini`. |
| 4 | **Tools** | `leads.js` | Gives Lexa one action, `save_lead`. When a visitor is ready to work with Lespa, Lexa saves their name, contact, need, budget and timeline. |
| 5 | **Backend** | `server.js` | A small Express server. It hides the API key, limits abuse (rate limit, message size, allowed websites) and serves the widget. |
| 6 | **Channel** | `public/widget.js` | The chat bubble. One `<script>` tag adds it to any website. `public/index.html` is Lexa's own page (`/ai`), built for search engines. |

A visitor's message flows like this:

```
visitor types → widget.js → POST /api/chat → server.js → Claude (+ knowledge + rules)
                                                   ↓ if Claude calls save_lead
                                          data/leads.jsonl (+ optional webhook)
visitor sees reply ← widget.js ← server.js ← Claude's answer
```

### Why these choices

- **Claude Haiku 5.5** costs $0.10 per million input tokens and $0.50 per million output
  tokens. The knowledge file is cached, so a typical chat costs a fraction of a cent.
  Switch to `claude-sonnet-5-5` with the `CLAUDE_MODEL` setting if you want smarter answers
  (about 20x the price).
- **Gemini option.** Set `AI_PROVIDER=gemini` and `GEMINI_API_KEY` (free key at
  https://aistudio.google.com). The free tier has a daily request cap (a few hundred per day
  on Flash-Lite at the time of writing) and Google may use free-tier conversations to improve
  its products. Paid Gemini removes both. Switching back is one setting.
- **Knowledge in the prompt, not a database.** Lespa's info is short enough to send whole
  on every message, which is simpler and more accurate than a search system (RAG).
- **No secrets in code.** The API key lives only in Hostinger's environment variables.

## Run it locally

```bash
cd assistant
npm install
export ANTHROPIC_API_KEY=sk-ant-...   # from https://platform.claude.com
npm start                             # open http://localhost:3000/ai
npm test                              # tests use a fake Claude, so they cost nothing
```

## Deploy on Hostinger (Unlimited Web Hosting supports Node.js)

1. Get an API key at https://platform.claude.com (Settings → API keys) and add a few dollars of credit.
2. In hPanel, add a Node.js app for the domain or a subdomain (for example `ai.iamlespa.com`),
   pointing at this repo's `assistant` folder, start command `npm start`.
3. Add the environment variables from `.env.example`.
4. Add the widget to the portfolio, just before `</body>`:
   ```html
   <script src="https://ai.iamlespa.com/widget.js" data-api="https://ai.iamlespa.com" defer></script>
   ```
5. Test it, then submit `https://…/ai` in Google Search Console so it gets indexed.

## Updating Lexa

- **New project, price or package:** edit `knowledge/profile.md` and redeploy.
- **Change tone or rules:** edit `prompt.js`.
- **See leads:** `data/leads.jsonl` on the server, or set `LEAD_WEBHOOK_URL` to get them
  sent to email or WhatsApp through Make, Zapier or n8n.

## Telegram

1. In Telegram, message @BotFather, send `/newbot`, and copy the token.
2. In Vercel (lexa-ai → Settings → Environment Variables) add `TELEGRAM_BOT_TOKEN` (Sensitive) and redeploy.
3. Open `https://ai.iamlespa.com/api/telegram/setup` once. It connects the bot to Lexa and replies with the bot's @name.

Lexa then answers private chats, remembers each conversation for an hour, and saves leads with channel `telegram`.

## Messenger and Instagram

1. Instagram: Professional account, linked to the Facebook Page, with Settings → Messages and story replies → Message controls → Connected tools → **Allow access to messages** on.
2. Meta app (developers.facebook.com) with the **Engage with customers on Messenger** use case, plus `instagram_basic` and `instagram_manage_messages`. Connect the Page and generate its token.
3. Vercel env vars (Sensitive): `META_PAGE_TOKEN`, `META_APP_SECRET` (App settings → Basic), `META_VERIFY_TOKEN` (any phrase). Redeploy.
4. Webhook: callback `https://ai.iamlespa.com/api/meta/webhook`, the same verify token, fields `messages` and `messaging_postbacks`. Do it for Messenger and for Instagram.

When Lespa replies to someone personally, Lexa stays quiet in that conversation for 12 hours.

## WhatsApp

Uses the WhatsApp Business Cloud API in the same Meta app. Add the WhatsApp use case, register the number, and set `WHATSAPP_TOKEN` (permanent System User token) and `WHATSAPP_PHONE_NUMBER_ID` in Vercel. In WhatsApp → Configuration, use the same webhook URL and verify token and subscribe to `messages`. People who want Lespa personally are sent to `WHATSAPP_HANDOFF_LINK` (default: the business number).

### WhatsApp lead alerts

Every new lead (from any channel) is also sent as a WhatsApp message from Lexa's number to
`LEAD_WHATSAPP_TO` (default: Lespa's business number). It uses the Meta template `lexa_new_lead`:
open `/api/whatsapp/template-setup` once to create it, then wait for Meta to approve it. The
WhatsApp Business Account needs a payment method, because Meta charges a small fee for
business-initiated template messages. Lexa does not chat with the alert number.
