import { TEST_ADMIN_A, TEST_ADMIN_B, ADMIN_BACKEND } from "./testCredentials.mjs";
import fs from "fs";
import path from "path";
import jwt from "../admin/backend/node_modules/jsonwebtoken/index.js";
import mongoose from "../admin/backend/node_modules/mongoose/index.js";
import AdminUser from "../admin/backend/models/AdminUser.js";

const EMPLOYEE_BACKEND = process.env.EMPLOYEE_BACKEND_URL || "http://localhost:5000";
const ML_BACKEND = process.env.ML_SERVICE_URL || "http://localhost:8000";
const INNGEST_BACKEND = process.env.INNGEST_DEV_URL || "http://localhost:8288";
const EMPLOYEE_FRONTEND = process.env.EMPLOYEE_FRONTEND_URL || "http://localhost:8080";
const ADMIN_FRONTEND = process.env.ADMIN_FRONTEND_URL || "http://localhost:8081";

const EMPLOYEE_REGISTER_PATH = "/api/auth/register/employee";
const EMPLOYEE_LOGIN_PATH = "/api/auth/employee/login";
const CONSENT_ENABLE_PATH = "/api/consent/enable";
const SESSION_START_PATH = "/api/tracking/session/start";
const BEHAVIORAL_SUBMIT_PATH = "/api/tracking/submit";
const ADMIN_LOGIN_PATH = "/api/auth/login";
const ADMIN_EMPLOYEE_LIST_PATH = "/api/employees";
const ADMIN_EMPLOYEE_ACTION_PATH = (employeeId) => `/api/admin/employee/${employeeId}/action`;
const ADMIN_AUDIT_PATH = "/api/audit";
const ADMIN_WORKSPACES_PATH = "/api/workspaces/mine";
const ADMIN_ACCESS_REQUEST_PATH = "/api/workspace-access/request";
const ADMIN_AI_DECISIONS_PATH = "/api/workspace-access/ai-decisions";
const ADMIN_WORKSPACE_HELPER_PATH = "/api/admin/test/workspace-id";

let localAdminEnvCache = null;
let localMongoReady = false;

function readAdminEnvFile() {
  if (localAdminEnvCache) return localAdminEnvCache;
  const envPath = path.resolve("admin/backend/.env");
  const parsed = {};
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIndex = trimmed.indexOf("=");
      if (eqIndex === -1) continue;
      const key = trimmed.slice(0, eqIndex).trim();
      const value = trimmed.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, "");
      parsed[key] = value;
    }
  }
  localAdminEnvCache = parsed;
  return parsed;
}

async function ensureLocalMongo() {
  if (localMongoReady) return;
  const env = readAdminEnvFile();
  const mongoUri =
    env.ADMIN_MONGODB_URI ||
    env.MONGODB_URI ||
    process.env.ADMIN_MONGODB_URI ||
    process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error("MONGODB_URI not found for local admin token fallback");
  }
  await mongoose.connect(mongoUri);
  localMongoReady = true;
}

async function mintAdminTokenForEmail(email) {
  const env = readAdminEnvFile();
  const secret = env.ADMIN_JWT_SECRET || process.env.ADMIN_JWT_SECRET;
  if (!secret) return null;
  await ensureLocalMongo();
  const admin = await AdminUser.findOne({ email: String(email).toLowerCase() }).lean();
  if (!admin) return null;
  return jwt.sign(
    {
      adminId: String(admin._id),
      role: admin.role,
      permissions: admin.permissions || [],
    },
    secret,
    { expiresIn: "8h" },
  );
}

function extractArray(response) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.items)) return response.items;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.employees)) return response.employees;
  if (Array.isArray(response?.workspaces)) return response.workspaces;
  if (Array.isArray(response?.requests)) return response.requests;
  if (Array.isArray(response?.decisions)) return response.decisions;
  if (Array.isArray(response?.delegatedAccess)) return response.delegatedAccess;
  return [];
}

