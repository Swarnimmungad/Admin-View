import test from "node:test";
import assert from "node:assert/strict";
import UserRole from "../models/UserRole.js";
import { resolvePermissions } from "../middleware/rbac.js";

test("resolvePermissions merges direct and role permissions", async () => {
  const originalFind = UserRole.find;
  UserRole.find = () => ({
    populate: () => ({
      lean: async () => [{ roleId: { permissions: ["view_cases"] } }],
    }),
  });

  const perms = await resolvePermissions({ _id: "1", permissions: ["view_evidence"] });
  assert.ok(perms.has("view_cases"));
  assert.ok(perms.has("view_evidence"));

  UserRole.find = originalFind;
});
