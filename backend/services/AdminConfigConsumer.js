import { Kafka, logLevel } from "kafkajs";

class AdminConfigConsumer {
  constructor() {
    this.brokers = (process.env.ADMIN_KAFKA_BROKERS || process.env.KAFKA_BROKERS || "")
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean);
    this.topic = process.env.ADMIN_KAFKA_CONFIG_TOPIC || "admin-vision-config";
    this.groupId = process.env.ADMIN_KAFKA_CONFIG_GROUP_ID || "admin-vision-config-consumer";
    this.kafka = null;
    this.consumer = null;
  }

  async start() {
    if (this.consumer) return;
    if (this.brokers.length === 0) return;

    this.kafka = new Kafka({
      clientId: "employee-backend-config",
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

          if (payload?.config) {
            const scope = payload.scope || payload?.config?.scope || "global";
            const scopeId =
              payload.scopeId ||
              payload.id ||
              payload?.config?.scopeId ||
              payload?.config?.id ||
              null;
            const data =
              payload?.config?.data && typeof payload.config.data === "object"
                ? payload.config.data
                : payload.config;
            global.configStore?.update(scope, scopeId, data);
          }
        } catch {
          // ignore config errors
        }
      },
    });
  }
}

export default AdminConfigConsumer;
