import test from "node:test";
import assert from "node:assert/strict";
import { computeHeadPoseBoost } from "../services/headPoseBoostService.js";

test("HEAD_DOWN + 130 KPM + 45s returns expected layer2 and layer3 boosts", () => {
  const result = computeHeadPoseBoost(
    {
      postureLabel: "HEAD_DOWN",
      eyesLookingDown: false,
      sustainedHeadDownSeconds: 45,
    },
    { keystrokesPerMinute: 130 }
  );

  assert.equal(result.breakdown.layer2Boost, 0.22);
  assert.equal(result.breakdown.layer3Boost, 0.08);
});

test("HEAD_DOWN + 40 KPM + 25s keeps layer2 at zero and layer3 at 0.04", () => {
  const result = computeHeadPoseBoost(
    {
      postureLabel: "HEAD_DOWN",
      eyesLookingDown: false,
      sustainedHeadDownSeconds: 25,
    },
    { keystrokesPerMinute: 40 }
  );

  assert.equal(result.breakdown.layer2Boost, 0.0);
  assert.equal(result.breakdown.layer3Boost, 0.04);
});

test("NEUTRAL + 200 KPM + 0s returns zero for all layers", () => {
  const result = computeHeadPoseBoost(
    {
      postureLabel: "NEUTRAL",
      eyesLookingDown: true,
      sustainedHeadDownSeconds: 0,
    },
    { keystrokesPerMinute: 200 }
  );

  assert.deepEqual(result.breakdown, {
    layer1Boost: 0,
    layer2Boost: 0,
    layer3Boost: 0,
    rawCombined: 0,
    ceilingApplied: false,
  });
  assert.equal(result.totalBoost, 0);
});

test("HEAD_DOWN + 90 KPM + 130s applies ceiling", () => {
  const result = computeHeadPoseBoost(
    {
      postureLabel: "HEAD_DOWN",
      eyesLookingDown: false,
      sustainedHeadDownSeconds: 130,
    },
    { keystrokesPerMinute: 90 }
  );

  assert.equal(result.breakdown.layer2Boost, 0.22);
  assert.equal(result.breakdown.layer3Boost, 0.28);
  assert.equal(result.breakdown.ceilingApplied, true);
  assert.equal(result.totalBoost, 0.55);
});
