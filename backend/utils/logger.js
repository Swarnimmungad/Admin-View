const levels = { error: 0, warn: 1, info: 2 };
const currentLevel = process.env.LOG_LEVEL || "info";

const shouldLog = (level) => levels[level] <= levels[currentLevel];

const write = (level, message, meta = {}) => {
  if (!shouldLog(level)) return;
  const entry = {
    ts: new Date().toISOString(),
    level,
    service: "employee-backend",
    message,
    ...meta,
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
};

export const logger = {
  info: (message, meta) => write("info", message, meta),
  warn: (message, meta) => write("warn", message, meta),
  error: (message, meta) => write("error", message, meta),
};

