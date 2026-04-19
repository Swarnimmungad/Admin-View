import mongoose from "mongoose";
import { Kafka, logLevel } from "kafkajs";
import Event from "../models/Event.js";
import EvidenceArtifact from "../models/EvidenceArtifact.js";
import ITSScore from "../models/ITSScore.js";
import SystemAlert from "../models/SystemAlerts.js";
import AdminUser from "../models/AdminUser.js";
import ScoringService from "./ScoringService.js";
import CaseService from "./CaseService.js";
import EvidenceStorageService from "./EvidenceStorageService.js";
import ConfigService from "./ConfigService.js";
import AuditService from "./AuditService.js";
import AdminInngestWorkflowService from "./AdminInngestWorkflowService.js";
import { inngest } from "../inngest/functions.js";
import guardModeService from "./guardModeService.js";
import { checkSustainedBreach } from "./guardModeMonitor.js";

const BREACH_THRESHOLD = Number(process.env.BREACH_THRESHOLD || 0.7);
const RISK_SCORE_COOLDOWN_MS = 30_000;

class KafkaIngestService {
  constructor() {
    this.brokers = (process.env.KAFKA_BROKERS || "localhost:9092")
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean);
    this.topic = process.env.ADMIN_KAFKA_TOPIC || "admin-activity-events";
    this.securityTopic =
      process.env.AGENT_TELEMETRY_TOPIC || "employee.security.events";
    this.itsScoresTopic = process.env.KAFKA_ITS_SCORES_TOPIC || "its.scores";
    this.groupId = process.env.ADMIN_KAFKA_GROUP_ID || "admin-activity-consumer";
    this.kafka = null;
    this.consumer = null;
    this.scoringService = new ScoringService();
    this.caseService = new CaseService();
    this.evidenceStorage = new EvidenceStorageService();
    this.configService = new ConfigService();
    this.auditService = new AuditService();
    this.workflowService = new AdminInngestWorkflowService();
    this.employeeDB = null;
    this.employeeModel = null;
    this.cooldowns = new Map();
    this.guardModeCooldowns = new Map();
  }

  async resolveAlertRecipient() {
    const admin = await AdminUser.findOne({
      email: { $exists: true, $ne: null },
      status: "active",
    })
      .sort({ createdAt: 1 })
      .select("email")
      .lean();
    return admin?.email || "";
  }

  async sendSensitiveFileEmail({
    recipient,
    employee,
    sessionId,
    fileName,
    operation,
    matchedKeyword,
    suspiciousReasons = [],
  }) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey || !recipient) return false;

    const verb = operation === "closed" ? "closed" : "opened";
    const reasonText =
      suspiciousReasons.length > 0
        ? suspiciousReasons.map((item) => String(item).replace(/_/g, " ")).join(", ")
        : "sensitive file monitoring rule";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from:
          process.env.RESEND_FROM_EMAIL || "AdminView <onboarding@resend.dev>",
        to: [recipient],
        subject: `[Admin View] Sensitive file ${verb} — ${employee?.name || employee?.employeeId || "Employee"}`,
        html: `
          <html>
            <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827;">
              <h2 style="margin-bottom: 12px;">Sensitive file ${verb}</h2>
              <p><strong>Employee:</strong> ${employee?.name || employee?.employeeId || "Unknown"} (${employee?.employeeId || "unknown"})</p>
              <p><strong>Session:</strong> ${sessionId || "unknown"}</p>
              <p><strong>File:</strong> ${fileName || "unknown"}</p>
              <p><strong>Matched rule:</strong> ${matchedKeyword || "manual sensitive watchlist"}</p>
              <p><strong>Reason:</strong> ${reasonText}</p>
            </body>
          </html>
        `,
      }),
    });
    return response.ok;
  }

  async handleFileActivityEvent({ employee, payload, eventType, sessionId }) {
    const fileName = payload?.file_name || payload?.fileName || "unknown";
    const operation = payload?.operation || eventType.replace("file_", "");
    const sensitiveMatch = Boolean(payload?.sensitive_match);
    const suspiciousActivity = Boolean(payload?.suspicious_activity);
    const matchedKeyword = payload?.matched_keyword || "";
    const suspiciousReasons = Array.isArray(payload?.suspicious_reasons)
      ? payload.suspicious_reasons
      : [];

    if (suspiciousActivity && operation !== "closed") {
      await SystemAlert.create({
        alertId: `file-${employee?.employeeId || "unknown"}-${sessionId || "none"}-${payload?.path_hash || fileName}-${operation}-${Date.now()}`,
        severity: sensitiveMatch ? "high" : "medium",
        category: "suspicious-activity",
        employeeId: employee?.employeeId || "unknown",
        workspaceId: employee?.workspaceId || undefined,
        employeeName: employee?.name || employee?.employeeId || "Unknown Employee",
        department: employee?.department || "",
        sessionId: sessionId || "",
        title: sensitiveMatch
          ? "Sensitive file activity detected"
          : "Suspicious file activity detected",
        description: `${employee?.name || employee?.employeeId || "Employee"} ${operation} ${fileName}`,
        triggerData: {
          confidence: sensitiveMatch ? 0.9 : 0.65,
          riskFactors: suspiciousReasons,
        },
        detectedAt: new Date(),
        source: "desktop-agent",
      }).catch(() => null);
    }

    if (!sensitiveMatch || !["opened", "closed"].includes(operation)) {
      return;
    }

    const cfg = await this.configService.getResolved({
      orgId: employee?.orgId || "default",
      groupId: employee?.department || null,
      userId: employee?.employeeId || null,
    });
    const shouldEmail =
      operation === "opened"
        ? cfg?.file_monitoring?.email_on_sensitive_open !== false
        : cfg?.file_monitoring?.email_on_sensitive_close !== false;
    if (!shouldEmail) return;

    const recipient = await this.resolveAlertRecipient();
    await this.sendSensitiveFileEmail({
      recipient,
      employee,
      sessionId,
      fileName,
      operation,
      matchedKeyword,
      suspiciousReasons,
    });
  }

  async ensureEmployeeModel() {
    if (this.employeeModel && this.employeeDB?.readyState === 1) {
      return this.employeeModel;
    }

    if (!this.employeeDB || this.employeeDB.readyState !== 1) {
      const connectionString =
        process.env.EMPLOYEE_MONGODB_URI ||
        "mongodb://localhost:27017/adminview_employee";
      this.employeeDB = await mongoose.createConnection(connectionString).asPromise();
    }

    if (this.employeeDB.models.EmployeeKafkaMirror) {
      this.employeeModel = this.employeeDB.models.EmployeeKafkaMirror;
      return this.employeeModel;
    }

    const employeeSchema = new mongoose.Schema({}, { strict: false, collection: "employees" });
    this.employeeModel = this.employeeDB.model(
      "EmployeeKafkaMirror",
      employeeSchema,
      "employees",
    );
    return this.employeeModel;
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

    const admin = this.kafka.admin();
    await admin.connect();
    try {
      await admin.createTopics({
        waitForLeaders: true,
        topics: [
          { topic: "behavioral.events", numPartitions: 1, replicationFactor: 1 },
          { topic: this.itsScoresTopic, numPartitions: 1, replicationFactor: 1 },
        ],
      });
    } catch (error) {
      const message = error?.message || "";
      if (
        !message.includes("Topic creation errors") &&
        !message.includes("TopicAlreadyExists")
      ) {
        throw error;
      }
    }
    await admin.disconnect();

    this.consumer = this.kafka.consumer({ groupId: this.groupId });
    await this.consumer.connect();
    await this.consumer.subscribe({ topic: this.topic, fromBeginning: false });
    if (this.securityTopic !== this.topic) {
      await this.consumer.subscribe({
        topic: this.securityTopic,
        fromBeginning: false,
      });
    }
    if (![this.topic, this.securityTopic].includes(this.itsScoresTopic)) {
      await this.consumer.subscribe({
        topic: this.itsScoresTopic,
        fromBeginning: false,
      });
    }

    await this.consumer.run({
      eachMessage: async ({ topic, message }) => {
        try {
          const value = message.value?.toString();
          if (!value) return;
          const payload = JSON.parse(value);

          if (topic === this.itsScoresTopic) {
            await this.handleITSScoreMessage(payload);
            return;
          }

          await this.handleLegacyMessage(payload);
        } catch (error) {
          console.error("[Admin Kafka Consumer] Error:", error.message);
        }
      },
    });

    console.log(`[Admin] Kafka consumer started - listening on ${this.itsScoresTopic}`);
  }

  async handleITSScoreMessage(payload) {
    const {
      eventId,
      employeeId,
      employeeName,
      sessionId = "",
      its_score,
      itsScoreRaw = null,
      itsScoreFinal = null,
      phoneBoost = 0,
      headPoseBoost = {},
      headPoseData = {},
      collusionBoost = 0,
      zeroDayBoost = 0,
      zeroDayResult = {},
      dnaBoost = 0,
      dnaResult = {},
      browserExfilBoost = 0,
      browserExfilData = {},
      keystrokeDNA = {},
      breach,
      timestamp,
      features = {},
    } = payload || {};

    if (!employeeId || typeof its_score !== "number") {
      return;
    }

    await ITSScore.create({
      eventId,
      employeeId,
      sessionId,
      its_score,
      itsScoreRaw,
      itsScoreFinal: itsScoreFinal ?? its_score,
      phoneBoost,
      headPoseBoost,
      headPoseData,
      collusionBoost,
      zeroDayBoost,
      zeroDayResult,
      dnaBoost,
      dnaResult,
      browserExfilBoost,
      browserExfilData,
      keystrokeDNA,
      breach: Boolean(breach),
      features,
      timestamp: timestamp ? new Date(timestamp) : new Date(),
    });

    if (Number(phoneBoost || 0) > 0) {
      try {
        await mongoose.connection.db.collection("phoneDetectionLogs").insertOne({
          employeeId,
          employeeName: employeeName || employeeId,
          sessionId,
          timestamp: timestamp ? new Date(timestamp) : new Date(),
          riskLabel: Number(phoneBoost || 0) >= 0.2 ? "PHONE_DETECTED" : "PHONE_SIGNAL",
          confidenceScore: Number(features?.screen_risk_score || 0),
          phoneBoost: Number(phoneBoost || 0),
      headBoost: Number(headPoseBoost?.total || 0),
      headPoseData,
        });
      } catch (error) {
        console.error("[Admin Kafka] Failed to log phoneDetectionLogs entry:", error.message);
      }
    }

    const EmployeeModel = await this.ensureEmployeeModel();
    const employee = await EmployeeModel.findOne({ employeeId }).lean();
    const workspaceId = employee?.workspaceId?.toString?.() || "unknown";

    const riskLevel =
      its_score >= 0.85 ? "critical" : its_score >= BREACH_THRESHOLD ? "high" : its_score >= 0.3 ? "medium" : "low";

    const historyEntry = {
      score: its_score,
      timestamp: timestamp ? new Date(timestamp) : new Date(),
      factors: [],
    };

    await EmployeeModel.updateOne(
      { employeeId },
      {
        $set: {
          "itsScore.current": itsScoreFinal ?? its_score,
          riskLevel,
          lastActivity: new Date(),
        },
        $push: {
          "itsScore.history": {
            $each: [historyEntry],
            $slice: -100,
          },
        },
      },
    );

    const updatedEmployee = await EmployeeModel.findOne({ employeeId })
      .select({ itsScore: 1, workspaceId: 1 })
      .lean();
    const history = updatedEmployee?.itsScore?.history || [];
    const average =
      history.length > 0
        ? history.reduce((sum, item) => sum + Number(item?.score || 0), 0) / history.length
        : (itsScoreFinal ?? its_score);
    await EmployeeModel.updateOne(
      { employeeId },
      {
        $set: {
          "itsScore.average": Number(average.toFixed(4)),
        },
      },
    );

    if (Boolean(breach) || (itsScoreFinal ?? its_score) >= BREACH_THRESHOLD) {
      await inngest.send({
        name: "admin/threat.detected",
        data: {
          employeeId: String(employeeId),
          sessionId,
          itsScore: itsScoreFinal ?? its_score,
          triggeredBy: "system",
          workspaceId,
          timestamp: timestamp || new Date().toISOString(),
        },
      });
    if (String(browserExfilData?.exfilRisk || "").toUpperCase() === "HIGH") {
      await inngest.send({
        name: "admin/browser-exfil.detected",
        data: {
          employeeId: String(employeeId),
          employeeName: String(employeeName || employee?.name || employeeId),
          detectedDomains: Array.isArray(browserExfilData?.detectedDomains) ? browserExfilData.detectedDomains : [],
          uploadRateKbps: Number(browserExfilData?.uploadRateKbps || 0),
          sessionId: String(sessionId || ""),
          timestamp: timestamp || new Date().toISOString(),
        },
      });
    }

    }

    try {
      const guardConfig = await guardModeService.getConfig();
      if (guardConfig?.isCurrentlyActive) {
        const sustained = await checkSustainedBreach(String(employeeId), String(sessionId || ""));
        if (sustained) {
          const cooldownKey = `guard_breach_${employeeId}_${sessionId || "none"}`;
          const lastSentAt = this.guardModeCooldowns.get(cooldownKey) || 0;
          if (Date.now() - lastSentAt >= 60000) {
            this.guardModeCooldowns.set(cooldownKey, Date.now());
            await inngest.send({
              name: "admin/guard-mode.sustained-breach",
              data: {
                employeeId: String(employeeId),
                sessionId: String(sessionId || ""),
                itsScore: itsScoreFinal ?? its_score,
                timestamp: timestamp || new Date().toISOString(),
              },
            });
          }
        }
      }
    } catch (error) {
      console.error("[GuardMode] sustained breach check failed:", error.message);
    }

    const cooldownKey = `rsu_${employeeId}`;
    const lastSentAt = this.cooldowns.get(cooldownKey) || 0;
    if (Date.now() - lastSentAt >= RISK_SCORE_COOLDOWN_MS) {
      this.cooldowns.set(cooldownKey, Date.now());
      await inngest.send({
        name: "risk.score.updated",
        data: {
          employeeId,
          its_score,
          breach: Boolean(breach),
          sessionId,
          timestamp: timestamp || new Date().toISOString(),
        },
      });
    }
  }

  async handleLegacyMessage(payload) {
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
      return;
    }

    if (payload?.type === "terminal_policy_violation" && payload?.payload) {
      await this.workflowService.onTerminalViolation({
        eventId: payload.payload?.eventId,
        userId: payload.payload?.employeeId,
        sessionId: payload.payload?.sessionId,
        activeWindowTitle: payload.payload?.activeWindowTitle,
      });
      return;
    }

    if (payload?.type === "evidence_artifact" && payload?.artifact) {
      const artifact = payload.artifact;
      const saveResult = this.evidenceStorage.saveBase64(
        artifact.artifactId,
        artifact.data,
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
      return;
    }

    if (payload?.type === "agent_telemetry" && Array.isArray(payload?.events)) {
      const EmployeeModel = await this.ensureEmployeeModel();
      const employee = await EmployeeModel.findOne({
        employeeId: payload.employeeId || "unknown",
      })
        .select("employeeId name workspaceId department orgId")
        .lean();

      for (const eventItem of payload.events) {
        const processName =
          eventItem?.payload?.process_name ||
          eventItem?.payload?.process ||
          "";
        const commandPreview = eventItem?.payload?.command_preview || "";
        const matchedRules = Array.isArray(eventItem?.payload?.matched_rules)
          ? eventItem.payload.matched_rules.filter(Boolean)
          : [];
        const commandBlocked = Boolean(eventItem?.payload?.blocked);
        const isTerminal = /cmd\.exe|powershell\.exe|wsl\.exe|bash|zsh|gnome-terminal|konsole|iterm|terminal/i.test(
          processName,
        );
        await Event.create({
          event_id:
            eventItem?.event_id ||
            `${payload.employeeId || "emp"}:${Date.now()}:${Math.random()
              .toString(36)
              .slice(2, 7)}`,
          org_id: payload.orgId || "default",
          user_id: payload.employeeId || "unknown",
          device_id: payload.deviceId || "unknown",
          ts: eventItem?.timestamp ? new Date(eventItem.timestamp) : new Date(),
          event_type: eventItem?.eventType || "agent_telemetry",
          severity: commandPreview
            ? eventItem?.payload?.command_risk || eventItem?.payload?.risk_level || "high"
            : isTerminal
              ? "high"
              : eventItem?.payload?.risk_level || "medium",
          app_name:
            eventItem?.payload?.app_name ||
            eventItem?.payload?.windowTitle ||
            "desktop-agent",
          window_title: eventItem?.payload?.windowTitle || "",
          process: {
            name: processName,
            cmdline_hash: eventItem?.payload?.command_hash || "",
            command_preview: commandPreview,
            command_risk: eventItem?.payload?.command_risk || "",
            command_blocked: commandBlocked,
            matched_rules: matchedRules,
            pid: Number(eventItem?.payload?.pid) || undefined,
            parent_process: eventItem?.payload?.parent_process || "",
            lifecycle_event: eventItem?.payload?.event || "",
          },
          file_action: {
            op: eventItem?.payload?.operation || eventItem?.payload?.file?.action || eventItem?.payload?.action || "",
            name: eventItem?.payload?.file_name || eventItem?.payload?.file?.name || "",
            ext:
              eventItem?.payload?.file_extension ||
              eventItem?.payload?.file?.extension ||
              eventItem?.payload?.filetype ||
              "",
            directory_class:
              eventItem?.payload?.directory_class ||
              eventItem?.payload?.file?.directory_class ||
              "",
            size_bucket:
              eventItem?.payload?.size_bucket ||
              eventItem?.payload?.file?.size_bucket ||
              "",
            path_hash:
              eventItem?.payload?.file?.path_hash || eventItem?.payload?.path_hash || "",
            sensitive_match: Boolean(eventItem?.payload?.sensitive_match),
            matched_keyword: eventItem?.payload?.matched_keyword || "",
            suspicious_activity: Boolean(eventItem?.payload?.suspicious_activity),
          },
          rule_signals: [
            ...(isTerminal
              ? [
                  {
                    code: "TERMINAL_DETECTED",
                    severity: "high",
                    details: { source: "agent", processName },
                  },
                ]
              : []),
            ...(commandPreview
              ? [
                  {
                    code: commandBlocked ? "TERMINAL_COMMAND_BLOCKED" : "TERMINAL_COMMAND_OBSERVED",
                    severity:
                      eventItem?.payload?.command_risk === "critical"
                        ? "critical"
                        : eventItem?.payload?.command_risk || "medium",
                    details: {
                      preview: commandPreview,
                      matchedRules,
                      blocked: commandBlocked,
                    },
                  },
                ]
              : []),
            ...(eventItem?.eventType === "security_lock_state_changed"
              ? [
                  {
                    code: "SECURITY_LOCK_STATE",
                    severity: "medium",
                    details: {
                      state: eventItem?.payload?.state || "UNKNOWN",
                      reason: eventItem?.payload?.reason || "",
                    },
                  },
                ]
              : []),
            ...((Boolean(eventItem?.payload?.sensitive_match) || Boolean(eventItem?.payload?.suspicious_activity))
              ? [
                  {
                    code: eventItem?.payload?.sensitive_match
                      ? "SENSITIVE_FILE_ACTIVITY"
                      : "SUSPICIOUS_FILE_ACTIVITY",
                    severity: eventItem?.payload?.sensitive_match ? "high" : "medium",
                    details: {
                      fileName: eventItem?.payload?.file_name || "",
                      operation: eventItem?.payload?.operation || "",
                      matchedKeyword: eventItem?.payload?.matched_keyword || "",
                      suspiciousReasons: eventItem?.payload?.suspicious_reasons || [],
                    },
                  },
                ]
              : []),
          ],
        });

        if (
          ["file_opened", "file_closed", "file_modified"].includes(
            String(eventItem?.eventType || "")
          )
        ) {
          await this.handleFileActivityEvent({
            employee,
            payload: eventItem?.payload || {},
            eventType: String(eventItem?.eventType || ""),
            sessionId: payload.sessionId || "",
          });
        }
      }
    }
  }
}

export default KafkaIngestService;
