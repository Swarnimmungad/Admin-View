const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
const VISION_MODEL = process.env.OLLAMA_VISION_MODEL || "llava";
const TEXT_MODEL = process.env.OLLAMA_TEXT_MODEL || "llama3";

export async function ollamaVision(prompt, imageBase64, timeoutMs = 30000) {
  if (!prompt || !imageBase64) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: VISION_MODEL,
        prompt,
        images: [imageBase64],
        stream: false,
        options: {
          temperature: 0.1,
          num_predict: 300,
        },
      }),
    });
    clearTimeout(timer);

    if (!response.ok) return null;
    const payload = await response.json();
    return payload?.response || null;
  } catch {
    return null;
  }
}

export async function ollamaText(prompt, timeoutMs = 20000) {
  if (!prompt) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: TEXT_MODEL,
        prompt,
        stream: false,
        options: {
          temperature: 0.2,
          num_predict: 800,
        },
      }),
    });
    clearTimeout(timer);

    if (!response.ok) return null;
    const payload = await response.json();
    return payload?.response || null;
  } catch {
    return null;
  }
}

export async function isOllamaAvailable() {
  try {
    const response = await fetch(`${OLLAMA_BASE_URL}/api/tags`, {
      method: "GET",
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function parseOllamaJson(raw) {
  if (!raw || typeof raw !== "string") return null;

  try {
    const cleaned = raw
      .replace(/^```json\s*/im, "")
      .replace(/^```\s*/im, "")
      .replace(/```\s*$/im, "")
      .trim();
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}
