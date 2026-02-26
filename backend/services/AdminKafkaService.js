import { Kafka, logLevel } from "kafkajs";

class AdminKafkaService {
  constructor() {
    this.brokers = (process.env.ADMIN_KAFKA_BROKERS || process.env.KAFKA_BROKERS || "")
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean);
    this.clientId = process.env.ADMIN_KAFKA_CLIENT_ID || "adminview-employee-backend";
    this.topic = process.env.ADMIN_KAFKA_TOPIC || "admin-activity-events";
    this.kafka = null;
    this.producer = null;
  }

  async ensureProducer() {
    if (this.producer) return;
    if (this.brokers.length === 0) {
      throw new Error("ADMIN_KAFKA_BROKERS not configured");
    }

    this.kafka = new Kafka({
      clientId: this.clientId,
      brokers: this.brokers,
      logLevel: logLevel.ERROR,
    });

    this.producer = this.kafka.producer();
    await this.producer.connect();
  }

  async publishActivity(event, topicOverride = "") {
    await this.ensureProducer();
    await this.producer.send({
      topic: topicOverride || this.topic,
      messages: [
        {
          value: JSON.stringify(event),
        },
      ],
    });
  }
}

export default AdminKafkaService;
