# Admin Frontend

## Route Map
- `/` public landing page
- `/login` admin login
- `/app/dashboard` protected dashboard overview
- `/app/departments` protected departments list
- `/app/departments/:id` protected department detail
- `/app/cases` protected case queue
- `/app/cases/:id` protected case detail and evidence workflow
- `/app/monitoring` protected drift and alert fatigue page
- `/app/settings` protected config editor view
- `/app/audit` protected audit log viewer

## Theming
- Navy-dark theme lives in `src/theme/theme.css`
- Theme tokens are centralized in `src/theme/tokens.ts`
- Shared UI primitives for pages are in `src/ui/AdminUi.tsx`

## Animation Guidelines
- GSAP helpers: `src/animations/gsap.ts`
- `useGsapReveal` for route/page container entry
- `animateStaggerIn`/`useGsapStagger` for cards and list rows
- Motion is disabled when `prefers-reduced-motion: reduce` is enabled

## Department Scoping
- Department list uses `GET /api/analytics/department-risk`
- Department detail fetches scoped employees with `GET /api/employees?department=<name>`
- Cases for a department are derived from `GET /api/cases` and filtered by `user_id` membership of department employees

## Security Notes
- All protected routes are nested under `RequireAdminAuth`
- Evidence image bytes are requested only through `POST /api/evidence/:artifactId/request-access`
- No direct browser access to storage paths is used
