import { GoogleGenAI } from "@google/genai";
import { saveLeadTool } from "./leads.js";

const FALLBACK_REPLY =
  "Sorry, I can't help with that one. You can reach Lespa directly on WhatsApp: https://wa.me/237679682626";

// Same job as chat.js, but using Google's Gemini instead of Claude.
export async function geminiReply({ client, model, system, messages, saveLead, maxToolRounds = 3 }) {
  const contents = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
  let lead = null;
  const config = {
    systemInstruction: system,
    tools: [{
      functionDeclarations: [{
        name: saveLeadTool.name,
        description: saveLeadTool.description,
        parametersJsonSchema: saveLeadTool.input_schema,
      }],
    }],
  };

  for (let round = 0; round <= maxToolRounds; round++) {
    const response = await client.models.generateContent({ model, contents, config });
    const calls = response.functionCalls || [];
    if (calls.length === 0) {
      const text = (response.text || "").trim();
      return { text: text || FALLBACK_REPLY, lead };
    }

    contents.push(response.candidates[0].content);
    const parts = [];
    for (const call of calls) {
      let result;
      if (call.name !== "save_lead") result = { error: "Unknown tool" };
      else {
        try {
          lead = await saveLead(call.args);
          result = { result: "Saved. Lespa has been notified." };
        } catch (err) {
          console.error("save_lead failed:", err);
          result = { error: "Could not save right now." };
        }
      }
      parts.push({ functionResponse: { id: call.id, name: call.name, response: result } });
    }
    contents.push({ role: "user", parts });
  }
  return { text: FALLBACK_REPLY, lead };
}

export function createGeminiClient() {
  // Reads GEMINI_API_KEY from the environment.
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
}
