# Config Reference

Config resolution hierarchy:

1. Global defaults
2. Org overrides
3. Group overrides
4. User overrides

## evidence

- `event_triggered_thumbnails` (bool)
- `thumbnail_max_per_incident` (number)
- `thumbnail_resolution` (string, `640x360`)
- `redaction_enabled` (bool)
- `ocr_enabled` (bool)
- `ocr_triggers` (string[])
- `ocr_store_policy` (string, `keywords_only`)

## dlp

- `bulk_copy_threshold_files`
- `bulk_copy_threshold_mb`
- `compression_spike_threshold`
- `personal_domains_allowlist`
- `personal_domains_denylist`
- `usb_write_spike_threshold`
- `remote_tools_watchlist`
- `powershell_watch_rules` (array of `{pattern,severity,description}`)

## alerts

- `score_thresholds` `{low,med,high,critical}`
- `escalation_policy`
- `dedupe_window_minutes`

## privacy

- `retention_days_events`
- `retention_days_thumbnails`
- `encryption_key_id`
- `pii_redaction_mode`

## admin_actions

- `require_reason_for_access`
- `lock_device_requires_2step`
- `lock_device_requires_2person`

## ensemble

- `weights` `{rf,anomaly,rules}`
