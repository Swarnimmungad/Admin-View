import { Kafka, logLevel } from "kafkajs";
import Event from "../models/Event.js";
import EvidenceArtifact from "../models/EvidenceArtifact.js";
import ScoringService from "./ScoringService.js";
import CaseService from "./CaseService.js";
import EvidenceStorageService from "./EvidenceStorageService.js";
import ConfigService from "./ConfigService.js";
import AuditService from "./AuditService.js";
import AdminInngestWorkflowService from "./AdminInngestWorkflowService.js";

class KafkaIngestService {
  constructor() {
    this.brokers = (process.env.KAFKA_BROKERS || "")
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean);
    this.topic = process.env.ADMIN_KAFKA_TOPIC || "admin-activity-events";
    this.groupId = process.env.ADMIN_KAFKA_GROUP_ID || "admin-activity-consumer";
    this.kafka = null;
    this.consumer = null;
    this.scoringService = new ScoringService();
    this.caseService = new CaseService();
    this.evidenceStorage = new EvidenceStorageService();
    this.configService = new ConfigService();
    this.auditService = new AuditService();
    this.workflowService = new AdminInngestWorkflowService();
  }

  async start() {
    if (this.consumer) return;
    if (this.brokers.length === 0) {
      throw new Error("KAFKA_BROKERS not configured");
    }

    this.kafka = new Kafka({
      clientId: "admin-backend-ingest",
      brokers: this.brokers,
      logLevel: logLevel.ERROR,
    });

    this.consumer = this.kafka.consumer({ groupId: this.groupId });
    await this.consumer.connect();
    await this.consumer.subscribe({ topic: this.topic, fromBeginning: false });

    await this.consumer.run({
      eachMessage: async ({ message }) => {
        try {
          const value = message.value?.toString();
          if (!value) return;
          const payload = JSON.parse(value);
          if (payload?.type === "event" && payload?.event) {
            const event = payload.event;
            event.itsScore = payload.itsScore;
            await Event.create(event);

            const cfg = await this.configService.getResolved({
              orgId: event.org_id,
              groupId: null,
              userId: event.user_id,
            });
            const risk = await this.scoringService.scoreEvent(event, cfg);
            const createdCase = await this.caseService.upsertCase({
              event,
              risk,
              config: cfg,
            });
            await this.workflowService.onRiskScoreUpdated({
              event,
              risk,
              createdCase,
            });

            if (createdCase) {
              await this.auditService.log({
                action: "case_created_or_updated",
                actorId: "system",
                actorRole: "system",
                resourceType: "case",
                resourceId: createdCase.caseId,
                payload: { score: risk.score, severity: createdCase.severity },
              });
            }
          }

          if (payload?.type === "terminal_policy_violation" && payload?.payload) {
            await this.workflowService.onTerminalViolation({
              eventId: payload.payload?.eventId,
              userId: payload.payload?.employeeId,
              sessionId: payload.payload?.sessionId,
              activeWindowTitle: payload.payload?.activeWindowTitle,
            });
          }

          if (payload?.type === "evidence_artifact" && payload?.artifact) {
            const artifact = payload.artifact;
            const saveResult = this.evidenceStorage.saveBase64(
              artifact.artifactId,
              artifact.data
            );
            await EvidenceArtifact.create({
              artifactId: artifact.artifactId,
              org_id: artifact.org_id || "default",
              user_id: artifact.employeeId,
              device_id: artifact.deviceId,
              event_id: artifact.eventId,
              storagePath: saveResult.storagePath,
              mimeType: artifact.mimeType,
              sizeBytes: saveResult.sizeBytes,
              redacted: true,
              ocr: artifact.ocr || {},
            });
            await this.auditService.log({
              action: "evidence_ingested",
              actorId: "system",
              actorRole: "system",
              resourceType: "evidence",
              resourceId: artifact.artifactId,
            });
          }
        } catch (error) {
          // ignore ingest errors
        }
      },
    });
  }
}

export default KafkaIngestService;
