# Security Remediation Report — `ticket-app`

- **Repository:** `/Users/berkay/github-portfolio-audit/ticket-app/`
- **Date:** 2026-11-29
- **Status:** Implemented and verified (`17/17` Vitest tests passing, `tsc && vite build` passing). Zero Git commits or pushes performed.

---

## 1. Files Changed & Created

### Modified
- `server.js` — Fail-fast config loading (`loadConfig()`), environment-driven MongoDB connection, and Express app initialization via `createApp`.
- `src/services/auth.service.ts` — Replaced `getUser(email)` with `getMe()`, added JWT storage (`sessionStorage`), implemented `logout()`, and removed email console logging.
- `src/pages/LoginPage.tsx` — Removed redundant `AuthService.getUser(email)` call and removed `console.log` of login/user payloads; stores sanitized `loginResponse.user` directly in Redux.
- `src/slices/userSlice.ts` — Typed `SanitizedUser` state and added `clearUser` action.
- `src/services/trip.service.ts` — Aligned `SeatStatusUpdate` payload (`{ tripId, seatIndex, isOccupied }`) with backend and attached `Authorization: Bearer <token>` on `addTrip` and `updateSeatStatus`.
- `package.json` & `package-lock.json` — Added `jsonwebtoken`, `zod`, `dotenv`, and devDependencies `vitest@^2.1.9`, `supertest`, `@types/jsonwebtoken`, `@types/supertest`; added `"test": "vitest run"` script.
- `.gitignore` — Added `.env` and `.env.*` (preserving `!.env.example`).

### Created
- `src/backend/config.js` — Environment configuration loader with fail-fast `JWT_SECRET` check and CORS origin parsing.
- `src/backend/middleware/auth.js` — `sanitizeUser`, `createAuthenticateJWT` (HS256 verification + DB projection `{ password: 0, tcNo: 0 }`), and `requireRole`.
- `src/backend/validation/schemas.js` — Strict Zod schemas (`registerSchema`, `loginSchema`, `addTripSchema`, `updateSeatStatusSchema`) and `validateBody` middleware.
- `src/backend/app.js` — Modular Express app with CORS allowlist, JWT auth, role checks, ObjectId/bounds validation, and atomic seat updates.
- `scripts/promote-admin.mjs` — Out-of-band CLI script for promoting an existing user to `admin`.
- `.env.example` — Placeholder-only environment template.
- `tests/helpers/mockDb.js` & `tests/security.test.js` — Isolated Vitest + Supertest security test suite.
- `SECURITY_REMEDIATION_DECISIONS.md` — Phase 0 analysis and architectural decisions.
- `SECURITY_REMEDIATION_REPORT.md` — This report.

---

## 2. Security Findings Addressed

1. **Unauthenticated `GET /auth/user?email=...` & `getUser` PII/Hash Leak:** Removed `GET /auth/user` and `AuthService.getUser(email)`. Replaced with JWT-authenticated `GET /auth/me` using `decoded.sub` and MongoDB projection `{ password: 0, tcNo: 0 }` plus `sanitizeUser()`.
2. **Unauthenticated `POST /api/trips/add` & Privilege Escalation:** Protected with `authenticateJWT` + `requireRole('admin')`. Public `POST /auth/register` uses `.strict()` Zod validation (rejecting `role` or `isAdmin`) and always assigns `role: 'user'`.
3. **Unauthenticated `POST /api/trips/updateSeatStatus` & `ObjectId` Crash:** Protected with `authenticateJWT`, fixed `new ObjectId(tripId)` construction, added `ObjectId.isValid` + `seatIndex` bounds checks, and implemented atomic conditional updates (`{ _id: objectId, 'seatStatus.<idx>': false }`) returning `409 Conflict` on double-booking.
4. **Wildcard CORS (`origin: '*'`):** Replaced with explicit `CORS_ORIGIN` allowlist (`src/backend/config.js`, `src/backend/app.js`). Unconfigured origins do not receive `Access-Control-Allow-Origin`.
5. **Hardcoded DB Config & Missing Validation:** Loaded `MONGO_URI`, `DB_NAME`, `PORT`, `JWT_SECRET`, `JWT_EXPIRES_IN`, and `CORS_ORIGIN` from environment variables; added strict Zod validation across auth and trip mutation endpoints.

---

## 3. Authentication, Authorization & Admin Bootstrap

- **Authentication:** `POST /auth/login` verifies credentials with `bcrypt.compare`, signs an HS256 JWT (`sub: String(user._id)`, `role`), and returns `{ success, message, token, user }` (sanitized). `authenticateJWT` verifies the `Bearer` token and fetches the user without `password` or `tcNo`.
- **Authorization:** `requireRole('admin')` enforces `403 Forbidden` for non-admin users on `POST /api/trips/add`.
- **Admin Bootstrap:** No hardcoded admin credentials exist. An operator with direct database access promotes an existing user via `node scripts/promote-admin.mjs <user-email>`.

---

## 4. Endpoints Summary

| Endpoint | Status | Auth / Authz | Notes |
|---|---|---|---|
| `GET /auth/user` | **Removed** | N/A | Returns `404`; replaced by `GET /auth/me` |
| `GET /auth/me` | **Added** | `authenticateJWT` | Returns `{ user: sanitizeUser(...) }` |
| `POST /auth/register` | **Changed** | Public + `registerSchema.strict()` | Forces `role: 'user'`, returns `201` + sanitized user |
| `POST /auth/login` | **Changed** | Public + `loginSchema.strict()` | Returns `token` + sanitized user (`401` on invalid) |
| `GET /api/trips` | **Preserved** | Public | Unchanged behavior |
| `GET /api/trips/:id` | **Changed** | Public | Added `ObjectId.isValid` check (`400` on invalid) |
| `POST /api/trips/add` | **Changed** | `authenticateJWT` + `requireRole('admin')` | Added `addTripSchema.strict()`, returns `201` |
| `POST /api/trips/updateSeatStatus` | **Changed** | `authenticateJWT` | Fixed `new ObjectId`, bounds check, atomic update (`409` if occupied) |

---

## 5. Verification Results

- **Automated Tests (`npm test` / `vitest run`):** **17 / 17 passed** (`tests/security.test.js`, `1.73s` total):
  - Config fail-fast on missing `JWT_SECRET` (1)
  - Authentication & user data protection (6)
  - Authorization & role enforcement (4)
  - Trip & seat operations including concurrent booking race test (5)
  - CORS origin enforcement (1)
- **Production Build (`npm run build` / `tsc && vite build`):** **Passed** (`340` modules transformed, built in `579ms`).
- **Removed Endpoint & Logging Checks:**
  - `grep -rn "/auth/user\|getUser(" src/ server.js` → 0 matches.
  - No `console.log` statements emit `password`, `tcNo`, or JWT tokens.
  - `git status -s` confirms only scoped files in `ticket-app/` were modified/added, and `.env` is ignored.

---

## 6. Remaining Risks & Notes

- **In-Memory DB in Tests:** `tests/security.test.js` runs against an isolated MongoDB-compatible in-memory store (`tests/helpers/mockDb.js`) rather than a live `mongod` instance.
- **Client Token Storage:** The frontend stores the JWT in `sessionStorage` (`auth_token`) rather than `HttpOnly` cookies (cookie-based auth was not implemented).
- **Pre-Existing UI & Dependency Items:** `PaymentPage.tsx` still contains pre-existing UI placeholders outside the scope of this security remediation, and `npm install` reported pre-existing transitive vulnerabilities in `vite`/`eslint` dev dependencies.
