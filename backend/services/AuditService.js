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
  async log(entry) {
    const prev = await AuditLog.findOne().sort({ createdAt: -1 }).lean();
    const prevHash = prev?.hashChain?.currentHash || "";
    const payload = {
      actionType: entry.actionType,
      actorUserId: entry.actorUserId || null,
      actorRole: entry.actorRole || null,
      targetType: entry.targetType,
      targetId: entry.targetId || null,
      ts: new Date().toISOString(),
      metadata: entry.metadata || null,
    };
    const currentHash = crypto
      .createHash("sha256")
      .update(`${prevHash}|${stableStringify(payload)}`)
      .digest("hex");

    return AuditLog.create({
      ...entry,
      hashChain: { prevHash, currentHash },
      ts: new Date(),
    });
  }
}

export default AuditService;
