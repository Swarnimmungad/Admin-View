import { Kafka, logLevel } from "kafkajs";

const DEFAULT_BROKERS = (process.env.KAFKA_BROKERS || "localhost:9092")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

class BehavioralKafkaProducer {
  constructor() {
    this.kafka = new Kafka({
      clientId: "employee-backend-behavioral-producer",
      brokers: DEFAULT_BROKERS,
      logLevel: logLevel.ERROR,
    });
    this.producer = this.kafka.producer();
    this.admin = this.kafka.admin();
    this.connected = false;
    this.topicsReady = false;
  }

  async connect() {
    if (this.connected) return;
    await this.producer.connect();
    this.connected = true;
  }

  async ensureTopics() {
    if (this.topicsReady) return;
    await this.admin.connect();
    try {
      await this.admin.createTopics({
        waitForLeaders: true,
        topics: [
          { topic: "behavioral.events", numPartitions: 1, replicationFactor: 1 },
          { topic: "its.scores", numPartitions: 1, replicationFactor: 1 },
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
    await this.admin.disconnect();
    this.topicsReady = true;
  }

  async publish(topic, payload) {
    await this.connect();
    await this.ensureTopics();
    await this.producer.send({
      topic,
      messages: [
        {
          value: JSON.stringify(payload),
        },
      ],
    });
  }
}

export const KafkaProducer = new BehavioralKafkaProducer();
export default KafkaProducer;
