import crypto from "crypto";

class SecurityKeyService {
  constructor() {
    if (!global.__adminViewSecurityKeyStore) {
      global.__adminViewSecurityKeyStore = new Map();
    }
    this.sessionKeys = global.__adminViewSecurityKeyStore;
    this.defaultTtlMs = Number(process.env.SECURITY_KEY_TTL_MS || 5 * 60 * 1000);
  }

  issueSessionKey({ employeeId, deviceId, policy = "monitoring_active", ttlMs }) {
    const now = Date.now();
    const effectiveTtl = Number(ttlMs || this.defaultTtlMs);
    const expiresAt = new Date(now + effectiveTtl);
    const sessionKey = crypto.randomBytes(32).toString("base64");
    const keyId = crypto.randomUUID();
    const mapKey = `${employeeId}:${deviceId || "unknown"}`;
    this.sessionKeys.set(mapKey, {
      keyId,
      sessionKey,
      policy,
      createdAt: new Date(now),
      expiresAt,
    });
    return {
      keyId,
      sessionKey,
      expiresAt,
      policy,
    };
  }

  revokeSessionKey({ employeeId, deviceId }) {
    const mapKey = `${employeeId}:${deviceId || "unknown"}`;
    this.sessionKeys.delete(mapKey);
  }

  revokeAllForEmployee(employeeId) {
    const prefix = `${employeeId}:`;
    Array.from(this.sessionKeys.keys()).forEach((key) => {
      if (key.startsWith(prefix)) this.sessionKeys.delete(key);
    });
  }

  getActiveSessionKey({ employeeId, deviceId }) {
    const mapKey = `${employeeId}:${deviceId || "unknown"}`;
    const found = this.sessionKeys.get(mapKey);
    if (!found) return null;
    if (found.expiresAt.getTime() <= Date.now()) {
      this.sessionKeys.delete(mapKey);
      return null;
    }
    return found;
  }
}

export default SecurityKeyService;
