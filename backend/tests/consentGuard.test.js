import test from "node:test";
import assert from "node:assert/strict";
import { consentGuard } from "../middleware/consentGuard.js";
import ConsentService from "../services/ConsentService.js";
import AuditService from "../services/AuditService.js";

test("consentGuard blocks when consent is missing", async () => {
  const originalGet = ConsentService.prototype.getConsent;
  const originalAudit = AuditService.prototype.log;
  ConsentService.prototype.getConsent = async () => ({
    consentEnabled: false,
    scopes: { screenshots: false },
  });
  AuditService.prototype.log = async () => ({ ok: 1 });

  global.configStore = {
    get: () => ({ consent: { consent_required_for_login: true, policyVersion: "v1" } }),
  };

  const req = {
    employee: { orgId: "org1", employeeId: "u1", department: "d1" },
    header: () => "dev1",
    query: {},
    body: {},
    ip: "127.0.0.1",
    get: () => "agent",
  };
  let statusCode = 200;
  const res = {
    status: (code) => {
      statusCode = code;
      return {
        json: () => null,
      };
    },
  };
  let nextCalled = false;
  const next = () => {
    nextCalled = true;
  };

  await consentGuard(req, res, next);
  assert.equal(statusCode, 403);
  assert.equal(nextCalled, false);

  ConsentService.prototype.getConsent = originalGet;
  AuditService.prototype.log = originalAudit;
});
