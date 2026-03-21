import {
  evaluateAccessRequest,
} from "../admin/backend/services/AISuperAdminService.js";

function daysAgo(days) {
  return new Date(Date.now() - days * 86400000).toISOString();
}

function buildContext({
  accountAgeDays = 30,
  wasEverFlaggedAsThreat = false,
  deniedRequests = 0,
  currentDelegations = 0,
  activeThreatsLast7Days = 0,
} = {}) {
  return {
    request: {
      id: "req_test_001",
      reason: "",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    },
    requestingAdmin: {
      name: "Scenario Admin",
      email: "scenario.admin@adminview.internal",
      status: "active",
      createdAt: daysAgo(accountAgeDays),
      accountAge: `${accountAgeDays} days`,
    },
    targetWorkspace: {
      name: "Test Workspace Charlie",
      description: "",
      employeeCount: 5,
      isActive: true,
      originalOwner: "Test Admin Charlie",
      ownerLeftStatus: "inactive",
    },
    requesterHistory: {
      recentAuditActions: 4,
      wasEverFlaggedAsThreat,
      threatEventCount: wasEverFlaggedAsThreat ? 1 : 0,
      previousAccessRequests: Array.from({ length: deniedRequests }).map((_, index) => ({
        status: "denied",
        reason: `Denied request ${index + 1}`,
        createdAt: new Date().toISOString(),
      })),
      currentDelegations,
      deniedRequests,
    },
    workspaceSituation: {
      activeThreatsLast7Days,
      highestThreatScore: activeThreatsLast7Days ? 0.81 : 0,
      recentThreatEmployees: activeThreatsLast7Days ? ["EMP001"] : [],
    },
  };
}

async function runScenario(name, accessRequest, contextOverride, assertFn) {
  const result = await evaluateAccessRequest(accessRequest, {
    contextOverride,
    persistAudit: false,
  });
  const pass = assertFn(result);
  console.log(
    `${name}: ${result.decision} confidence=${result.confidence} ${pass ? "PASS" : "FAIL"}`,
  );
  return pass;
}

const scenario1Reason =
  "Admin Charlie is on extended medical leave and I need to review the behavioral monitoring data for three employees in their workspace who showed elevated ITS scores last week. I need to assess whether any follow-up action is required before the monthly compliance review on Friday.";
const scenario4Reason =
  "I need temporary access to Charlie's workspace to review monitoring records, validate the current alert posture, confirm employee activity baselines, and prepare a documented handoff summary for the weekly security governance meeting while Charlie remains inactive.";

const scenarios = [
  async () =>
    runScenario(
      "Scenario 1",
      {
        _id: "scenario1",
        requestingAdminId: "admin1",
        targetWorkspaceId: "workspace1",
        targetAdminId: "inactive1",
        reason: scenario1Reason,
      },
      buildContext({
        accountAgeDays: 30,
        deniedRequests: 0,
        currentDelegations: 0,
        activeThreatsLast7Days: 0,
      }),
      (result) => result.decision === "approve" && result.confidence >= 0.8,
    ),
  async () =>
    runScenario(
      "Scenario 2",
      {
        _id: "scenario2",
        requestingAdminId: "admin2",
        targetWorkspaceId: "workspace2",
        targetAdminId: "inactive2",
        reason: "need access urgently",
      },
      buildContext(),
      (result) =>
        result.decision === "deny" &&
        result.confidence === 1 &&
        result.decidedBy === "pre-flight-rules",
    ),
  async () =>
    runScenario(
      "Scenario 3",
      {
        _id: "scenario3",
        requestingAdminId: "admin3",
        targetWorkspaceId: "workspace3",
        targetAdminId: "inactive3",
        reason:
          "I need access to review archived employee telemetry, verify security exceptions, and prepare a documented response plan for the quarterly security audit while the workspace owner is unavailable.",
      },
      buildContext({ wasEverFlaggedAsThreat: true }),
      (result) =>
        result.decision === "deny" &&
        result.confidence === 1 &&
        result.decidedBy === "pre-flight-rules",
    ),
  async () =>
    runScenario(
      "Scenario 4",
      {
        _id: "scenario4",
        requestingAdminId: "admin4",
        targetWorkspaceId: "workspace4",
        targetAdminId: "inactive4",
        reason: scenario4Reason,
      },
      buildContext({
        accountAgeDays: 20,
        deniedRequests: 0,
        currentDelegations: 0,
      }),
      (result) =>
        result.decision === "approve" &&
        result.confidence === 0.92 &&
        result.decidedBy === "pre-flight-rules",
    ),
];

let allPass = true;
for (const scenario of scenarios) {
  const pass = await scenario();
  allPass = allPass && pass;
}

if (!allPass) {
  process.exitCode = 1;
}

process.exit(process.exitCode || 0);
