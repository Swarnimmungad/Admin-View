import test from "node:test";
import assert from "node:assert/strict";
import { filterEmployeesForCards } from "../lib/employeeSearch.js";

test("employee search utility filters by employeeId and name", () => {
  const employees = [
    { employeeId: "EMP-2026-000111", name: "Alice Carter" },
    { employeeId: "EMP-2026-000222", name: "Bob Singh" },
  ];

  assert.equal(filterEmployeesForCards(employees, "").length, 2);
  assert.equal(filterEmployeesForCards(employees, "000222").length, 1);
  assert.equal(filterEmployeesForCards(employees, "alice").length, 1);
  assert.equal(filterEmployeesForCards(employees, "missing").length, 0);
});
