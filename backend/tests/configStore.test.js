import test from "node:test";
import assert from "node:assert/strict";
import ConfigStore from "../services/ConfigStore.js";

test("ConfigStore resolves hierarchical overrides", () => {
  const store = new ConfigStore();
  store.update("global", "global", { alerts: { dedupe_window_minutes: 60 } });
  store.update("org", "org1", { alerts: { dedupe_window_minutes: 30 } });
  store.update("group", "grp1", { alerts: { dedupe_window_minutes: 15 } });
  store.update("user", "u1", { alerts: { dedupe_window_minutes: 5 } });

  const cfg = store.get({ orgId: "org1", groupId: "grp1", userId: "u1" });
  assert.equal(cfg.alerts.dedupe_window_minutes, 5);
});
