import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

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

export function makeLeadSaver({ leadsFile, webhookUrl, channel }) {
  return async function saveLead(input) {
    const lead = { ...input, channel, received_at: new Date().toISOString() };
    await mkdir(path.dirname(leadsFile), { recursive: true });
    await appendFile(leadsFile, JSON.stringify(lead) + "\n");
    console.log("NEW LEAD:", JSON.stringify(lead));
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
