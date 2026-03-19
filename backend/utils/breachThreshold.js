import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const MODEL_CONFIG_PATH = join(__dirname, "..", "ml_model_server", "artifacts", "model_config.json");
const DEFAULT_THRESHOLD = Number.parseFloat(process.env.ITS_THRESHOLD || "0.7");

let cachedThreshold = null;

export function getBreachThreshold() {
  if (cachedThreshold !== null) return cachedThreshold;

  try {
    const raw = readFileSync(MODEL_CONFIG_PATH, "utf-8");
    const config = JSON.parse(raw);
    const threshold = Number.parseFloat(
      String(config?.breach_threshold ?? config?.threshold ?? DEFAULT_THRESHOLD)
    );
    cachedThreshold = Number.isFinite(threshold) ? threshold : DEFAULT_THRESHOLD;
    return cachedThreshold;
  } catch {
    cachedThreshold = DEFAULT_THRESHOLD;
    return cachedThreshold;
  }
}
