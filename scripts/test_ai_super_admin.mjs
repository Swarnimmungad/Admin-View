import {
  ADMIN_BACKEND,
  TEST_ADMIN_B,
  TEST_ADMIN_C,
} from "./testCredentials.mjs";

async function login({ email, password }) {
  const response = await fetch(`${ADMIN_BACKEND}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const body = await response.json();
  if (!response.ok || !body?.token) {
    throw new Error(`Login failed for ${email}: ${JSON.stringify(body)}`);
  }
  return body.token;
}

async function api(path, token, options = {}) {
  const response = await fetch(`${ADMIN_BACKEND}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

function latestRequestForWorkspace(requests, workspaceId, reason) {
  return (requests || []).find(
    (request) =>
      String(request.targetWorkspaceId?._id || request.targetWorkspaceId) ===
        String(workspaceId) && (!reason || request.reason === reason),
  );
}

const checks = [];
const addCheck = (name, pass) => checks.push({ name, pass });

try {
  const tokenB = await login(TEST_ADMIN_B);

  const workspaceRes = await api("/api/admin/test/get-workspace-id", tokenB, {
    method: "POST",
    body: JSON.stringify({
      primaryAdminEmail: TEST_ADMIN_C.email,
      workspaceName: "Test Workspace Charlie",
    }),
  });
  const workspaceId = workspaceRes.body?.workspaceId;
  if (!workspaceId) {
    throw new Error("Could not resolve Charlie workspace ID");
  }

  const strongReason =
    "Admin Charlie is on extended leave and there are 3 unresolved high-risk threat alerts in their workspace requiring immediate investigation and response.";
  const submitRes = await api("/api/workspace-access/request", tokenB, {
    method: "POST",
    body: JSON.stringify({
      targetWorkspaceId: workspaceId,
      reason: strongReason,
    }),
  });
  addCheck(
    "aiEvaluationPending on submit",
    submitRes.response.status === 201 && submitRes.body?.aiEvaluationPending === true,
  );

  await new Promise((resolve) => setTimeout(resolve, 10000));

  const myRequestsRes = await api("/api/workspace-access/my-requests", tokenB);
  const strongRequest = latestRequestForWorkspace(
    myRequestsRes.body?.requests,
    workspaceId,
    strongReason,
  );

  const aiDecisionsRes = await api("/api/workspace-access/ai-decisions?limit=20", tokenB);
  const aiDecision = (aiDecisionsRes.body?.decisions || []).find(
    (decision) => decision.requestId === submitRes.body?.requestId,
  );

  console.log(
    `Initial AI request status: ${strongRequest?.status || "not_found"} | AI decision: ${aiDecision?.decision || "not_found"}`,
  );

  const shaPass = /^[a-f0-9]{64}$/i.test(String(aiDecision?.sha256Hash || ""));
  addCheck("AI decision written to audit trail", Boolean(aiDecision));
  addCheck("sha256Hash present", shaPass);
  addCheck("Confidence score present", Number.isFinite(Number(aiDecision?.confidence)));

  const weakReason = "need access";
  const weakSubmitRes = await api("/api/workspace-access/request", tokenB, {
    method: "POST",
    body: JSON.stringify({
      targetWorkspaceId: workspaceId,
      reason: weakReason,
    }),
  });
  if (weakSubmitRes.response.status !== 201) {
    throw new Error(`Weak reason request failed: ${JSON.stringify(weakSubmitRes.body)}`);
  }

  await new Promise((resolve) => setTimeout(resolve, 10000));

  const updatedRequestsRes = await api("/api/workspace-access/my-requests", tokenB);
  const weakRequest = latestRequestForWorkspace(
    updatedRequestsRes.body?.requests,
    workspaceId,
    weakReason,
  );
  addCheck("Vague reason correctly denied", weakRequest?.status === "denied");

  console.log("| Check | PASS/FAIL |");
  console.log("| --- | --- |");
  for (const check of checks) {
    console.log(`| ${check.name} | ${check.pass ? "PASS" : "FAIL"} |`);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
