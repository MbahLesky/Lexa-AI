import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { renderLeadHtml, kindLabel } from "./lead-email.js";

// The tool Claude can call when a visitor wants to work with Lespa.
export const saveLeadTool = {
  name: "save_lead",
  description:
    "Save a potential client's or recruiter's details so Lespa can follow up. Call it once you know at least the visitor's name, a way to contact them, and what they need.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      name: { type: "string", description: "Visitor's name" },
      contact: { type: "string", description: "Email address or WhatsApp/phone number" },
      kind: {
        type: "string",
        enum: ["project", "job_offer", "call_request", "other"],
        description: "What the visitor wants",
      },
      need: { type: "string", description: "What they need, in one or two sentences" },
      budget: { type: "string", description: "Budget if given, otherwise empty" },
      timeline: { type: "string", description: "Timeline if given, otherwise empty" },
    },
    required: ["name", "contact", "kind", "need", "budget", "timeline"],
  },
};

// Email a new lead to Lespa through Resend (https://resend.com). Needs RESEND_API_KEY and LEAD_EMAIL_TO.
export async function emailLead(lead, { apiKey, to, from, fetchImpl = fetch }) {
  if (!apiKey || !to) return false;
  const lines = [
    `Name: ${lead.name}`,
    `Contact: ${lead.contact}`,
    `Wants: ${lead.kind}`,
    `Need: ${lead.need}`,
    `Budget: ${lead.budget || "-"}`,
    `Timeline: ${lead.timeline || "-"}`,
    `Channel: ${lead.channel}`,
    `Received: ${lead.received_at}`,
  ];
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `New lead from Lexa: ${lead.name} (${kindLabel(lead.kind)})`,
      html: renderLeadHtml(lead),
      text: lines.join("\n"),
      ...(lead.contact.includes("@") ? { reply_to: lead.contact } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Resend responded ${res.status}`);
  return true;
}

// WhatsApp alert template. Meta must approve it before it can be sent
// (create it with GET /api/whatsapp/template-setup). Variables: channel, name, wants, need, contact, budget, timeline.
export const LEAD_TEMPLATE_NAME = "lexa_new_lead";
export const LEAD_TEMPLATE = {
  name: LEAD_TEMPLATE_NAME,
  language: "en",
  category: "UTILITY",
  components: [
    {
      type: "BODY",
      text:
        "Lexa has a new lead for you from {{1}}.\n\nName: {{2}}\nWants: {{3}}\nNeed: {{4}}\nContact: {{5}}\nBudget: {{6}}\nTimeline: {{7}}\n\nThe full details are also in your email.",
      example: { body_text: [["the website", "Ada Bello", "a project", "A logo and brand identity for my bakery", "ada@example.com", "50,000 FCFA", "Two weeks"]] },
    },
  ],
};

// Template parameters cannot contain new lines, tabs or more than 4 spaces in a row, and cannot be empty.
const clean = (v, max = 300) => String(v || "-").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, max) || "-";

const CHANNEL_LABELS = { website: "the website", whatsapp: "WhatsApp", telegram: "Telegram", messenger: "Messenger", instagram: "Instagram" };

// Send Lespa a WhatsApp alert about a new lead, from Lexa's number to Lespa's business number.
export async function whatsappLead(lead, { send, to, template = LEAD_TEMPLATE_NAME, language = "en" } = {}) {
  if (!send || !to) return false;
  const params = [
    CHANNEL_LABELS[lead.channel] || lead.channel,
    lead.name,
    kindLabel(lead.kind),
    lead.need,
    lead.contact,
    lead.budget,
    lead.timeline,
  ].map((v) => ({ type: "text", text: clean(v) }));
  await send({
    to,
    type: "template",
    template: { name: template, language: { code: language }, components: [{ type: "body", parameters: params }] },
  });
  return true;
}

export function makeLeadSaver({ leadsFile, webhookUrl, channel, email = {}, whatsapp = {} }) {
  return async function saveLead(input) {
    const lead = { ...input, channel, received_at: new Date().toISOString() };
    await mkdir(path.dirname(leadsFile), { recursive: true });
    await appendFile(leadsFile, JSON.stringify(lead) + "\n");
    console.log("NEW LEAD:", JSON.stringify(lead));
    try {
      await emailLead(lead, email);
    } catch (err) {
      console.error("Lead email failed (lead is still logged):", err.message);
    }
    try {
      await whatsappLead(lead, whatsapp);
    } catch (err) {
      console.error("Lead WhatsApp alert failed (lead is still logged):", err.message);
    }
    if (webhookUrl) {
      try {
        await fetch(webhookUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(lead),
        });
      } catch (err) {
        console.error("Lead webhook failed (lead is still saved to file):", err.message);
      }
    }
    return lead;
  };
}
