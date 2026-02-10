const severityRank = { low: 1, medium: 2, high: 3, critical: 4 };

const rule = (code, severity, details = {}) => ({
  code,
  severity,
  details,
  rank: severityRank[severity] || 1,
});

export const evaluateDlpRules = (event, config) => {
  const signals = [];
  const dlp = config.dlp || {};

  const fileOps = event.file_action?.count || 0;
  const fileMb = event.file_action?.size_mb || 0;
  const bytesOut = event.network?.bytes_out || 0;
  const usbWritten = event.usb?.bytes_written || 0;
  const appName = (event.app_name || "").toLowerCase();
  const cmdlineHash = event.process?.cmdline_hash || "";

  if (fileOps >= (dlp.bulk_copy_threshold_files || 0)) {
    signals.push(
      rule("BULK_COPY_FILES", "high", { count: fileOps })
    );
  }

  if (fileMb >= (dlp.bulk_copy_threshold_mb || 0)) {
    signals.push(rule("BULK_COPY_MB", "high", { size_mb: fileMb }));
  }

  if (event.file_action?.compression_spike) {
    signals.push(
      rule("ZIP_OR_COMPRESSION_SPIKE", "medium", {
        factor: event.file_action?.compression_spike,
      })
    );
  }

  const destDomain = (event.network?.dest_domain || "").toLowerCase();
  if (destDomain) {
    const deny = dlp.personal_domains_denylist || [];
    const allow = dlp.personal_domains_allowlist || [];
    if (deny.includes(destDomain) && !allow.includes(destDomain)) {
      signals.push(
        rule("UPLOAD_TO_PERSONAL_DOMAIN", "high", { domain: destDomain })
      );
    }
  }

  if (event.usb?.inserted && usbWritten >= (dlp.usb_write_spike_threshold || 0)) {
    signals.push(
      rule("USB_INSERT_THEN_WRITE_SPIKE", "high", { bytes_written: usbWritten })
    );
  }

  const remoteList = (dlp.remote_tools_watchlist || []).map((v) =>
    v.toLowerCase()
  );
  if (remoteList.some((v) => appName.includes(v.toLowerCase()))) {
    signals.push(
      rule("REMOTE_TOOL_EXECUTION", "medium", { app: event.app_name })
    );
  }

  const psRules = dlp.powershell_watch_rules || [];
  psRules.forEach((r) => {
    if (r?.pattern && cmdlineHash === r.pattern) {
      signals.push(
        rule("SUSPICIOUS_POWERSHELL_PATTERN", r.severity || "high", {
          description: r.description || "PowerShell rule matched",
        })
      );
    }
  });

  return signals;
};

export const computeRuleSeverityScore = (signals) => {
  if (!signals || signals.length === 0) return 0;
  const maxRank = Math.max(...signals.map((s) => s.rank || 1));
  return Math.min(maxRank / 4, 1);
};
