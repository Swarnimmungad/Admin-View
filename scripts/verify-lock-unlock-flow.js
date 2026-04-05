const ADMIN_BASE_URL = process.env.ADMIN_BASE_URL || "http://localhost:5001";
const EMPLOYEE_BASE_URL =
  process.env.EMPLOYEE_BASE_URL || "http://localhost:5000";
const ADMIN_EMAIL =
  process.env.ADMIN_EMAIL || "testadmin.a@adminview.internal";
const ADMIN_PASSWORD =
  process.env.ADMIN_PASSWORD || "AdminView_TestA_2026!";

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

async function main() {
  const login = await fetchJson(`${ADMIN_BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
    }),
  });

  if (!login.response.ok || !login.body?.token) {
    throw new Error(`Admin login failed: ${login.response.status}`);
  }

  const authHeaders = { Authorization: `Bearer ${login.body.token}` };

  const employees = await fetchJson(`${ADMIN_BASE_URL}/api/employees`, {
    headers: authHeaders,
  });
  const employeeList = Array.isArray(employees.body?.employees)
    ? employees.body.employees
    : [];
  if (employeeList.length === 0) {
    throw new Error("No employees available for lock verification");
  }

  const employeeId = employeeList[0].employeeId;

  const lock = await fetchJson(
    `${ADMIN_BASE_URL}/api/admin/employee/${encodeURIComponent(employeeId)}/action`,
    {
      method: "POST",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "lock",
        reason: "Automated lock/unlock verification",
      }),
    },
  );

  const unlock = await fetchJson(
    `${EMPLOYEE_BASE_URL}/api/employee/verify-unlock-code`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        employeeId,
        code: lock.body?.code,
      }),
    },
  );

  await new Promise((resolve) => setTimeout(resolve, 2500));

  const lockStatus = await fetchJson(
    `${ADMIN_BASE_URL}/api/admin/employee/${encodeURIComponent(employeeId)}/lock-status`,
    {
      headers: authHeaders,
    },
  );

  const pass =
    lock.response.ok &&
    unlock.response.ok &&
    unlock.body?.valid === true &&
    lockStatus.response.ok &&
    lockStatus.body?.isLocked === false;

  const result = {
    employeeId,
    lock: { status: lock.response.status, body: lock.body },
    unlock: { status: unlock.response.status, body: unlock.body },
    lockStatus: { status: lockStatus.response.status, body: lockStatus.body },
    pass,
  };

  console.log(JSON.stringify(result, null, 2));

  if (!pass) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(
    JSON.stringify(
      {
        pass: false,
        error: error.message,
      },
      null,
      2,
    ),
  );
  process.exit(1);
});
