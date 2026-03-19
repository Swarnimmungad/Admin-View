export const TEST_ADMIN_A = {
  email: "testadmin.a@adminview.internal",
  password: "AdminView_TestA_2026!",
  label: "Test Admin Alpha (workspace owner)",
};

export const TEST_ADMIN_B = {
  email: "testadmin.b@adminview.internal",
  password: "AdminView_TestB_2026!",
  label: "Test Admin Beta (access requester)",
};

export const TEST_ADMIN_C = {
  email: "testadmin.c@adminview.internal",
  password: "AdminView_TestC_2026!",
  label: "Test Admin Charlie (inactive - AI Super Admin test)",
};

export const ADMIN_BACKEND =
  process.env.ADMIN_BACKEND_URL || "http://localhost:5001";
