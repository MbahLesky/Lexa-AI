import Anthropic from "@anthropic-ai/sdk";
import { saveLeadTool } from "./leads.js";

const FALLBACK_REPLY =
  "Sorry, I can't help with that one. You can reach Lespa directly on WhatsApp: https://wa.me/237679682626";

// One visitor turn: send the conversation to Claude, run save_lead if Claude asks,
// and return the assistant's reply text. `client` is injectable for tests.
export async function reply({ client, model, system, messages, saveLead, maxToolRounds = 3 }) {
  const convo = [...messages];
  for (let round = 0; round <= maxToolRounds; round++) {
    const response = await client.messages.create({
      model,
      max_tokens: 1024,
      // The knowledge + rules prefix is the same for every visitor, so cache it.
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      // Low effort keeps answers fast and cheap; this is chat, not hard reasoning.
      output_config: { effort: "low" },
      tools: [saveLeadTool],
      messages: convo,
    });

    if (response.stop_reason === "refusal") return { text: FALLBACK_REPLY, lead: null };

    const toolUses = response.content.filter((b) => b.type === "tool_use");
    if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
      const text = response.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return { text: text || FALLBACK_REPLY, lead: convo.lead ?? null };
    }

    // Claude wants to save a lead: run it and send back the result.
    convo.push({ role: "assistant", content: response.content });
    const results = [];
    for (const use of toolUses) {
      if (use.name !== "save_lead") {
        results.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: "Unknown tool" });
        continue;
      }
      try {
        convo.lead = await saveLead(use.input);
        results.push({ type: "tool_result", tool_use_id: use.id, content: "Saved. Lespa has been notified." });
      } catch (err) {
        console.error("save_lead failed:", err);
        results.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: "Could not save right now." });
      }
    }
    convo.push({ role: "user", content: results });
  }
  return { text: FALLBACK_REPLY, lead: convo.lead ?? null };
}

export function createClient() {
  // Reads ANTHROPIC_API_KEY from the environment.
  return new Anthropic();
}

export { Anthropic };
