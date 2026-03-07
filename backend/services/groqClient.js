import Groq from "groq-sdk";
import { ollamaText } from "./ollamaClient.js";

const groqClient = process.env.GROQ_API_KEY
  ? new Groq({ apiKey: process.env.GROQ_API_KEY })
  : null;

const GROQ_MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

export async function groqChat(messages, maxTokens = 1000) {
  if (groqClient) {
    try {
      const response = await groqClient.chat.completions.create({
        model: GROQ_MODEL,
        messages,
        max_tokens: maxTokens,
        temperature: 0.3,
      });
      return response?.choices?.[0]?.message?.content || null;
    } catch {
      // fall through to local model fallback
    }
  }

  const fallbackPrompt =
    messages.map((message) => `${message.role.toUpperCase()}: ${message.content}`).join("\n\n") +
    "\n\nASSISTANT:";
  return ollamaText(fallbackPrompt);
}

export async function groqComplete(systemPrompt, userPrompt, maxTokens = 800) {
  return groqChat(
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    maxTokens
  );
}
