# HamroArena — MERN Sports Booking & Competitions Platform

HamroArena is a full working MERN stack website for discovering sports
grounds in Nepal, checking live slot availability, booking and paying
with eSewa, and running community competitions with registrations,
teams, fixtures, standings, and awards. The interface uses plain,
beginner-friendly language with a guided booking flow. There are two
kinds of accounts: **users** (book and play) and **admins** (manage
venues, grounds, bookings, payments, and competitions from an admin
area with audit logs and CSV reports).

- **Timezone:** Asia/Kathmandu · **Currency:** NPR (all money stored as
  integer paisa, never floats)
- **Stack:** MongoDB + Mongoose, Express REST API (`/api/v1`), React +
  Vite + JavaScript + Tailwind CSS, JWT auth, Zod validation
- **Payments:** real eSewa ePay v2 server-verified checkout, plus a
  demo card checkout for testing (test cards only, no real money).
  No merchant keys are included — add yours via env vars (see "Add
  your eSewa keys"). Until then, bookings work with the demo card in
  test mode and eSewa sandbox test mode. Every booking is confirmed
  only after payment succeeds.

> **Seed data note:** the included venues, facilities, and competitions
> are starter examples so the site works immediately. Replace them with
> your real venues before launch (Admin → Venues/Facilities, or edit
> `server/src/seed/seedData.js` and re-seed).

## Quickstart (local, no MongoDB install needed)

Prerequisites: Node.js 20+ and npm.

```bash
# 1. Backend (uses an in-memory MongoDB automatically when MONGODB_URI is empty)
cd server
cp .env.example .env
npm install
npm run dev:seeded        # API on http://localhost:5000, demo data loaded

# 2. Frontend (new terminal)
cd client
cp .env.example .env
npm install
npm run dev               # Web on http://localhost:5173
```

Open http://localhost:5173 and sign in with a demo account:

| Account type | Email | Password |
|---|---|---|
| Admin | admin@hamroarena.local | Admin@12345 |
| User | user@hamroarena.local | User@12345 |

These two demo accounts are also shown on the sign-in page while demo
mode is on. Change these passwords (or delete the demo users) before
any public deployment.

**Accounts and roles:** everyone who registers is a normal **user**.
Only an admin can make someone an **admin** (Admin → Users). There are
no other account types. *Migration note:* if an older database has
accounts with old role names (customer, staff, competition manager),
they are treated as normal users — promote someone to admin manually
in Admin → Users if needed.

No containers are needed: run the API and web client with npm as above. For a persistent database instead of the in-memory dev database, set `MONGODB_URI` in `server/.env` to a MongoDB Atlas connection string (see Deployment).

## Edit & run in VS Code in your browser (GitHub Codespaces)

Want a real VS Code editor with a terminal, without installing anything?
This repository is Codespaces-ready: setup runs automatically.

1. On the repository page, click **Code → Codespaces → Create codespace**.
   VS Code opens in your browser and installs everything for you
   (first time takes a few minutes — watch the terminal finish).
2. Start the site: **Terminal → Run Task → Start HamroArena**.
   This starts the server (port 5000) and the website (port 5173).
   Manual alternative — two terminals:
   `cd server && npm run dev` and `cd client && npm run dev`.
3. Open the **Ports** tab and click the globe icon next to port **5173**
   (or the preview popup). The site opens in your browser — sign in
   with the demo accounts above and test a booking with the demo card
   `4242 4242 4242 4242`.

How it works: the website calls the API through the same address
(Vite `/api` proxy), so no URL settings are needed in Codespaces.
Demo-card testing is enabled by the automatic setup; eSewa's return
redirect needs a public API address, so test payments with the demo
card here. Codespaces free hours are limited per month — stop the
codespace when you finish (Codespaces page → ⋯ → Stop). Secrets
(eSewa keys, JWT secret, Atlas URI) go in `server/.env` inside the
codespace only — never commit `.env` to GitHub.

## How booking safety works

- Availability is computed **on the server** from operating hours,
  slot duration + buffer, lead time, advance window, existing
  bookings, active 10-minute holds, maintenance blocks, and closures.
- Creating a booking re-checks overlap atomically (per-facility mutex
  + overlap query in single-instance deployments). Two users
  racing for the same slot: exactly one succeeds, the other gets
  `409 SLOT_CONFLICT`. For multi-instance production, run MongoDB as
  a replica set and move the check into a transaction (documented in
  `server/src/services/bookingService.js`).
- Prices are calculated server-side (base per slot, weekend and peak
  multipliers in basis points) and returned as a paisa breakdown. The
  client never sets price, status, or role.
- **Cancellation policy (default, admin-configurable in code):**
  100% refund-eligible at 24+ hours before start, 50% at 6–24 hours,
  0% under 6 hours. Refund amounts are computed server-side; paid
  bookings move to `refund_pending` for admin-approved provider
  refunds.

## Payments

Checkout offers **Pay with eSewa** and — in test mode only —
**Card (Demo)**. Every booking starts as "waiting for payment" and is
confirmed only after payment succeeds. Payments are created and
verified entirely on the server; a browser redirect alone never marks
a booking paid:

- **eSewa ePay v2:** server builds the signed form
  (`HMAC-SHA256` over `total_amount,transaction_uuid,product_code`),
  verifies the signed return, then calls the status API and marks
  paid only on `COMPLETE` with a matching amount.
- **Card (Demo):** a test card checkout for trying the site. Use
  `4242 4242 4242 4242` (any future expiry, any 3-digit CVC) to
  approve; `4000 0000 0000 0002` declines. The full card number and
  CVC are never stored — only the last 4 digits, brand, and a demo
  reference. Demo card payments run only while
  `ALLOW_MOCK_PAYMENTS=true`, and production refuses to boot with
  that flag on, so the demo card can never run on the live site.
- Mark-paid is idempotent, eSewa attempts are reconciled by a
  background recheck job, and refunds are recorded with references
  and audit entries. eSewa payments are refunded back through eSewa
  (admin records the eSewa reference); demo card refunds are recorded
  as demo refunds.

### Add your eSewa keys

You do not need a merchant account to run HamroArena today. Keys
switch payments from test mode to live mode. Put keys in environment
variables only — never paste secrets into source code, never commit
`.env`, never put secrets in frontend `VITE_` variables.

1. `cp server/.env.example server/.env` (`server/.env` is
   git-ignored; on a host, use its Environment settings instead).
2. **Try the demo card first:** set `ALLOW_MOCK_PAYMENTS=true`
   locally, book a ground, pay with `4242 4242 4242 4242`. Turn it
   back to `false` for production.
3. **eSewa test:** `ESEWA_ENV=sandbox`, `ESEWA_PRODUCT_CODE=EPAYTEST`,
   `ESEWA_SECRET_KEY=` copy the ePay test secret from
   developer.esewa.com.np. **Live:** open a merchant account at
   merchant.esewa.com.np, then set `ESEWA_ENV=production` with your
   merchant product code + secret.
4. Set `CLIENT_URL` and `API_PUBLIC_URL` to your deployed HTTPS
   origins; eSewa return URLs derive from `API_PUBLIC_URL` and must
   be publicly reachable.
5. Restart the API, run one eSewa sandbox payment (including the
   cancel path), cancel a paid booking and record its refund, check
   Admin → Payments against your eSewa dashboard, then make one
   small live payment and refund it before launch. Fees and approval
   terms come from your merchant agreement — confirm them in
   writing with eSewa.

Full payment details: `server/PAYMENTS.md`.

## Environment variables (server)

| Variable | Purpose |
|---|---|
| `NODE_ENV`, `PORT` | Runtime mode and API port (default 5000) |
| `MONGODB_URI` | MongoDB connection string; empty = in-memory dev DB |
| `CLIENT_URL` | Frontend origin (CORS + payment redirects) |
| `API_PUBLIC_URL` | Public API origin (payment return URLs) |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Auth token signing (set a long random secret in production) |
| `SEED_ON_BOOT` | `true` loads demo seed data on API start |
| `ESEWA_ENV`, `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY` | eSewa mode + merchant credentials |
| `ESEWA_FORM_URL`, `ESEWA_STATUS_URL` | Optional eSewa endpoint overrides |
| `ALLOW_MOCK_PAYMENTS` | `true` enables demo card payments (test mode only; production refuses to boot with it on) |
| `SMTP_HOST/PORT/USER/PASS`, `EMAIL_FROM` | Email sending via SMTP (nodemailer); unset = emails log to `server/logs/emails.log` (dev only — production warns loudly at boot) |

Client: `VITE_API_URL` (default `http://localhost:5000/api/v1`).

## Tests

```bash
cd server && npm test     # 64 tests: unit + integration + payments
cd client && npm run build
```

Backend tests cover pricing, refund policy, standings, auth and
user/admin access control (including legacy role names being treated
as normal users), availability, concurrent double-booking (one
success, one 409), unauthorized-access blocking, competition
deadline/capacity, eSewa verification with a mocked provider
(signature, amount mismatch, duplicate returns, fail-closed config),
and the demo card flow (approve/decline test cards, idempotent
payment, and proof that full card numbers are never stored). Note:
`mongodb-memory-server` writes temp files under `/tmp`; if tests fail
to start MongoDB, clear stale `/tmp/mongo-mem-*` directories.

## API overview

REST under `/api/v1`, responses `{success, data}` /
`{success:false, error:{code,message,details}}`:

- Auth: register, login, logout, me, forgot/reset/change password
- Public: sports, venues, facilities (+ availability, reviews),
  competitions (+ fixtures, standings), announcements
- User: booking holds/create/cancel/reschedule, receipts + ICS,
  payments, competition registration, teams + invite codes, reviews,
  notifications, support tickets
- Admin: dashboard, venue/ground/maintenance CRUD, booking
  operations (check-in/complete/no-show), users & roles, competition
  lifecycle + registration review + fixtures/results/awards,
  payments & refunds, review moderation, announcements, support,
  reports with CSV export, audit logs

## Deployment

Ready-made configs ship with the code: `render.yaml` (API on Render),
`client/vercel.json` and `client/public/_redirects` (SPA fallback on
Vercel/Netlify, so deep links don't 404).

1. **Database:** create a MongoDB Atlas cluster (M0 free tier is fine
   to start; it has no backups, so export regularly), allow your API
   host's IPs (or `0.0.0.0/0` while testing), set `MONGODB_URI` on
   the API host.
2. **API (Render/Railway/VPS):** on Render use New → Blueprint with
   `render.yaml`; otherwise deploy `server/` (`npm start`). Set all
   server env vars. With `NODE_ENV=production` the API refuses to
   boot until `JWT_SECRET` (32+ random characters) and `MONGODB_URI`
   are set and `SEED_ON_BOOT`/`ALLOW_MOCK_PAYMENTS` are `false` — a
   misconfigured deploy fails loudly instead of running insecurely.
   Run `npm run seed` once only if you want starter data; otherwise
   create real venues in Admin. Note: Render's free web service
   spins down after 15 minutes idle (~1 minute wake-up); use the
   $7/mo starter instance for real bookings.
3. **Client (Vercel/Netlify):** deploy `client/` with
   `VITE_API_URL=https://<your-api>/api/v1`. The SPA fallback is
   already configured (`vercel.json` / `_redirects`). Note: Vercel's
   Hobby plan is for non-commercial use; Netlify's free tier or a
   Render static site suits a commercial launch.
4. **Go-live checks:** HTTPS everywhere, demo accounts removed or
   passwords changed, `ALLOW_MOCK_PAYMENTS=false`, one small live
   one small live eSewa payment and refund verified, backups tested.

## Project structure

```text
hamroarena-mern/
  server/            Express API (models, services, routes, jobs, seed, tests)
    src/services/payments/   eSewa + demo card providers
    PAYMENTS.md              Payment integration guide
  client/            React + Vite + JavaScript + Tailwind web app (src/*.jsx pages/components, src/lib/*.js helpers, vite.config.js)
```

## Known limits

- Live eSewa payments need your merchant keys (above); code and
  mocked-provider tests are complete, sandbox eSewa needs the docs'
  test secret in env. Demo card payments are test-mode only and can
  never run in production.
- Email sends through SMTP once `SMTP_HOST/PORT/USER/PASS` and
  `EMAIL_FROM` are set in the host env (any SMTP provider works;
  port 465 = implicit TLS, 587 = STARTTLS). Until then it logs to
  `server/logs/emails.log` — fine for local testing, but password
  resets will not reach users, so set SMTP before public launch
  and send yourself a test reset email.
- Booking concurrency locking is single-instance by default; use a
  MongoDB replica-set transaction for multi-instance deployments.
- eSewa refunds are sent from the eSewa merchant dashboard and
  recorded by admins with the eSewa reference (no automatic refund
  is claimed without a real provider action).
- Seed venues/competitions are starter examples — replace with real
  data, photos, and policies before launch.
