import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const REPORT_DIR = path.join(ROOT, "validation_report");
const PLATFORM_REPORT = path.join(REPORT_DIR, "platform_validation.json");

fs.mkdirSync(REPORT_DIR, { recursive: true });

const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), "utf8");
const exists = (relPath) => fs.existsSync(path.join(ROOT, relPath));

const report = {
  generatedAt: new Date().toISOString(),
  routeInventory: {},
  services: {},
  staticChecks: {},
  security: {},
  environment: {},
  frontend: {},
  agent: {},
  inngest: {},
  apiChecks: {},
};

const parseRoutes = (source, file) => {
  const routes = [];
  const regex = /router\.(get|post|put|patch|delete)\(\s*["'`](.+?)["'`]/g;
  let match;
  while ((match = regex.exec(source))) {
    routes.push({
      method: match[1].toUpperCase(),
      path: match[2],
      file,
    });
  }
  return routes;
};

const employeeRouteFiles = [
  "backend/routes/auth.js",
  "backend/routes/employee.js",
  "backend/routes/tracking.js",
  "backend/routes/agentRoutes.js",
  "backend/routes/consent.js",
  "backend/routes/artifacts.js",
  "backend/routes/security.js",
  "backend/routes/internalSession.js",
  "backend/routes/automation.js",
];

const adminRouteFiles = [
  "admin/backend/routes/adminAuth.js",
  "admin/backend/routes/employee.js",
  "admin/backend/routes/employeeActions.js",
  "admin/backend/routes/monitoring.js",
  "admin/backend/routes/reports.js",
  "admin/backend/routes/audit.js",
  "admin/backend/routes/alerts.js",
  "admin/backend/routes/analytics.js",
  "admin/backend/routes/sessionReplay.js",
  "admin/backend/routes/aiAssistant.js",
  "admin/backend/routes/config.js",
  "admin/backend/routes/evidence.js",
  "admin/backend/routes/cases.js",
  "admin/backend/routes/visual.js",
  "admin/backend/routes/metrics.js",
];

report.routeInventory.employee = employeeRouteFiles.flatMap((file) => parseRoutes(read(file), file));
report.routeInventory.admin = adminRouteFiles.flatMap((file) => parseRoutes(read(file), file));

async function request(method, url, body, headers = {}) {
  const init = {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const response = await fetch(url, init);
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: response.status, body: json };
}

const serviceChecks = [
  { name: "employee-backend", url: "http://localhost:5000/health" },
  { name: "admin-backend", url: "http://localhost:5001/health" },
  { name: "ml-service", url: "http://localhost:8000/health" },
];

for (const service of serviceChecks) {
  try {
    const result = await request("GET", service.url);
    report.services[service.name] = {
      status: result.status,
      ok: result.status === 200,
      body: result.body,
    };
  } catch (error) {
    report.services[service.name] = {
      status: null,
      ok: false,
      error: error.message,
    };
  }
}

const mlServiceSource = read("backend/ml_model_server/ml_model_server.py");
report.staticChecks.mlEndpoints = {
  health: /@app\.route\("\/health"/.test(mlServiceSource),
  predict: /@app\.route\("\/predict"/.test(mlServiceSource),
  predictSingle: /@app\.route\("\/predict\/single"/.test(mlServiceSource),
  forecast: /@app\.route\("\/forecast"/.test(mlServiceSource),
  featureImportance: /@app\.route\("\/feature-importance"/.test(mlServiceSource),
};

report.staticChecks.geminiModel = {
  file: "backend/services/screenAnalysisAgent.js",
  usesGemini20Flash: read("backend/services/screenAnalysisAgent.js").includes("gemini-2.0-flash"),
};

const groqSummarySource = read("admin/backend/services/SessionSummarizerService.js");
const aiAssistantSource = read("admin/backend/routes/aiAssistant.js");
report.staticChecks.groq = {
  summarizerUsesSdk: groqSummarySource.includes("new Groq("),
  summarizerHasRetry: groqSummarySource.includes("callGroqWithRetry"),
  aiAssistantUsesSdk: aiAssistantSource.includes("new Groq("),
  aiAssistantHandles429: aiAssistantSource.includes("rateLimited"),
};

const agentSource = read("backend/agent/windows_mvp_agent.py");
const requiredAgentSignals = [
  "typing_speed",
  "mouse_speed",
  "copy_paste",
  "terminal",
  "usb",
  "session_duration",
  "presence",
  "screenshot",
];
report.agent = {
  lockRoute: agentSource.includes('"/action/lock"') || agentSource.includes("'/action/lock'"),
  shutdownRoute: agentSource.includes('"/action/shutdown"') || agentSource.includes("'/action/shutdown'"),
  alertRoute: agentSource.includes('"/action/alert"') || agentSource.includes("'/action/alert'"),
  lockWorkStation: agentSource.includes("LockWorkStation"),
  shutdownDelay30: agentSource.includes("30") && /shutdown/i.test(agentSource),
  retryHandling: /try:([\s\S]{0,600})except/i.test(agentSource),
  signalPresence: Object.fromEntries(
    requiredAgentSignals.map((signal) => [signal, agentSource.toLowerCase().includes(signal.toLowerCase())])
  ),
};

const inngestSource = read("admin/backend/inngest/functions.js");
report.inngest = {
  hasLockWorkflow: /lock/i.test(inngestSource),
  hasShutdownWorkflow: /shutdown/i.test(inngestSource),
  hasEmailWorkflow: /email/i.test(inngestSource),
  hasAuditWorkflow: /audit/i.test(inngestSource),
};

const adminFrontendPackage = JSON.parse(read("admin/frontend/package.json"));
const employeeDashboardSource = read("admin/frontend/app/admin/app/employees/[employeeId]/page.tsx");
const employeeFrontendDashboardSource = read("frontend/app/employee/dashboard/page.tsx");
report.frontend = {
  lightweightChartsInstalled: Boolean(adminFrontendPackage.dependencies?.["lightweight-charts"]),
  candlestickComponentExists: exists("admin/frontend/components/its-score-chart.tsx"),
  sessionSummaryPanel: employeeDashboardSource.includes("Session Replay Summary"),
  moodAnalysisPanel: employeeDashboardSource.includes("Mood Analysis"),
  geminiScreenPanel: employeeDashboardSource.includes("AI Screen Analysis"),
  actionControls: employeeDashboardSource.includes("Lock Screen") && employeeDashboardSource.includes("Shutdown PC"),
  employeeAlertBanner: employeeFrontendDashboardSource.includes("Message from Administrator"),
  adminPollingOrRealtime: employeeDashboardSource.includes("setInterval") || employeeDashboardSource.includes("WebSocket"),
};

const grep = (pattern, filesGlob) => {
  try {
    return execFileSync("rg", ["-n", pattern, ...filesGlob], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
};

report.security = {
  jwtSecretsUseEnv: !/JWT_SECRET\s*[:=]\s*["'][^"']+["']/.test(
    grep("JWT_SECRET|jwt_secret|secret:", ["backend", "admin/backend"])
  ),
  apiKeysLeakedInSource: grep("AIza|gsk_", [
    "--glob",
    "!**/.env",
    "--glob",
    "!**/.env.example",
    "backend",
    "admin",
    "frontend",
  ]),
  bcryptUsage: {
    employee: grep("bcrypt", ["backend"]),
    admin: grep("bcrypt", ["admin/backend"]),
  },
  corsConfigured: {
    employee: grep("cors", ["backend/server.js", "backend"]),
    admin: grep("cors", ["admin/backend/server.js", "admin/backend"]),
  },
  rateLimitConfigured: {
    employee: grep("rateLimit|express-rate-limit", ["backend"]),
    admin: grep("rateLimit|express-rate-limit", ["admin/backend"]),
  },
};

const envFiles = [
  "backend/.env.example",
  "admin/backend/.env.example",
  "backend/ml_model_server/.env.example",
  "frontend/.env.example",
  "admin/frontend/.env.example",
];

report.environment.examples = Object.fromEntries(envFiles.map((file) => [file, exists(file)]));
report.environment.gitignoreHasEnv = read(".gitignore").includes(".env");
report.environment.requiredVars = {
  backend: ["MONGODB_URI", "JWT_SECRET", "ML_MODEL_ENDPOINT", "GEMINI_API_KEY", "PORT"].map((key) => ({
    key,
    present: read("backend/.env.example").includes(`${key}=`),
  })),
  adminBackend: ["MONGODB_URI", "JWT_SECRET", "GROQ_API_KEY", "RESEND_API_KEY", "INNGEST_EVENT_KEY", "INNGEST_SIGNING_KEY", "PORT"].map((key) => ({
    key,
    present: read("admin/backend/.env.example").includes(`${key}=`),
  })),
  mlService: ["PORT"].map((key) => ({
    key,
    present: read("backend/ml_model_server/.env.example").includes(`${key}=`),
  })),
};

if (report.services["employee-backend"].ok) {
  try {
    report.apiChecks.employeeApiRoot = await request("GET", "http://localhost:5000/api");
  } catch (error) {
    report.apiChecks.employeeApiRoot = { error: error.message };
  }
}

if (report.services["admin-backend"].ok) {
  try {
    report.apiChecks.adminHealth = await request("GET", "http://localhost:5001/health");
  } catch (error) {
    report.apiChecks.adminHealth = { error: error.message };
  }
}

fs.writeFileSync(PLATFORM_REPORT, JSON.stringify(report, null, 2));
console.log(`Platform validation report written to ${PLATFORM_REPORT}`);
