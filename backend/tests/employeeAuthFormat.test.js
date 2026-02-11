import test from "node:test";
import assert from "node:assert/strict";
import { EMPLOYEE_ID_REGEX } from "../utils/employeeId.js";

test("employee id format accepts EMP-YYYY-XXXXXX", () => {
  assert.equal(EMPLOYEE_ID_REGEX.test("EMP-2026-000123"), true);
  assert.equal(EMPLOYEE_ID_REGEX.test("emp-2026-000123"), false);
  assert.equal(EMPLOYEE_ID_REGEX.test("EMP-2026-123"), false);
  assert.equal(EMPLOYEE_ID_REGEX.test("EMP-26-000123"), false);
});
