import { schedule } from "node-cron";
import Event from "../models/Event.js";
import EvidenceArtifact from "../models/EvidenceArtifact.js";
import { defaultConfig } from "../config/defaultConfig.js";

class RetentionService {
  constructor(configService) {
    this.configService = configService;
  }

  start() {
    schedule("0 3 * * *", async () => {
      try {
        const cfg = await this.configService.getResolved({
          orgId: "default",
          groupId: null,
          userId: null,
        });
        const retentionEvents =
          cfg?.privacy?.retention_days_events ||
          defaultConfig.privacy.retention_days_events;
        const retentionEvidence =
          cfg?.privacy?.retention_days_thumbnails ||
          defaultConfig.privacy.retention_days_thumbnails;

        const eventCutoff = new Date(
          Date.now() - retentionEvents * 24 * 60 * 60 * 1000
        );
        const evidenceCutoff = new Date(
          Date.now() - retentionEvidence * 24 * 60 * 60 * 1000
        );

        await Event.deleteMany({ ts: { $lt: eventCutoff } });
        await EvidenceArtifact.deleteMany({ createdAt: { $lt: evidenceCutoff } });
      } catch {
        // ignore retention failures
      }
    });
  }
}

export default RetentionService;
