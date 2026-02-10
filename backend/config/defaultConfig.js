export const defaultConfig = {
  consent: {
    consent_required_for_login: true,
    policyVersion: "consent_v1",
    scopes: { screenshots: true },
  },
  evidence: {
    event_triggered_thumbnails: true,
    thumbnail_max_per_incident: 5,
    thumbnail_resolution: "640x360",
    redaction_enabled: true,
    ocr_enabled: true,
    ocr_triggers: ["export", "upload", "zip", "confidential", "password"],
    ocr_store_policy: "keywords_only",
    allowed_triggers: [
      "suspicious_upload",
      "bulk_copy",
      "zip_spike",
      "remote_tool",
      "critical_rule",
    ],
  },
  dlp: {
    bulk_copy_threshold_files: 50,
    bulk_copy_threshold_mb: 100,
    compression_spike_threshold: 3,
    personal_domains_allowlist: [],
    personal_domains_denylist: ["gmail.com", "drive.google.com", "dropbox.com"],
    usb_write_spike_threshold: 100,
    remote_tools_watchlist: ["AnyDesk", "TeamViewer", "Chrome Remote Desktop"],
    powershell_watch_rules: [
      {
        pattern: "Invoke-WebRequest",
        severity: "high",
        description: "PowerShell download activity",
      },
    ],
  },
  alerts: {
    score_thresholds: { low: 0.2, med: 0.5, high: 0.7, critical: 0.9 },
    escalation_policy: "standard",
    dedupe_window_minutes: 60,
  },
  privacy: {
    retention_days_events: 90,
    retention_days_thumbnails: 30,
    encryption_key_id: "default",
    pii_redaction_mode: "blur",
  },
  admin_actions: {
    require_reason_for_access: true,
    lock_device_requires_2step: true,
    lock_device_requires_2person: false,
  },
  ensemble: {
    weights: { rf: 0.4, anomaly: 0.3, rules: 0.3 },
  },
};
