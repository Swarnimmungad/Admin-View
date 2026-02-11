import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPLOYEE_ID_REGEX,
  generateEmployeeId,
  createUniqueEmployeeId,
} from "../utils/employeeId.js";

test("generateEmployeeId returns EMP-YYYY-XXXXXX format", () => {
  const id = generateEmployeeId(2026);
  assert.match(id, EMPLOYEE_ID_REGEX);
  assert.match(id, /^EMP-2026-\d{6}$/);
});

test("createUniqueEmployeeId retries until unique id is found", async () => {
  const seen = new Set(["EMP-2026-000001", "EMP-2026-000002"]);
  const originalRandom = Math.random;
  const values = [0, 0.000002, 0.5];
  let idx = 0;
  Math.random = () => values[Math.min(idx++, values.length - 1)];

  const id = await createUniqueEmployeeId(async (candidate) =>
    seen.has(candidate),
    20,
    2026
  );

  Math.random = originalRandom;
  assert.equal(id, "EMP-2026-500000");
});
