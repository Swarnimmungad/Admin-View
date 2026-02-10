import test from "node:test";
import assert from "node:assert/strict";
import ScoringService from "../services/ScoringService.js";

test("scoring computes ensemble score", async () => {
  const fakeEventModel = {
    find: () => ({
      sort: () => ({
        limit: () => ({
          lean: async () => [
            { network: { bytes_out: 10 }, file_action: { count: 1 }, usb: { bytes_written: 0 } },
            { network: { bytes_out: 12 }, file_action: { count: 2 }, usb: { bytes_written: 0 } },
          ],
        }),
      }),
    }),
  };
  const created = [];
  const fakeRiskModel = { create: async (v) => created.push(v) };

  const service = new ScoringService({
    EventModel: fakeEventModel,
    RiskScoreModel: fakeRiskModel,
  });

  const event = {
    org_id: "default",
    user_id: "u1",
    device_id: "d1",
    ts: new Date(),
    rule_signals: [{ severity: "high" }],
    network: { bytes_out: 200 },
    file_action: { count: 10 },
    usb: { bytes_written: 0 },
    itsScore: 0.6,
  };

  const risk = await service.scoreEvent(event, {
    ensemble: { weights: { rf: 0.4, anomaly: 0.3, rules: 0.3 } },
  });

  assert.ok(risk.score >= 0);
  assert.equal(created.length, 1);
});
