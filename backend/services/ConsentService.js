import Consent from "../models/Consent.js";

class ConsentService {
  async getConsent({ orgId, userId, deviceId }) {
    return Consent.findOne({ orgId, userId, deviceId });
  }

  hasScreenConsent(consent) {
    return Boolean(consent?.consentEnabled && consent?.scopes?.screenshots === true);
  }

  hasWebcamConsent(consent) {
    return Boolean(consent?.consentEnabled && consent?.scopes?.webcam === true);
  }

  hasAiAnalysisConsent(consent) {
    return this.hasScreenConsent(consent) && this.hasWebcamConsent(consent);
  }

  async upsertConsent({ orgId, userId, deviceId, policyVersion, scopes, enabled, updatedBy }) {
    const now = new Date();
    const update = {
      consentRequiredPolicyVersion: policyVersion,
      consentEnabled: enabled,
      scopes,
      lastUpdatedAt: now,
      updatedBy,
    };
    if (enabled) {
      update.enabledAt = now;
      update.disabledAt = null;
    } else {
      update.disabledAt = now;
    }
    return Consent.findOneAndUpdate(
      { orgId, userId, deviceId },
      { $set: update, $setOnInsert: { orgId, userId, deviceId } },
      { upsert: true, new: true }
    );
  }
}

export default ConsentService;
