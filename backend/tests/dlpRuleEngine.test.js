import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateDlpRules,
  computeRuleSeverityScore,
} from "../services/dlpRuleEngine.js";

test("dlpRuleEngine flags bulk copy and personal domain", () => {
  const event = {
    file_action: { count: 100, size_mb: 200 },
    network: { dest_domain: "gmail.com", bytes_out: 1000 },
    usb: { inserted: false, bytes_written: 0 },
    app_name: "AnyDesk",
    process: { cmdline_hash: "Invoke-WebRequest" },
  };
  const config = {
    dlp: {
      bulk_copy_threshold_files: 50,
      bulk_copy_threshold_mb: 100,
      personal_domains_denylist: ["gmail.com"],
      personal_domains_allowlist: [],
      usb_write_spike_threshold: 100,
      remote_tools_watchlist: ["AnyDesk"],
      powershell_watch_rules: [
        { pattern: "Invoke-WebRequest", severity: "high" },
      ],
    },
  };

  const signals = evaluateDlpRules(event, config);
  const codes = signals.map((s) => s.code);
  assert.ok(codes.includes("BULK_COPY_FILES"));
  assert.ok(codes.includes("BULK_COPY_MB"));
  assert.ok(codes.includes("UPLOAD_TO_PERSONAL_DOMAIN"));
  assert.ok(codes.includes("REMOTE_TOOL_EXECUTION"));
  assert.ok(codes.includes("SUSPICIOUS_POWERSHELL_PATTERN"));

  const score = computeRuleSeverityScore(signals);
  assert.ok(score > 0);
});
