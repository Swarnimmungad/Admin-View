const fs = require("fs");
const path = require("path");

const roots = [
  "backend",
  "admin/backend",
  "frontend",
  "admin/frontend",
  "backend/ml_model_server",
];

const readKeys = (filePath) => {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && line.includes("="))
    .map((line) => line.split("=")[0].trim());
};

let hasMissing = false;

for (const root of roots) {
  const examplePath = path.join(process.cwd(), root, ".env.example");
  const envPath = path.join(process.cwd(), root, ".env");
  if (!fs.existsSync(examplePath)) continue;

  const expected = readKeys(examplePath);
  const actual = readKeys(envPath);

  if (!expected.length) continue;
  if (!fs.existsSync(envPath)) {
    hasMissing = true;
    console.log(`[env] missing file: ${root}/.env`);
    continue;
  }

  const missingKeys = expected.filter((key) => !actual.includes(key));
  if (missingKeys.length) {
    hasMissing = true;
    console.log(`[env] missing keys in ${root}/.env: ${missingKeys.join(", ")}`);
  }
}

if (hasMissing) {
  process.exitCode = 1;
  console.log("[env] validation failed");
} else {
  console.log("[env] validation passed");
}

