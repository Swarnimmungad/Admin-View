# Recovery Report

## Branch Safety
- Created safety branch: `recovery/20260212-140439`
- Created restore branch from reflog: `restore/20260212-140533` (based on `b624676`)

## 1) Styling Broken
### What was broken
- Admin global stylesheet had reverted to a default/light token set.
- Theme consistency with the employee app was lost.

### What I changed
- Restored dark Tailwind+token based stylesheet in:
  - `admin/frontend/styles/globals.css`

### How to verify
1. Run:
   - `npm --prefix admin/frontend run build`
   - `npm --prefix frontend run build`
2. Open UI and confirm dark neo-glass styles are applied.

---

## 2) ITS Score Spiking
### What was broken
- Inference could receive out-of-range features and unstable score transitions.
- Risk levels were too aggressive for normal activity.

### What I changed
- Enforced strict named feature mapping + bounded feature values in:
  - `backend/ml_model_server/ml_model_server.py`
- Added score clamp + EMA smoothing + per-employee dedupe bucket in:
  - `backend/services/TrackingService.js`
- Updated risk thresholds in:
  - `backend/services/TrackingService.js`
  - `backend/models/Employee.js`
- Normalized app categories for visible parameters to valid enum values.

### How to verify
1. Start services and submit low-activity tracking payloads.
2. Confirm score remains stable and does not spike to high/critical immediately.
3. Confirm no sklearn feature-name warning from ML service.

---

## 3) Employee Monitoring Reliability
### What was broken
- Consent/session/tracking flow had instability risks.
- `systemUsage.applicationPatterns` could arrive malformed (string instead of object array).

### What I changed
- Added/kept idempotent session-start guards and stable consent flow in employee frontend (submodule `frontend`).
- Added payload normalization helper:
  - `backend/utils/trackingPayload.js`
- Tracking route already imports this normalizer; malformed payload now normalizes and avoids 500.

### How to verify
1. Login as employee.
2. If consent is not enabled, consent page appears first.
3. Enable consent, then monitoring starts once.
4. `POST /api/tracking/submit` returns success and no schema-cast 500.

---

## 4) Realtime Admin Updates
### What was broken
- Admin pages fetched only on first load/time-range changes.

### What I changed
- Added safe polling fallback (default 15s, configurable via `VITE_ADMIN_REALTIME_POLL_MS`) with in-flight guard:
  - `admin/frontend/app/admin/app/dashboard/page.tsx`
  - `admin/frontend/app/admin/app/employees/[employeeId]/page.tsx`
- Fixed browser runtime env usage in admin frontend:
  - `admin/frontend/lib/api.ts`
  - `admin/frontend/lib/urls.ts`

### How to verify
1. Open admin dashboard and employee detail.
2. Generate new employee activity.
3. Confirm cards/charts refresh within polling window without manual reload.

---

## 5) Kafka + Mongoose Idempotency
### What was broken
- Kafka topic creation errors could appear as startup failures.
- Repeated DataSync initialization risked model/connection churn.

### What I changed
- Made Kafka topic creation non-fatal/idempotent in:
  - `backend/services/ModelService.js`
- Added guard to skip redundant employee DB connection re-setup in:
  - `admin/backend/services/DataSync.js`

### How to verify
1. Restart backend services multiple times.
2. Confirm no fatal crash on topic creation or model registration.

---

## 6) Guardrails Added
### What I changed
- Added repository safety rules:
  - `.codex-guidelines.md`
- Added style safety script:
  - `scripts/style-guard.js`
- Added root script:
  - `package.json` -> `guard:styles`

### How to verify
Run:
- `npm run guard:styles`

It should print `[style-guard] OK`.

---

## Important Note
- **Never mass-remove comments from CSS files.** It can corrupt Tailwind directives and token blocks.
