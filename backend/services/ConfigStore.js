import { defaultConfig } from "../config/defaultConfig.js";

const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);

const deepMerge = (base, override) => {
  const result = { ...base };
  if (!isObject(override)) return result;

  Object.keys(override).forEach((key) => {
    if (isObject(base[key]) && isObject(override[key])) {
      result[key] = deepMerge(base[key], override[key]);
    } else {
      result[key] = override[key];
    }
  });
  return result;
};

class ConfigStore {
  constructor() {
    this.config = {
      global: defaultConfig,
      org: {},
      group: {},
      user: {},
    };
  }

  update(scope, id, payload) {
    if (!payload) return;
    if (scope === "global") {
      this.config.global = deepMerge(this.config.global, payload);
      return;
    }
    if (!id) return;
    if (!this.config[scope]) this.config[scope] = {};
    this.config[scope][id] = deepMerge(this.config[scope][id] || {}, payload);
  }

  get({ orgId, groupId, userId } = {}) {
    let result = this.config.global;
    if (orgId && this.config.org[orgId]) {
      result = deepMerge(result, this.config.org[orgId]);
    }
    if (groupId && this.config.group[groupId]) {
      result = deepMerge(result, this.config.group[groupId]);
    }
    if (userId && this.config.user[userId]) {
      result = deepMerge(result, this.config.user[userId]);
    }
    return result;
  }
}

export default ConfigStore;