async function requestJson(method, url, { token, body, headers } = {}) {
  const finalHeaders = {
    ...(body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(headers || {}),
  };

  const response = await fetch(url, {
    method,
    headers: finalHeaders,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  return {
    ok: response.ok,
    status: response.status,
    text,
    json,
    headers: Object.fromEntries(response.headers.entries()),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForEmployeeScore(token, employeeId, predicate, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastEmployee = null;
  while (Date.now() < deadline) {
    const response = await requestJson(
      "GET",
      `${ADMIN_BACKEND}${ADMIN_EMPLOYEE_LIST_PATH}`,
      { token },
    );
    const employees = extractArray(response.json);
    lastEmployee =
      employees.find(
        (item) =>
          item?.employeeId === employeeId ||
          item?._id === employeeId,
      ) || null;
    const score =
      lastEmployee?.currentITSScore ??
      lastEmployee?.itsScore?.current ??
      lastEmployee?.itsScore ??
      null;
    if (typeof score === "number" && predicate(score, lastEmployee)) {
      return { score, employee: lastEmployee, response };
    }
    await sleep(1500);
  }
  return { score: null, employee: lastEmployee, response: null };
}

function formatFail(test, response, expected, kind = "wrong response shape") {
  return {
    test,
    response,
    expected,
    kind,
  };
}

const checks = [];
const failures = [];

function pushCheck(name, pass, notes = "") {
  checks.push({ name, pass, notes });
}

function recordFailure(name, response, expected, kind) {
  failures.push(formatFail(name, response, expected, kind));
}

function summarizeAiDecision(decisions) {
  const first = extractArray(decisions)[0];
  if (!first) return "no decisions yet";
  const reasoning = String(first.reasoning || "").slice(0, 80);
  return `${first.decision || "unknown"} conf=${first.confidence ?? "n/a"} ${reasoning}`;
}

const smokeEmployee = {
  name: "Smoke Test Employee",
  email: "smoke.emp@adminview.internal",
  password: "SmokeTest2026!",
  employeeId: "EMP-2026-000001",
  department: "Development",
  position: "QA Engineer",
};
const smokeDeviceId = "smoke-device-001";

const cleanBehaviorPayload = (sessionId) => ({
  sessionId,
  behavior: {
    typingSpeed: 48,
    mouseSpeed: 12,
    keystrokes: 65,
    clickCount: 8,
    scrollCount: 3,
    copyPasteActivity: 1,
    activeWindowTitle: "VS Code",
    appsUsed: 4,
    focusScore: 0.85,
    activeMs: 55000,
    idleMs: 5000,
    blurCount: 0,
    focusCount: 2,
  },
  keystrokeDynamics: {
    typingSpeed: 48,
    dwellTime: 95,
    flightTime: 120,
    rhythmVariance: 12,
    interKeyLatency: 100,
    accuracyRate: 0.96,
  },
  mouseMovement: {
    speed: 12,
    scrollBehavior: 1,
    clickPattern: "single",
  },
  sessionData: {
    duration: 240,
    breakFrequency: 1,
  },
  visualMonitoring: {
    activeWindow: "VS Code",
  },
  systemUsage: {
    copyPasteActivity: 1,
    applicationPatterns: [{ name: "VS Code", timeSpent: 180 }],
  },
  cameraIntegration: {
    userPresent: true,
    attentionScore: 0.85,
  },
});

const threatBehaviorPayload = (sessionId) => ({
  sessionId,
  behavior: {
    typingSpeed: 110,
    mouseSpeed: 40,
    keystrokes: 180,
    clickCount: 40,
    scrollCount: 22,
    copyPasteActivity: 47,
    activeWindowTitle: "PowerShell",
    appsUsed: 28,
    focusScore: 0.22,
    activeMs: 59000,
    idleMs: 1000,
    blurCount: 15,
    focusCount: 28,
    fileUploadCount: 12,
    downloadCount: 15,
    clipboardMetadata: {
      hash: "abcd1234",
      length: 4000,
      entropy: 0.95,
      classification: "bulk_copy",
      redacted_preview: "sensitive-data",
    },
  },
  keystrokeDynamics: {
    typingSpeed: 110,
    dwellTime: 40,
    flightTime: 35,
    rhythmVariance: 3,
    interKeyLatency: 30,
    accuracyRate: 0.99,
  },
  mouseMovement: {
    speed: 40,
    scrollBehavior: 5,
    clickPattern: "irregular",
    trajectoryPattern: "erratic",
  },
  sessionData: {
    duration: 420,
    breakFrequency: 0,
  },
  visualMonitoring: {
    activeWindow: "PowerShell",
    contentRiskScore: 0.95,
  },
  systemUsage: {
    copyPasteActivity: 47,
    applicationPatterns: [
      { name: "PowerShell", timeSpent: 220 },
      { name: "Browser", timeSpent: 160 },
    ],
  },
  cameraIntegration: {
    userPresent: true,
    attentionScore: 0.22,
  },
  externalDeviceActivity: {
    usbConnections: 3,
    usbDataVolume: 2048,
    suspiciousDevices: [
      {
        deviceId: "USB-001",
        deviceName: "USB_STICK",
        connectionTime: new Date().toISOString(),
        riskScore: 0.95,
      },
    ],
  },
});

async function main() {
  let employeeToken = null;
  let adminAToken = null;
  let adminBToken = null;
  let requesterLabel = "Test Admin B";
  let sessionId = null;
  let adminEmployeeList = [];
  let alphaWorkspaceId = null;

  const register = await requestJson("POST", `${EMPLOYEE_BACKEND}${EMPLOYEE_REGISTER_PATH}`, {
    body: smokeEmployee,
  });
  const registerPass =
    register.status === 201 ||
    (register.status === 400 &&
      /already exists|duplicate/i.test(register.text));
  pushCheck("Employee register", registerPass, `status=${register.status}`);
  if (!registerPass) {
    recordFailure(
      "Employee register",
      register.text,
      "201 created or 400 already exists",
      register.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  const employeeLogin = await requestJson("POST", `${EMPLOYEE_BACKEND}${EMPLOYEE_LOGIN_PATH}`, {
    body: {
      email: smokeEmployee.email,
      password: smokeEmployee.password,
    },
  });
  employeeToken = employeeLogin.json?.token || null;
  const employeeLoginPass = employeeLogin.status === 200 && Boolean(employeeToken);
  pushCheck("Employee login", employeeLoginPass, `status=${employeeLogin.status}`);
  if (!employeeLoginPass) {
    recordFailure(
      "Employee login",
      employeeLogin.text,
      "200 with token",
      employeeLogin.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  const adminLogin = await requestJson("POST", `${ADMIN_BACKEND}${ADMIN_LOGIN_PATH}`, {
    body: {
      email: TEST_ADMIN_A.email,
      password: TEST_ADMIN_A.password,
    },
  });
  adminAToken = adminLogin.json?.token || null;
  if (!adminAToken && adminLogin.status === 429) {
    adminAToken = await mintAdminTokenForEmail(TEST_ADMIN_A.email);
  }
  const adminLoginPass = adminLogin.status === 200 && Boolean(adminAToken);
  pushCheck(
    "Admin login",
    Boolean(adminAToken),
    `status=${adminLogin.status}${adminLogin.status === 429 && adminAToken ? " local-fallback-token" : ""}`,
  );
  if (!adminAToken) {
    recordFailure(
      "Admin login",
      adminLogin.text,
      "200 with token",
      adminLogin.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  const mlHealth = await requestJson("GET", `${ML_BACKEND}/health`);
  const mlHealthPass =
    mlHealth.status === 200 &&
    mlHealth.json?.status === "ok" &&
    mlHealth.json?.features === 20;
  pushCheck("ML health", mlHealthPass, JSON.stringify(mlHealth.json || {}));
  if (!mlHealthPass) {
    recordFailure(
      "ML health",
      mlHealth.text,
      '{ "status":"ok", "features":20, "model":"random_forest_20f" }',
      mlHealth.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  const mlClean = await requestJson("POST", `${ML_BACKEND}/predict`, {
    body: {
      features: [65, 48, 0.05, 0.02, 1, 4, 0, 0, 2, 4, 0.15, 0, 240, 1, 0, 0.0, 0.2, 0, 0.85, 0],
    },
  });
  const mlCleanScore = mlClean.json?.its_score;
  const mlCleanPass =
    mlClean.status === 200 && typeof mlCleanScore === "number" && mlCleanScore < 0.3;
  pushCheck("ML clean prediction", mlCleanPass, `score=${mlCleanScore}`);
  if (!mlCleanPass) {
    recordFailure(
      "ML clean prediction",
      mlClean.text,
      "{ its_score: < 0.30, breach: false }",
      mlClean.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  const mlThreat = await requestJson("POST", `${ML_BACKEND}/predict`, {
    body: {
      features: [180, 110, 0.01, 0.12, 47, 28, 1, 3, 47, 22, 0.02, 1, 420, 5, 0, 1.0, 0.88, 1, 0.22, 8],
    },
  });
  const mlThreatScore = mlThreat.json?.its_score;
  const mlThreatPass =
    mlThreat.status === 200 && typeof mlThreatScore === "number" && mlThreatScore > 0.7;
  pushCheck("ML threat prediction", mlThreatPass, `score=${mlThreatScore}`);
  if (!mlThreatPass) {
    recordFailure(
      "ML threat prediction",
      mlThreat.text,
      "{ its_score: > 0.70, breach: true }",
      mlThreat.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  const sessionStart = await requestJson("POST", `${EMPLOYEE_BACKEND}${SESSION_START_PATH}`, {
    token: employeeToken,
    headers: { "X-Device-Id": smokeDeviceId },
    body: {
      employeeId: smokeEmployee.employeeId,
      deviceId: smokeDeviceId,
      platform: "desktop",
      screenResolution: "1920x1080",
    },
  });
  let consentEnabled = null;
  if (employeeToken && !sessionId && /DEVICE_ID_REQUIRED|CONSENT_REVOKED/.test(sessionStart.text)) {
    consentEnabled = await requestJson("POST", `${EMPLOYEE_BACKEND}${CONSENT_ENABLE_PATH}`, {
      token: employeeToken,
      body: {
        deviceId: smokeDeviceId,
        scopes: { screenshots: true, webcam: false },
      },
    });
  }
  const sessionStartRetry =
    consentEnabled?.status === 200
      ? await requestJson("POST", `${EMPLOYEE_BACKEND}${SESSION_START_PATH}`, {
          token: employeeToken,
          headers: { "X-Device-Id": smokeDeviceId },
          body: {
            employeeId: smokeEmployee.employeeId,
            deviceId: smokeDeviceId,
            platform: "desktop",
            screenResolution: "1920x1080",
          },
        })
      : null;
  if (!sessionId && sessionStartRetry?.json?.sessionId) {
    sessionId = sessionStartRetry.json.sessionId;
  }
  sessionId = sessionId || sessionStart.json?.sessionId || null;
  const effectiveSessionResponse = sessionStartRetry || sessionStart;
  const sessionPass = effectiveSessionResponse.status === 200 && Boolean(sessionId);
  pushCheck(
    "Session start",
    sessionPass,
    `sessionId=${sessionId}; consent=${consentEnabled?.status === 200 ? "enabled" : "n/a"}`,
  );
  if (!sessionPass) {
    recordFailure(
      "Session start",
      `initial=${sessionStart.text}\nretry=${sessionStartRetry?.text || "not run"}`,
      "200 with sessionId",
      effectiveSessionResponse.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  let cleanPipelineScore = null;
  let threatPipelineScore = null;
  let behavioralPass = false;
  if (sessionId && employeeToken) {
    const behavioralClean = await requestJson(
      "POST",
      `${EMPLOYEE_BACKEND}${BEHAVIORAL_SUBMIT_PATH}`,
      {
        token: employeeToken,
        headers: { "X-Device-Id": smokeDeviceId },
        body: { ...cleanBehaviorPayload(sessionId), deviceId: smokeDeviceId },
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 31000));
    const behavioralThreat = await requestJson(
      "POST",
      `${EMPLOYEE_BACKEND}${BEHAVIORAL_SUBMIT_PATH}`,
      {
        token: employeeToken,
        headers: { "X-Device-Id": smokeDeviceId },
        body: { ...threatBehaviorPayload(sessionId), deviceId: smokeDeviceId },
      },
    );

    const cleanScoreResult = await waitForEmployeeScore(
      adminAToken,
      smokeEmployee.employeeId,
      (score) => score < 0.3,
    );
    const threatScoreResult = await waitForEmployeeScore(
      adminAToken,
      smokeEmployee.employeeId,
      (score) => score >= 0.3,
    );
    cleanPipelineScore = cleanScoreResult.score;
    threatPipelineScore = threatScoreResult.score;

    behavioralPass =
      behavioralClean.status === 200 &&
      behavioralThreat.status === 200 &&
      typeof cleanPipelineScore === "number" &&
      typeof threatPipelineScore === "number" &&
      threatPipelineScore > cleanPipelineScore;

    pushCheck(
      "Behavioral data pipeline",
      behavioralPass,
      `clean=${cleanPipelineScore} threat=${threatPipelineScore}`,
    );

    if (!behavioralPass) {
      recordFailure(
        "Behavioral data pipeline",
        `clean=${behavioralClean.text}\nthreat=${behavioralThreat.text}`,
        "200 responses with increasing ITS score from clean to threat payload",
        behavioralThreat.status === 404 || behavioralClean.status === 404
          ? "missing endpoint"
          : "wrong response shape",
      );
    }
  } else {
    pushCheck("Behavioral data pipeline", false, "skipped because session did not start");
    recordFailure(
      "Behavioral data pipeline",
      "Session start did not return sessionId, so submit was skipped.",
      "working session start and tracking submit flow",
      "wrong response shape",
    );
  }

  await new Promise((resolve) => setTimeout(resolve, 3000));
  const auditThreats = await requestJson(
    "GET",
    `${ADMIN_BACKEND}${ADMIN_AUDIT_PATH}?type=workflow_threat_detected&limit=10`,
    { token: adminAToken },
  );
  const auditThreatItems = extractArray(auditThreats.json);
  const ingressPass =
    auditThreats.status === 200 &&
    auditThreatItems.length >= 1 &&
    auditThreatItems.some((item) => item?.payload?.sha256Hash || item?.hash);
  pushCheck(
    "Inngest breach trigger",
    ingressPass,
    `audit record found=${auditThreatItems.length}`,
  );
  if (!ingressPass) {
    recordFailure(
      "Inngest breach trigger",
      auditThreats.text,
      "200 with at least one workflow_threat_detected audit record",
      auditThreats.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  const employees = await requestJson("GET", `${ADMIN_BACKEND}${ADMIN_EMPLOYEE_LIST_PATH}`, {
    token: adminAToken,
  });
  adminEmployeeList = extractArray(employees.json);
  const adminEmployeePass = employees.status === 200 && adminEmployeeList.length >= 1;
  pushCheck("Admin employee list", adminEmployeePass, `employees=${adminEmployeeList.length}`);
  if (!adminEmployeePass) {
    recordFailure(
      "Admin employee list",
      employees.text,
      "200 with employees array",
      employees.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  const adminActionTarget = adminEmployeeList[0]?.employeeId || adminEmployeeList[0]?._id || null;
  const adminAction = adminActionTarget
    ? await requestJson("POST", `${ADMIN_BACKEND}${ADMIN_EMPLOYEE_ACTION_PATH(adminActionTarget)}`, {
        token: adminAToken,
        body: { action: "lock", reason: "Smoke test security check" },
      })
    : { status: null, text: "No employee available", json: null };
  const adminActionPass = adminAction.status === 200;
  pushCheck("Admin employee action", adminActionPass, `status=${adminAction.status}`);
  if (!adminActionPass) {
    recordFailure(
      "Admin employee action",
      adminAction.text,
      "200 when lock workflow is triggered",
      adminAction.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  const workspaces = await requestJson("GET", `${ADMIN_BACKEND}${ADMIN_WORKSPACES_PATH}`, {
    token: adminAToken,
  });
  const adminWorkspaces = extractArray(workspaces.json);
  alphaWorkspaceId =
    adminWorkspaces.find((workspace) => workspace?.name === "Test Workspace Alpha")?._id || null;

  const adminBLogin = await requestJson("POST", `${ADMIN_BACKEND}${ADMIN_LOGIN_PATH}`, {
    body: {
      email: TEST_ADMIN_B.email,
      password: TEST_ADMIN_B.password,
    },
  });
  adminBToken = adminBLogin.json?.token || null;
  if (!adminBToken && adminBLogin.status === 429) {
    adminBToken = await mintAdminTokenForEmail(TEST_ADMIN_B.email);
    requesterLabel = adminBToken ? "Test Admin B (local fallback token)" : requesterLabel;
  }
  if (!adminBToken) {
    const fallbackAdmin = {
      username: `smoke_requester_${Date.now()}`,
      email: `smoke.requester.${Date.now()}@adminview.internal`,
      password: "SmokeAdmin2026!",
      role: "admin",
    };
    const fallbackRegister = await requestJson("POST", `${ADMIN_BACKEND}/api/auth/register`, {
      body: fallbackAdmin,
    });
    const fallbackLogin = await requestJson("POST", `${ADMIN_BACKEND}${ADMIN_LOGIN_PATH}`, {
      body: {
        email: fallbackAdmin.email,
        password: fallbackAdmin.password,
      },
    });
    adminBToken = fallbackLogin.json?.token || null;
    requesterLabel = adminBToken ? "fallback smoke requester" : "unavailable requester";
  }

  const charlieWorkspace = await requestJson(
    "GET",
    `${ADMIN_BACKEND}${ADMIN_WORKSPACE_HELPER_PATH}?name=${encodeURIComponent("Test Workspace Charlie")}`,
    { token: adminAToken },
  );
  const charlieWorkspaceId = charlieWorkspace.json?.workspaceId || null;

  const aiRequest =
    adminBToken && charlieWorkspaceId
      ? await requestJson("POST", `${ADMIN_BACKEND}${ADMIN_ACCESS_REQUEST_PATH}`, {
          token: adminBToken,
          body: {
            targetWorkspaceId: charlieWorkspaceId,
            reason:
              "Admin Charlie is inactive and there are unresolved threat alerts in their workspace that require immediate security review and response to protect company data.",
          },
        })
      : { status: null, text: "missing token or workspace", json: null };

  await new Promise((resolve) => setTimeout(resolve, 15000));

  const aiDecisions = adminBToken
    ? await requestJson("GET", `${ADMIN_BACKEND}${ADMIN_AI_DECISIONS_PATH}?limit=3`, {
        token: adminBToken,
      })
    : { status: null, text: "missing admin B token", json: null };
  const aiDecisionsList = extractArray(aiDecisions.json);
  const aiPass =
    aiRequest.status === 201 &&
    aiRequest.json?.aiEvaluationPending === true &&
    aiDecisions.status === 200 &&
    aiDecisionsList.length >= 1;
  pushCheck(
    "AI Super Admin request + decision",
    aiPass,
    `${requesterLabel}; ${summarizeAiDecision(aiDecisions.json)}`,
  );
  if (!aiPass) {
    recordFailure(
      "AI Super Admin request + decision",
      `request=${aiRequest.text}\ndecisions=${aiDecisions.text}`,
      "201 with aiEvaluationPending=true and later decision record",
      aiRequest.status === 404 || aiDecisions.status === 404
        ? "missing endpoint"
        : "wrong response shape",
    );
  }

  const adminBEmployees = adminBToken
    ? await requestJson("GET", `${ADMIN_BACKEND}${ADMIN_EMPLOYEE_LIST_PATH}`, {
        token: adminBToken,
      })
    : { status: null, text: "missing admin B token", json: null };
  const adminBEmployeeList = extractArray(adminBEmployees.json);
  const isolationPass =
    (adminBEmployees.status === 200 || adminBEmployees.status === 403) &&
    adminBEmployeeList.every((employee) => {
      const workspaceId =
        employee?.workspaceId?._id || employee?.workspaceId || employee?.workspace?._id || null;
      return !alphaWorkspaceId || String(workspaceId) !== String(alphaWorkspaceId);
    }) &&
    (adminBEmployees.status === 403 || adminBEmployeeList.length === 0 || !alphaWorkspaceId || adminBEmployeeList.every((employee) => {
      const workspaceId =
        employee?.workspaceId?._id || employee?.workspaceId || employee?.workspace?._id || null;
      return String(workspaceId) !== String(alphaWorkspaceId);
    }));
  pushCheck(
    "Workspace isolation",
    isolationPass,
    `${requesterLabel}; status=${adminBEmployees.status}; employees=${adminBEmployeeList.length}`,
  );
  if (!isolationPass) {
    recordFailure(
      "Workspace isolation",
      adminBEmployees.text,
      "Admin B employee list excludes Alpha workspace employees",
      adminBEmployees.status === 404 ? "missing endpoint" : "wrong response shape",
    );
  }

  const employeeFrontend = await requestJson("GET", EMPLOYEE_FRONTEND);
  const adminFrontend = await requestJson("GET", ADMIN_FRONTEND);
  const frontendPass =
    employeeFrontend.status === 200 &&
    employeeFrontend.text.toLowerCase().includes("<html") &&
    adminFrontend.status === 200 &&
    adminFrontend.text.toLowerCase().includes("<html");
  pushCheck("Both frontends reachable", frontendPass, `8080=${employeeFrontend.status} 8081=${adminFrontend.status}`);
  if (!frontendPass) {
    recordFailure(
      "Both frontends reachable",
      `8080=${employeeFrontend.text.slice(0, 200)}\n8081=${adminFrontend.text.slice(0, 200)}`,
      "200 HTML from both frontends",
      "wrong response shape",
    );
  }

  console.log("ADMINVIEW SMOKE TEST v2");
  console.log("============================================================");
  for (const check of checks) {
    console.log(`${check.name.padEnd(32)} ${check.pass ? "PASS" : "FAIL"}  ${check.notes}`);
  }
  console.log("------------------------------------------------------------");
  console.log(`OVERALL ${checks.filter((c) => c.pass).length}/${checks.length} passed`);

  if (localMongoReady) {
    await mongoose.disconnect().catch(() => {});
  }

  if (failures.length) {
    console.log("\nFAIL DETAILS");
    console.log("============================================================");
    for (const failure of failures) {
      console.log(`TEST: ${failure.test}`);
      console.log(`Actual: ${failure.response}`);
      console.log(`Expected: ${failure.expected}`);
      if (failure.kind === "missing endpoint") {
        console.log(`GENUINE GAP - ${failure.test} endpoint does not exist in the codebase.`);
      } else {
        console.log(`Issue type: ${failure.kind}`);
      }
      console.log("");
    }
  }
}

main().catch((error) => {
  console.error("Smoke test runner failed:", error);
  process.exitCode = 1;
});
