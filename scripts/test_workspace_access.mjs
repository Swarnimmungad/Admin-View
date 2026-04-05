import {
  ADMIN_BACKEND as BACKEND,
  TEST_ADMIN_A,
  TEST_ADMIN_B,
} from "./testCredentials.mjs";

async function loginWithRetry(email, password, label, maxAttempts = 3) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await fetch(`${BACKEND}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    const body = await response.json().catch(() => null);
    if (response.status === 429) {
      const waitMs = attempt * 2000;
      console.log(`[${label}] Rate limited, waiting ${waitMs}ms...`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      continue;
    }

    if (!response.ok || !body?.token) {
      console.log(`[${label}] Login failed: ${response.status}`);
      return null;
    }

    return body.token || body.accessToken;
  }
  console.log(`[${label}] All login attempts failed`);
  return null;
}

async function api(path, token, options = {}) {
  const response = await fetch(`${BACKEND}${path}`, {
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

const checks = [];
const pushCheck = (name, pass) => checks.push({ name, pass });

try {
  const tokenA = await loginWithRetry(TEST_ADMIN_A.email, TEST_ADMIN_A.password, "Admin A");
  const tokenB = await loginWithRetry(TEST_ADMIN_B.email, TEST_ADMIN_B.password, "Admin B");
  if (!tokenA || !tokenB) {
    throw new Error("Could not authenticate both test admins.");
  }

  // Reset prior delegated access so repeated validation runs start from
  // a clean isolation state.
  const existingDelegatedRes = await api("/api/workspace-access/my-delegated", tokenB);
  const existingDelegated = existingDelegatedRes.body?.delegatedAccess || [];
  for (const access of existingDelegated) {
    if (access?._id) {
      await api(`/api/workspace-access/delegated/${access._id}`, tokenB, {
        method: "DELETE",
      });
    }
  }

  const workspacesARes = await api("/api/workspaces/mine", tokenA);
  const workspacesBRes = await api("/api/workspaces/mine", tokenB);
  const workspacesA = workspacesARes.body?.workspaces || [];
  const workspaceA = workspacesA.find(
    (workspace) => workspace.name === "Test Workspace Alpha",
  );
  const workspaceBIds = new Set(
    (workspacesBRes.body?.workspaces || []).map((workspace) => String(workspace._id)),
  );

  const employeesARes = await api("/api/employees", tokenA);
  const employeesBRes = await api("/api/employees", tokenB);
  const employeeIdsA = new Set(
    (employeesARes.body?.employees || []).map((employee) => employee.employeeId),
  );
  const employeeIdsBBefore = new Set(
    (employeesBRes.body?.employees || []).map((employee) => employee.employeeId),
  );

  const isolationPass =
    workspaceA &&
    !workspaceBIds.has(String(workspaceA._id)) &&
    [...employeeIdsA].every((employeeId) => !employeeIdsBBefore.has(employeeId));
  pushCheck("Workspace isolation enforced", isolationPass);

  const requestRes = await api("/api/workspace-access/request", tokenB, {
    method: "POST",
    body: JSON.stringify({
      targetWorkspaceId: workspaceA._id,
      reason:
        "Admin A is on leave and there is an active threat alert requiring immediate review.",
    }),
  });
  const requestId = requestRes.body?.requestId;
  pushCheck("Access request created", requestRes.response.status === 201 && Boolean(requestId));

  const tokenRes = await api("/api/admin/test/get-access-token", tokenB, {
    method: "POST",
    body: JSON.stringify({ requestId }),
  });
  const approvalToken = tokenRes.body?.approvalToken;

  const respondRes = await fetch(
    `${BACKEND}/api/workspace-access/respond?token=${encodeURIComponent(approvalToken)}&action=approve`,
  );
  const respondHtml = await respondRes.text();
  const approvalPass = respondRes.ok && respondHtml.includes("Access approved");
  pushCheck("Email approval flow simulated", approvalPass);

  const employeesBAfterRes = await api("/api/employees", tokenB);
  const employeeIdsBAfter = new Set(
    (employeesBAfterRes.body?.employees || []).map((employee) => employee.employeeId),
  );
  const delegatedPass = [...employeeIdsA].some((employeeId) => employeeIdsBAfter.has(employeeId));
  pushCheck("Delegated access works", delegatedPass);

  const auditRes = await api("/api/audit?type=workspace_access_granted&limit=20", tokenA);
  const auditItems = auditRes.body?.items || [];
  const auditPass = auditItems.some(
    (item) =>
      item.type === "workspace_access_granted" &&
      item.payload?.targetWorkspaceId === String(workspaceA._id),
  );
  pushCheck("Audit trail written", auditPass);

  console.log("| Check | PASS/FAIL |");
  console.log("| --- | --- |");
  for (const check of checks) {
    console.log(`| ${check.name} | ${check.pass ? "PASS" : "FAIL"} |`);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
