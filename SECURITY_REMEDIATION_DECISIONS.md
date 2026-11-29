# Security Remediation Decisions — `ticket-app`

- **Date:** 2026-11-29
- **Scope:** Phase 0 pre-implementation analysis of `/Users/berkay/github-portfolio-audit/ticket-app/`.

---

## 1. Complete Backend & Frontend Call Chains

| Backend Route | Backend Handler | Frontend Service | Active UI Caller |
|---|---|---|---|
| `POST /auth/register` | `server.js:150-189` | `AuthService.register` (`auth.service.ts:26-56`) | `RegisterPage.tsx:45` |
| `POST /auth/login` | `server.js:191-221` | `AuthService.login` (`auth.service.ts:8-25`) | `LoginPage.tsx:22` |
| `GET /auth/user?email=...` | `server.js:137-148` | `AuthService.getUser` (`auth.service.ts:60-77`) | `LoginPage.tsx:27` (post-login) |
| `GET /api/trips` | `server.js:97-111` | `getTrips` (`trip.service.ts:6-20`) | `tripSlice.ts:5`, `HomePage.tsx:17` |
| `GET /api/trips/:id` | `server.js:113-135` | `getTripById` (`trip.service.ts:46-49`) | None (exported in service only) |
| `POST /api/trips/add` | `server.js:37-67` | `addTrip` (`trip.service.ts:30-33`) | None (exported in service only) |
| `POST /api/trips/updateSeatStatus` | `server.js:69-95` | `updateSeatStatus` (`trip.service.ts:41-44`) | None (exported in service only) |

## 2. Trip Endpoints Decision (`POST /api/trips/add` & `POST /api/trips/updateSeatStatus`)

- **Consumer Analysis:** Both endpoints are exported by `src/services/trip.service.ts`, though no React page/component currently invokes them. Furthermore, `updateSeatStatus` in `trip.service.ts:35-39` (`{ tripId, seatNumber, status }`) mismatches `server.js:71` (`{ tripId, seatIndex, isOccupied }`), and `server.js:79,88` throws a `TypeError` on `ObjectId(tripId)` without `new` in `mongodb@^6.3.0`.
- **Decision:** **Retain and harden both endpoints** rather than deleting them, because `trip.service.ts` already defines their client contracts and securing them (admin-only `add`, authenticated atomic `updateSeatStatus` with `new ObjectId` and bounds checks) preserves compatibility while eliminating all vulnerabilities.

## 3. User Schema & Password Hashing

- **Current Schema (`users` collection):** `{ _id, email, password, ad, soyad, tcNo, gender, dob }`.
- **Hashing:** `bcrypt` (`^5.1.1`) with cost factor `10` (`bcrypt.hash(password, 10)` and `bcrypt.compare`).
- **Decision:** Preserve `bcrypt` hashing/verification as-is. Add server-controlled `role: "user"` on registration. Never return `password`, `tcNo`, or internal fields in any API response.

## 4. Admin Bootstrap Strategy

- Public `POST /auth/register` will **always** assign `role: "user"` and explicitly reject any client-supplied `role` or `isAdmin` property (strict Zod `.strict()` schema).
- **Bootstrap Mechanism:** Provide a standalone, out-of-band CLI script (`scripts/promote-admin.mjs`) that connects to MongoDB using `MONGO_URI` / `DB_NAME` and promotes an existing registered user email to `role: "admin"`. Zero hardcoded admin credentials or default passwords exist in code.

## 5. Environment & Configuration Conventions

- Previously hardcoded values in `server.js`: `port = 3001`, `mongoURI = 'mongodb://localhost:27017'`, `dbName = 'your_database_name'`, `cors({ origin: '*' })`.
- **Decision:**
  - Load `JWT_SECRET` (required, fail-fast on startup), `JWT_EXPIRES_IN` (default `'1h'`), `MONGO_URI`, `DB_NAME`, `PORT`, and `CORS_ORIGIN` (comma-separated allowlist) from `process.env`.
  - Add `.env.example` with placeholder values only; add `.env` and `.env.*` (excluding `.env.example`) to `.gitignore`.
  - Refactor Express app creation into `src/backend/app.js` (exporting `createApp({ getDb, config })`) so `server.js` handles startup/DB connection and Vitest + Supertest can test the real Express app with isolated test data.
