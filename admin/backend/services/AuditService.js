import crypto from "crypto";
import AuditLog from "../models/AuditLog.js";

const stableStringify = (value) => {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
    .join(",")}}`;
};

class AuditService {
  constructor(model = AuditLog) {
    this.model = model;
  }

  async log(entry) {
    const prev = await this.model.findOne().sort({ createdAt: -1 }).lean();
    const prevHash = prev?.hash || "";
    const payload = {
      type: entry.type || entry.action,
      action: entry.action,
      actorId: entry.actorId || null,
      actorRole: entry.actorRole || null,
      resourceType: entry.resourceType || null,
      resourceId: entry.resourceId || null,
      reason: entry.reason || null,
      payload: entry.payload || null,
      at: new Date().toISOString(),
    };
    const hash = crypto
      .createHash("sha256")
      .update(`${prevHash}|${stableStringify(payload)}`)
      .digest("hex");
    return this.model.create({
      type: entry.type || entry.action,
      ...entry,
      prevHash,
      hash,
      at: new Date(),
    });
  }
}

export default AuditService;
