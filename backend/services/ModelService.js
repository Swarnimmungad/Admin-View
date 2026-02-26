import FullTrackingParameters from "../models/FullTrackingParameters.js";
import { Kafka, logLevel } from "kafkajs";
import { randomUUID } from "crypto";

class ModelService {
  constructor() {
    this.modelEndpoint =
      process.env.ML_MODEL_ENDPOINT || "http://localhost:8000/predict";
    this.modelBaseUrl =
      process.env.ML_MODEL_BASE_URL || this.deriveBaseUrl(this.modelEndpoint);
    this.transport = process.env.ML_TRANSPORT || "kafka";
    this.apiKey = process.env.ML_MODEL_API_KEY || "";
    this.batchSize = parseInt(process.env.ML_BATCH_SIZE) || 10;
    this.processingInterval =
      parseInt(process.env.ML_PROCESSING_INTERVAL) || 10; // seconds
    this.kafkaBrokers = (process.env.KAFKA_BROKERS || "")
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean);
    this.kafkaClientId = process.env.KAFKA_CLIENT_ID || "adminview-backend";
    this.kafkaGroupId =
      process.env.KAFKA_GROUP_ID || "adminview-ml-responses";
    this.kafkaRequestTopic =
      process.env.KAFKA_REQUEST_TOPIC || "ml-its-requests";
    this.kafkaResponseTopic =
      process.env.KAFKA_RESPONSE_TOPIC || "ml-its-responses";
    this.kafkaTimeoutMs =
      parseInt(process.env.KAFKA_RESPONSE_TIMEOUT_MS) || 15000;

    this.kafkaRequestRetries =
      parseInt(process.env.KAFKA_REQUEST_RETRIES) || 2;
    this.kafkaRetryBaseMs =
      parseInt(process.env.KAFKA_RETRY_BASE_MS) || 300;
    this.kafkaDlqTopic = process.env.KAFKA_DLQ_TOPIC || "ml-its-dlq";

    this.kafka = null;
    this.kafkaProducer = null;
    this.kafkaConsumer = null;
    this.kafkaAdmin = null;
    this.pendingRequests = new Map();

