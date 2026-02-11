import test from "node:test";
import assert from "node:assert/strict";
import {
  generateEmployeeId,
  createUniqueEmployeeId,
} from "../utils/employeeId.js";

test("generateEmployeeId returns EMP-xxxxx format", () => {
  const id = generateEmployeeId();
  assert.match(id, /^EMP-\d{5}$/);
});

test("createUniqueEmployeeId retries until unique id is found", async () => {
  const seen = new Set(["EMP-10000", "EMP-10001"]);
  const originalRandom = Math.random;
  const values = [0, 0.00002, 0.5];
  let idx = 0;
  Math.random = () => values[Math.min(idx++, values.length - 1)];

  const id = await createUniqueEmployeeId(async (candidate) =>
    seen.has(candidate)
  );

  Math.random = originalRandom;
  assert.equal(id, "EMP-55000");
});

