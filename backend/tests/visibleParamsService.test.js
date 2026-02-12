import test from "node:test";
import assert from "node:assert/strict";
import { filterBehaviorMetrics } from "../services/visibleParamsService.js";

test("filterBehaviorMetrics keeps only whitelisted keys", () => {
  const incoming = {
    typingSpeed: 42,
    mouseSpeed: 140,
    hiddenMetric: 999,
    clickCount: 5,
  };
  const visibleKeys = ["typingSpeed", "clickCount"];
  const filtered = filterBehaviorMetrics(incoming, visibleKeys);

  assert.deepEqual(filtered, {
    typingSpeed: 42,
    clickCount: 5,
  });
  assert.equal(Object.hasOwn(filtered, "mouseSpeed"), false);
  assert.equal(Object.hasOwn(filtered, "hiddenMetric"), false);
});

