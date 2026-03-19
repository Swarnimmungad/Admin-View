import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { performance } from "perf_hooks";
import { setTimeout as sleep } from "timers/promises";
import { ADMIN_BACKEND, TEST_ADMIN_A } from "./testCredentials.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const REPORT_DIR = path.join(ROOT, "validation_report");
const RESULT_PATH = path.join(REPORT_DIR, "response_time_result.json");

const MONGO_CHECK_INTERVAL_MS = 100;
const TIMEOUT_MS = 5000;

const loginRes = await fetch(`${ADMIN_BACKEND}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    email: TEST_ADMIN_A.email,
    password: TEST_ADMIN_A.password,
  }),
});

if (!loginRes.ok) {
  console.error("FAIL: Admin login failed:", await loginRes.text());
  process.exit(1);
}

const loginBody = await loginRes.json();
const token = loginBody?.token;
if (!token) {
  console.error("FAIL: Admin login response did not include a token.");
  process.exit(1);
}

const TEST_EMPLOYEE_ID = "TIMING_TEST_EMP_001";
const TEST_SESSION_ID = `timing_test_${Date.now()}`;
const t0 = performance.now();

const triggerRes = await fetch(`${ADMIN_BACKEND}/api/admin/test/fire-breach`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  },
  body: JSON.stringify({
    employeeId: TEST_EMPLOYEE_ID,
    sessionId: TEST_SESSION_ID,
    itsScore: 0.87,
  }),
});

if (!triggerRes.ok) {
  console.error("FAIL: Could not fire breach event:", await triggerRes.text());
  process.exit(1);
}

let elapsed = null;
const deadline = performance.now() + TIMEOUT_MS;

while (performance.now() < deadline) {
  await sleep(MONGO_CHECK_INTERVAL_MS);

  const checkRes = await fetch(
    `${ADMIN_BACKEND}/api/admin/audit-trail?sessionId=${encodeURIComponent(TEST_SESSION_ID)}&limit=10`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );

  if (!checkRes.ok) {
    continue;
  }

  const body = await checkRes.json().catch(() => null);
  const records = Array.isArray(body) ? body : body?.items || [];
  if (records.length > 0) {
    elapsed = performance.now() - t0;
    break;
  }
}

const result = {
  elapsed_ms: elapsed === null ? null : Math.round(elapsed),
  claimed_ms: 2000,
  status: elapsed !== null && elapsed < 2000 ? "PASS" : "FAIL",
  test_session_id: TEST_SESSION_ID,
  timestamp: new Date().toISOString(),
};

fs.mkdirSync(REPORT_DIR, { recursive: true });
fs.writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2));

if (elapsed === null) {
  console.log(`FAIL: Audit log did not appear within ${TIMEOUT_MS}ms`);
  console.log(`Saved: ${RESULT_PATH}`);
  process.exit(1);
}

console.log(`Response time: ${elapsed.toFixed(0)}ms`);
console.log(
  elapsed < 2000
    ? "PASS: under 2 seconds"
    : `FAIL: exceeded 2000ms by ${(elapsed - 2000).toFixed(0)}ms`,
);
console.log(`Saved: ${RESULT_PATH}`);
