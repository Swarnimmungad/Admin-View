import { Kafka, logLevel } from "kafkajs";

class AdminKafkaPublisher {
  constructor() {
    this.brokers = (process.env.KAFKA_BROKERS || "")
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean);
    this.topic =
      process.env.ADMIN_KAFKA_CONFIG_TOPIC || "admin-vision-config";
    this.kafka = null;
    this.producer = null;
  }

  async ensureProducer() {
    if (this.producer) return;
    if (this.brokers.length === 0) {
      throw new Error("KAFKA_BROKERS not configured");
    }
    this.kafka = new Kafka({
      clientId: "admin-backend-config",
      brokers: this.brokers,
      logLevel: logLevel.ERROR,
    });
    this.producer = this.kafka.producer();
    await this.producer.connect();
  }

  async publishConfig(scope, scopeId, config) {
    await this.ensureProducer();
    await this.producer.send({
      topic: this.topic,
      messages: [
        {
          value: JSON.stringify({
            scope,
            scopeId,
            config,
            updatedAt: new Date().toISOString(),
          }),
        },
      ],
    });
  }
}

export default AdminKafkaPublisher;
