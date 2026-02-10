# Data Schema Overview

## Event (canonical)

```
event {
  event_id, org_id, user_id, device_id, ts,
  event_type, severity,
  app_name, window_title,
  file_action { op, ext, size_mb, path_hash, count, compression_spike },
  network { dest_domain, dest_ip, bytes_out },
  usb { inserted, bytes_written },
  process { name, cmdline_hash },
  snapshot { present, artifact_id },
  ocr { keywords:[{word,count,confidence}], triggered_by, ran },
  rule_signals:[{code,severity,details}]
}
```

## Case

```
case {
  caseId, status, severity, score,
  user_id, device_id,
  events[], evidence[],
  reasons[], actions[]
}
```

## EvidenceArtifact

```
evidence {
  artifactId, user_id, device_id, event_id,
  storagePath, redacted, ocr { keywords[] }
}
```

## Audit

Append-only audit logs with hash chain:

```
audit { action, actorId, resourceType, resourceId, prevHash, hash, at }
```