    this.stats = {
      totalSent: 0,
      totalProcessed: 0,
      errors: 0,
      lastBatchSent: null,
      averageResponseTime: 0,
    };
  }

  
  deriveBaseUrl(endpoint) {
    if (!endpoint) return "";
    return endpoint.endsWith("/predict")
      ? endpoint.slice(0, -"/predict".length)
      : endpoint;
  }

  async predict(payload) {
    return this.requestKafka(payload);
  }

  async ensureKafka() {
    if (this.kafkaProducer && this.kafkaConsumer) return;
    if (this.kafkaBrokers.length === 0) {
      throw new Error("KAFKA_BROKERS not configured");
    }

    this.kafka = new Kafka({
      clientId: this.kafkaClientId,
      brokers: this.kafkaBrokers,
      logLevel: logLevel.ERROR,
    });

    this.kafkaAdmin = this.kafka.admin();
    await this.kafkaAdmin.connect();
    await this.ensureKafkaTopics();

    this.kafkaProducer = this.kafka.producer();
    this.kafkaConsumer = this.kafka.consumer({ groupId: this.kafkaGroupId });

    await this.kafkaProducer.connect();
    await this.kafkaConsumer.connect();
    await this.kafkaConsumer.subscribe({
      topic: this.kafkaResponseTopic,
      fromBeginning: false,
    });

    await this.kafkaConsumer.run({
      eachMessage: async ({ message }) => {
        const value = message.value?.toString();
        if (!value) return;
        let payload;
        try {
          payload = JSON.parse(value);
        } catch {
          return;
        }
        const correlationId = payload?.correlationId;
        if (!correlationId) return;
        const pending = this.pendingRequests.get(correlationId);
        if (!pending) return;
        this.pendingRequests.delete(correlationId);
        pending.resolve(payload?.payload ?? payload);
      },
    });
  }

  async ensureKafkaTopics() {
    if (!this.kafkaAdmin) return;
    try {
      await this.kafkaAdmin.createTopics({
        waitForLeaders: true,
        topics: [
          {
            topic: this.kafkaRequestTopic,
            numPartitions: 1,
            replicationFactor: 1,
          },
          {
            topic: this.kafkaResponseTopic,
            numPartitions: 1,
            replicationFactor: 1,
          },
          {
            topic: this.kafkaDlqTopic,
            numPartitions: 1,
            replicationFactor: 1,
          },
        ],
      });
    } catch (error) {
      const msg = error?.message || "";
      if (
        msg.includes("Topic with this name already exists") ||
        msg.includes("TopicAlreadyExists") ||
        msg.includes("Topic creation errors")
      ) {
        console.warn("Kafka topics already exist; continuing startup");
        return;
      }
      console.warn("Kafka topic creation failed; continuing without createTopics", msg);
    }
  }

  async resetKafka() {
    try {
      if (this.kafkaConsumer) await this.kafkaConsumer.disconnect();
    } catch {
      // ignore reset errors
    }
    try {
      if (this.kafkaProducer) await this.kafkaProducer.disconnect();
    } catch {
      // ignore reset errors
    }
    try {
      if (this.kafkaAdmin) await this.kafkaAdmin.disconnect();
    } catch {
      // ignore reset errors
    }
    this.kafkaConsumer = null;
    this.kafkaProducer = null;
    this.kafkaAdmin = null;
    this.kafka = null;
  }

  async requestKafka(payload, options = {}) {
    await this.ensureKafka();
    const timeoutMs = options.timeoutMs || this.kafkaTimeoutMs;
    const maxRetries = options.retries ?? this.kafkaRequestRetries;

    let attempt = 0;
    let lastError = null;

    while (attempt <= maxRetries) {
      attempt += 1;
      const correlationId = randomUUID();
      const envelope = {
        correlationId,
        replyTo: this.kafkaResponseTopic,
        payload,
      };

      try {
        await this.kafkaProducer.send({
          topic: this.kafkaRequestTopic,
          messages: [{ key: correlationId, value: JSON.stringify(envelope) }],
        });

        return await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            this.pendingRequests.delete(correlationId);
            reject(new Error("ML model response timeout"));
          }, timeoutMs);

          this.pendingRequests.set(correlationId, {
            resolve: (data) => {
              clearTimeout(timeout);
              resolve(data);
            },
            reject: (err) => {
              clearTimeout(timeout);
              reject(err);
            },
          });
        });
      } catch (error) {
        lastError = error;
        await this.sendToDlq(envelope, error);
        const msg = error?.message || "";
        if (msg.includes("does not host this topic-partition")) {
          await this.resetKafka();
          await this.ensureKafka();
        }
        const backoff = this.kafkaRetryBaseMs * attempt;
        await new Promise((r) => setTimeout(r, backoff));
      }
    }

    throw lastError || new Error("ML model request failed");
  }

  async sendToDlq(envelope, error) {
    try {
      if (!this.kafkaProducer) return;
      const dlqPayload = {
        ...envelope,
        error: error ? error.message : "unknown error",
        failedAt: new Date().toISOString(),
      };
      await this.kafkaProducer.send({
        topic: this.kafkaDlqTopic,
        messages: [{ value: JSON.stringify(dlqPayload) }],
      });
    } catch {
      // ignore DLQ errors
    }
  }

  async processLatestData() {
    try {
      const unprocessedData = await FullTrackingParameters.find({
        sentToModel: false,
        processed: true,
      })
        .sort({ timestamp: -1 })
        .limit(this.batchSize);

      if (unprocessedData.length === 0) {
        return { sent: 0, message: "No new data available" };
      }

      const batch = this.prepareBatch(unprocessedData);

      const results = await this.sendToModel(batch);


      await this.processResults(unprocessedData, results);

      this.stats.totalSent += unprocessedData.length;
      this.stats.lastBatchSent = new Date();

      return {
        sent: unprocessedData.length,
        results: results,
        message: "Batch processed successfully",
      };
    } catch (error) {
      console.error("❌ Error in ML model processing:", error);
      this.stats.errors++;

      return {
        sent: 0,
        error: error.message,
        message: "ML processing failed",
      };
    }
  }

  prepareBatch(trackingData) {
    const batchId = `batch_${Date.now()}`;

    const records = trackingData.map((data) => {
      return {
        recordId: data._id.toString(),
        employeeId: data.employeeId,
        sessionId: data.sessionId,
        timestamp: data.timestamp.toISOString(),

        features: {
          keystroke_dwell_time: data.keystrokeDynamics?.dwellTime || 0,
          keystroke_flight_time: data.keystrokeDynamics?.flightTime || 0,
          typing_speed: data.keystrokeDynamics?.typingSpeed || 0,
          typing_rhythm_variance: data.keystrokeDynamics?.rhythmVariance || 0,
          inter_key_latency: data.keystrokeDynamics?.interKeyLatency || 0,
          pressure_dynamics: data.keystrokeDynamics?.pressureDynamics || 0,
          accuracy_rate: data.keystrokeDynamics?.accuracyRate || 1.0,
          mouse_speed: data.mouseMovement?.speed || 0,
          mouse_click_pattern: this.encodeClickPattern(
            data.mouseMovement?.clickPattern
          ),
          mouse_scroll_behavior: data.mouseMovement?.scrollBehavior || 0,
          mouse_trajectory: this.encodeTrajectoryPattern(
            data.mouseMovement?.trajectoryPattern
          ),
          click_force: data.mouseMovement?.clickForce || 0,
          hover_time: data.mouseMovement?.hoverTime || 0,
          file_access_frequency: data.fileSystemActivity?.accessFrequency || 0,
          file_operations_count: data.fileSystemActivity?.fileOperations || 0,
          sensitive_file_access: this.calculateSensitiveFileScore(
            data.fileSystemActivity?.lastSevenFiles
          ),
          download_count:
            data.fileSystemActivity?.downloadActivity?.downloadCount || 0,
          upload_count:
            data.fileSystemActivity?.downloadActivity?.uploadCount || 0,
          data_transfer_volume:
            data.fileSystemActivity?.downloadActivity?.totalDataTransferred ||
            0,
          usb_connections: data.externalDeviceActivity?.usbConnections || 0,
          usb_data_volume: data.externalDeviceActivity?.usbDataVolume || 0,
          network_transfers: data.externalDeviceActivity?.networkTransfers || 0,
          suspicious_devices: (
            data.externalDeviceActivity?.suspiciousDevices || []
          ).length,
          screenshot_count: data.visualMonitoring?.screenshotCount || 0,
          content_risk_score: data.visualMonitoring?.contentRiskScore || 0,
          application_switches: (data.visualMonitoring?.applicationUsage || [])
            .length,

          user_present: data.cameraIntegration?.userPresent ? 1 : 0,
          physical_behavior_score:
            data.cameraIntegration?.physicalBehaviorScore || 1.0,
          face_detected: data.cameraIntegration?.faceDetected ? 1 : 0,
          attention_score: data.cameraIntegration?.attentionScore || 0.8,
          posture_changes: data.cameraIntegration?.postureChanges || 0,
          screen_focus_time:
            data.cameraIntegration?.eyeMovement?.screenTime || 0.9,
          blink_rate: data.cameraIntegration?.eyeMovement?.blinkRate || 20,
          multiple_users: data.cameraIntegration?.riskIndicators?.multipleUsers
            ? 1
            : 0,
          phone_usage: data.cameraIntegration?.riskIndicators?.phoneUsage
            ? 1
            : 0,
          session_duration: data.sessionData?.duration || 0,
          break_frequency: data.sessionData?.breakFrequency || 0,
          idle_time: data.sessionData?.idleTime || 0,
          active_time: data.sessionData?.activeTime || 0,


          copy_paste_activity: data.systemUsage?.copyPasteActivity || 0,
          shortcut_usage: data.systemUsage?.shortcutUsage?.count || 0,
          multitasking_level: data.systemUsage?.multitaskingLevel || 0,
          application_diversity: (data.systemUsage?.applicationPatterns || [])
            .length,

          time_of_day: this.encodeTimeOfDay(data.context?.timeOfDay),
          day_of_week: this.encodeDayOfWeek(data.context?.dayOfWeek),
          workload: this.encodeWorkload(data.context?.workload),
          location: this.encodeLocation(data.context?.location),

          current_its_score: data.itsScore?.value || 0,
          current_risk_level: this.encodeRiskLevel(data.itsScore?.riskLevel),
        },

        metadata: {
          dataQuality: data.dataQuality || {},
          confidence: data.itsScore?.confidence || 0,
          processingTime: data.processingTime || 0,
        },
      };
    });

    return {
      batchId,
      timestamp: new Date().toISOString(),
      recordCount: records.length,
      records: records,
      modelVersion: "v2.1.0",
      source: "adminview-employee-backend",
    };
  }

  async sendToModel(batch) {
    const startTime = Date.now();


    const results = await this.requestKafka(batch);

    const responseTime = Date.now() - startTime;
    const currentAvg = this.stats.averageResponseTime;
    const totalProcessed = this.stats.totalProcessed + 1;
    this.stats.averageResponseTime =
      (currentAvg * this.stats.totalProcessed + responseTime) /
      totalProcessed;


    return results;
  }

  async processResults(trackingData, results) {
    try {
      if (!results || !results.predictions) {
        console.warn("⚠️ Invalid ML model response format");
        return;
      }

      const predictions = results.predictions;

      for (let i = 0; i < trackingData.length && i < predictions.length; i++) {
        const data = trackingData[i];
        const prediction = predictions[i];

        data.mlResults = {
          predictedItsScore:
            prediction.predicted_its_score ?? data.itsScore?.value ?? null,
          anomalyScore: prediction.anomaly_score ?? null,
          riskFactors: prediction.risk_factors || [],
          confidence: prediction.confidence ?? null,
          recommendations: prediction.recommendations || [],
        };

        data.sentToModel = true;
        data.modelProcessedAt = new Date();

        await data.save();
      }

      this.stats.totalProcessed += predictions.length;
    } catch (error) {
      console.error("❌ Error processing ML results:", error);
      throw error;
    }
  }


  encodeClickPattern(pattern) {
    const mapping = {
      single: 0,
      double: 1,
      triple: 2,
      drag: 3,
      right: 4,
      irregular: 5,
    };
    return mapping[pattern] || 0;
  }

  encodeTrajectoryPattern(pattern) {
    const mapping = { straight: 0, curved: 1, erratic: 2, zigzag: 3 };
    return mapping[pattern] || 0;
  }

  encodeTimeOfDay(timeOfDay) {
    const mapping = { morning: 0, afternoon: 1, evening: 2, night: 3 };
    return mapping[timeOfDay] || 0;
  }

  encodeDayOfWeek(dayOfWeek) {
    const mapping = {
      monday: 0,
      tuesday: 1,
      wednesday: 2,
      thursday: 3,
      friday: 4,
      saturday: 5,
      sunday: 6,
    };
    return mapping[dayOfWeek] || 0;
  }

  encodeWorkload(workload) {
    const mapping = { light: 0, normal: 1, heavy: 2, overtime: 3 };
    return mapping[workload] || 1;
  }

  encodeLocation(location) {
    const mapping = { office: 0, home: 1, remote: 2, travel: 3 };
    return mapping[location] || 0;
  }

  encodeRiskLevel(riskLevel) {
    const mapping = { low: 0, medium: 1, high: 2, critical: 3 };
    return mapping[riskLevel] || 0;
  }

  calculateSensitiveFileScore(files) {
    if (!files || !Array.isArray(files)) return 0;

    const sensitiveFiles = files.filter(
      (f) => f.riskLevel === "high" || f.riskLevel === "critical"
    );

    return sensitiveFiles.length / Math.max(files.length, 1);
  }

  getStats() {
    return {
      ...this.stats,
      uptime: process.uptime(),
      errorRate:
        this.stats.totalSent > 0 ? this.stats.errors / this.stats.totalSent : 0,
      averageResponseTimeMs: Math.round(this.stats.averageResponseTime),
      isModelAvailable: this.isModelAvailable(),
    };
  }


  async isModelAvailable() {
    try {
      const healthPayload = {
        employeeId: "healthcheck",
        sessionData: { duration: 1 },
        keystrokeDynamics: { typingSpeed: 1 },
        mouseMovement: { speed: 1 },
      };
      const response = await this.requestKafka(healthPayload, {
        timeoutMs: 1500,
        retries: 0,
      });
      this.validateMlResponse(response);
      return true;
    } catch {
      return false;
    }
  }

  validateMlResponse(payload) {
    const itsScoreField =
      process.env.ML_RESPONSE_ITS_SCORE_FIELD || "itsScore";
    const riskLevelField =
      process.env.ML_RESPONSE_RISK_LEVEL_FIELD || "riskLevel";
    const confidenceField =
      process.env.ML_RESPONSE_CONFIDENCE_FIELD || "confidence";
    const riskFactorsField =
      process.env.ML_RESPONSE_RISK_FACTORS_FIELD || "riskFactors";

    const modelVersionField =
      process.env.ML_RESPONSE_MODEL_VERSION_FIELD || "modelVersion";
    const expectedModelVersion =
      process.env.ML_EXPECTED_MODEL_VERSION ||
      process.env.ML_MODEL_VERSION ||
      "v2_catboost_ensemble";
    const allowedModelVersions = new Set(
      (process.env.ML_ALLOWED_MODEL_VERSIONS || "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
    );
    const enforceModelVersion =
      (process.env.ML_ENFORCE_MODEL_VERSION || "false").toLowerCase() ===
      "true";
    const warnOnModelVersionMismatch =
      (process.env.ML_WARN_MODEL_VERSION_MISMATCH || "false").toLowerCase() ===
      "true";

    const getByPath = (obj, path) =>
      path.split(".").reduce((acc, key) => (acc ? acc[key] : undefined), obj);

    let itsScore = getByPath(payload, itsScoreField);
    if (itsScore === undefined) {
      itsScore = getByPath(payload, "predicted_its_score");
    }
    if (
      itsScore === undefined &&
      Array.isArray(payload?.predictions) &&
      payload.predictions.length > 0
    ) {
      itsScore = payload.predictions[0]?.predicted_its_score;
    }
    if (typeof itsScore !== "number" || itsScore < 0 || itsScore > 1) {
      throw new Error("Invalid ML response: itsScore missing or out of range");
    }

    const riskLevel = getByPath(payload, riskLevelField);
    if (
      riskLevel &&
      !["low", "medium", "high", "critical"].includes(riskLevel)
    ) {
      throw new Error("Invalid ML response: riskLevel not recognized");
    }

    const confidence = getByPath(payload, confidenceField);
    if (confidence !== undefined && (confidence < 0 || confidence > 1)) {
      throw new Error("Invalid ML response: confidence out of range");
    }

    const riskFactors = getByPath(payload, riskFactorsField);
    if (riskFactors !== undefined && !Array.isArray(riskFactors)) {
      throw new Error("Invalid ML response: riskFactors must be array");
    }

    const modelVersion =
      getByPath(payload, modelVersionField) ??
      payload?.model_version ??
      payload?.modelVersion ??
      payload?.score_version ??
      payload?.scoreVersion ??
      (Array.isArray(payload?.predictions) && payload.predictions.length > 0
        ? payload.predictions[0]?.model_version ||
          payload.predictions[0]?.modelVersion ||
          payload.predictions[0]?.score_version ||
          payload.predictions[0]?.scoreVersion
        : undefined);

    const modelVersionMatches =
      !expectedModelVersion ||
      !modelVersion ||
      modelVersion === expectedModelVersion ||
      allowedModelVersions.has(modelVersion);

    if (!modelVersionMatches) {
      const message = `ML modelVersion mismatch (expected=${expectedModelVersion}, got=${modelVersion})`;
      if (enforceModelVersion) {
        throw new Error(`Invalid ML response: ${message}`);
      }
      if (warnOnModelVersionMismatch) {
        console.warn(
          JSON.stringify({
            level: "warn",
            message: "ml_model_version_mismatch_non_blocking",
            expectedModelVersion,
            modelVersion,
          })
        );
      }
    }

    return true;
  }

  async forceProcessAll() {
    try {

      let totalProcessed = 0;
      let hasMore = true;

      while (hasMore) {
        const result = await this.processLatestData();
        totalProcessed += result.sent;

        if (result.sent === 0) {
          hasMore = false;
        }

        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return { processed: totalProcessed };
    } catch (error) {
      console.error("❌ Error in force processing:", error);
      throw error;
    }
  }
}

export default ModelService;
