# Environment Variable Mapping (Admin View)

| Required Name | Existing Name In Repo | Action |
|---|---|---|
| `ITS_THRESHOLD` | Not present in runtime `.env` files | Added placeholder key in `backend/.env` and `admin/backend/.env` (+ examples) |
| `GEMINI_API_KEY` | `admin/backend/.env.example` only | Added placeholder key in `backend/.env` and `admin/backend/.env` |
| `INNGEST_EVENT_KEY` | Not present | Added placeholder key in `backend/.env` and `admin/backend/.env` (+ examples) |
| `INNGEST_SIGNING_KEY` | Not present | Added placeholder key in `backend/.env` and `admin/backend/.env` (+ examples) |
| `RESEND_API_KEY` | Not present | Added placeholder key in `backend/.env` and `admin/backend/.env` (+ examples) |
| `MONGODB_URI` | `backend/.env` (`MONGODB_URI`) | Reuse existing key |
| `JWT_SECRET` | `backend/.env`, `admin/backend/.env` (`JWT_SECRET`) | Reuse existing key |
| `ADMIN_JWT_SECRET` | `backend/.env`, `admin/backend/.env` (`ADMIN_JWT_SECRET`) | Reuse existing key |
| `ANTHROPIC_API_KEY` | Not present | Not added (optional; only if Anthropic is used) |

Frontend key required by the AI prompt suite:

| Required Name | Existing Name In Repo | Action |
|---|---|---|
| `VITE_GEMINI_API_KEY` | Not present | Added to `frontend/.env.example` |
