import test from "node:test";
import assert from "node:assert/strict";
import AuditService from "../services/AuditService.js";

test("audit hash chains prevHash", async () => {
  const fakeModel = {
    findOne: () => ({
      sort: () => ({
        lean: async () => ({ hash: "prevhash" }),
      }),
    }),
    create: async (payload) => payload,
  };

  const service = new AuditService(fakeModel);
  const entry = await service.log({
    action: "case_created",
    actorId: "admin1",
    resourceType: "case",
    resourceId: "case_1",
  });

  assert.equal(entry.prevHash, "prevhash");
  assert.ok(entry.hash);
  assert.equal(entry.action, "case_created");
});
