import Config from "../models/Config.js";
import { defaultConfig } from "../config/defaultConfig.js";

const deepMerge = (base, override) => {
  if (!override) return base;
  if (Array.isArray(base) || Array.isArray(override)) {
    return Array.isArray(override) ? override : base;
  }
  if (typeof base !== "object" || typeof override !== "object") {
    return override;
  }
  const result = { ...base };
  Object.keys(override).forEach((key) => {
    result[key] = deepMerge(base[key], override[key]);
  });
  return result;
};

class ConfigService {
  async getResolved({ orgId, groupId, userId }) {
    const configs = await Config.find({
      $or: [
        { scope: "global", scopeId: "global" },
        { scope: "org", scopeId: orgId },
        { scope: "group", scopeId: groupId },
        { scope: "user", scopeId: userId },
      ],
    }).lean();

    const global = configs.find((c) => c.scope === "global");
    const org = configs.find((c) => c.scope === "org");
    const group = configs.find((c) => c.scope === "group");
    const user = configs.find((c) => c.scope === "user");

    return [defaultConfig, global?.config, org?.config, group?.config, user?.config]
      .filter(Boolean)
      .reduce((acc, cfg) => deepMerge(acc, cfg), {});
  }

  async upsert(scope, scopeId, config, updatedBy) {
    return Config.findOneAndUpdate(
      { scope, scopeId },
      { config, updatedBy },
      { upsert: true, new: true }
    );
  }
}

export default ConfigService;
