# HamroArena Payments — eSewa + Demo Card

HamroArena has two ways to pay:

- **eSewa** — the real payment method for launch.
- **Card (Demo)** — a test card checkout for trying the site. No real
  money moves, and it can never run in production.

Online payments are **server-created and server-verified**. A booking is
never marked paid from a browser redirect, query string, or frontend
success alone. All amounts are integer **paisa** (1 NPR = 100 paisa);
rupee conversion happens only when building the eSewa form. A booking
stays `pending_payment` until payment succeeds — there is no
pay-at-the-venue option.

## Providers

`GET /api/v1/payments/providers` returns live availability (fail-closed):

```json
{ "esewa": { "available": true, "env": "sandbox" },
  "cardDemo": { "available": false, "testMode": true } }
```

- **eSewa ePay v2** — available when `ESEWA_SECRET_KEY` is set (sandbox
  product code defaults to `EPAYTEST` when `ESEWA_ENV=sandbox`).
- **Card (Demo)** — available only when `ALLOW_MOCK_PAYMENTS=true`.
  Production refuses to boot with that flag on, so demo card payments
  can never run on the live site.

## Demo card (test mode only)

`POST /api/v1/payments/card-demo/pay` (signed in, own booking only)
accepts `{ bookingId, cardNumber, expiry, cvc, cardholderName? }`.

- The server checks the card number (Luhn), expiry (MM/YY, must be in
  the future) and CVC (3–4 digits). The amount always comes from the
  booking on the server — the browser cannot set the price.
- **Test cards:** `4242 4242 4242 4242` approves;
  `4000 0000 0000 0002` declines (`card_declined`). Any other
  Luhn-valid card also approves in demo mode. Use any future expiry
  (e.g. `12/30`) and any 3-digit CVC.
- **Card safety:** the full card number and CVC are never stored or
  logged. Only the last 4 digits, card brand and a demo reference like
  `CARD-DEMO-XXXXXX` are saved.
- On approval the payment is marked paid through the same idempotent
  path as eSewa and the booking is confirmed. On decline the payment is
  marked failed with a friendly message and the booking stays
  `pending_payment` so the user can retry. Paying an already-paid
  booking returns the existing paid state (`alreadyPaid: true`) without
  a second charge record.
- When demo mode is off, the endpoint returns `PROVIDER_UNAVAILABLE`
  and the demo card option is hidden in the UI.

## API surface (under /api/v1, auth + ownership enforced)

| Endpoint | Purpose |
|---|---|
| `POST /payments/checkout` `{bookingId, provider}` | Create attempt; `esewa` → signed form fields, `card_demo` → demo checkout info |
| `POST /payments/esewa/initiate` | eSewa signed form fields |
| `GET /payments/esewa/return/:paymentId` | Verify response signature (exact strings, constant-time) → status API → redirect to `CLIENT_URL/payment-result` |
| `GET /payments/esewa/failure/:paymentId` | Status check, then cancel attempt → redirect |
| `POST /payments/card-demo/pay` | Demo card payment (test mode only, see above) |
| `GET /payments/:id` | Owner/admin read |
| `GET /payments/:id/status` | Owner read; triggers eSewa recheck while pending |
| `POST /payments/:id/recheck` | Owner/admin eSewa recheck (rate-limited) |
| `POST /payments/:id/refund-request`, `POST /bookings/:id/refund-request` | User refund request |
| `GET /admin/payments` | Admin list (provider, ref, amount, status, booking) |
| `POST /admin/payments/:id/refund-decision` | Approve/reject a refund request |
| `POST /admin/payments/:id/refunds` `{amountPaisa, reason, providerReference?}` | Record a refund with audit (eSewa dashboard reference; demo card refunds are recorded as demo) |

Booking creation accepts `paymentMethod: esewa | card_demo` only
(`card_demo` only while demo mode is on). Every booking starts as
`pending_payment` and is confirmed only after payment succeeds. Admins
can create a booking for a user; it follows the same flow and the user
pays from My Bookings.

## Verification rules

- **Mark-paid is idempotent**: an atomic transition from `created|pending`
  only. Repeat returns show the existing paid state without
  double-confirming the booking or re-sending notifications.
- **eSewa**: response signature recomputed over the received
  `signed_field_names` using values exactly as received (a formatted
  `total_amount` like `1,000.0` is signed as-is, parsed to paisa only for
  comparison). Paid requires status API `COMPLETE` **and** paisa amount
  match. `PENDING` → recheck; `NOT_FOUND`/`CANCELED` → failed/cancelled;
  `AMBIGUOUS` → held + flagged for admin review; timeouts/"Service is
  currently unavailable" → unknown, retried, never failed on timeout.
- **Reconciliation**: every 5 minutes the server re-checks eSewa
  attempts still pending past the provider window (~15 min). Expired
  attempts release the slot; users retry with a **new** attempt.
- **Refunds**: cancellation computes `refundPaisa` server-side (≥24h
  100%, 6–24h 50%, <6h 0%). For eSewa, the admin sends the refund from
  the eSewa merchant dashboard and records the reference via
  `POST /admin/payments/:id/refunds`. Demo card refunds are recorded as
  demo refunds (no provider call). No automatic provider refund is
  claimed unless a provider action actually happened.

## Add your eSewa keys (no merchant account needed to test today)

The payment code is complete; keys switch it from test mode to live
mode. Put keys in environment variables only — never paste secrets into
source code, never commit `.env`, never put secrets in frontend
`VITE_` variables.

1. **Create your env file**: `cp server/.env.example server/.env`
   (`server/.env` is git-ignored; on a host such as Render/Railway/VPS,
   set the same variables in the host's Environment settings instead.)
2. **Test with the demo card first** (no account needed): set
   `ALLOW_MOCK_PAYMENTS=true` locally, book a ground, and pay with
   `4242 4242 4242 4242`. Set it back to `false` for production —
   production will refuse to boot while it is `true`.
3. **eSewa test** (no merchant account needed): `ESEWA_ENV=sandbox`,
   `ESEWA_PRODUCT_CODE=EPAYTEST`, and copy the ePay test secret from
   developer.esewa.com.np into `ESEWA_SECRET_KEY`. Sandbox form URL
   `https://rc-epay.esewa.com.np/api/epay/main/v2/form`, status URL
   `https://rc.esewa.com.np/api/epay/transaction/status/` (defaults when
   `ESEWA_ENV=sandbox`).
4. **Go live with eSewa**: create a merchant account at
   merchant.esewa.com.np and complete verification. Then set
   `ESEWA_ENV=production`, `ESEWA_PRODUCT_CODE=<your merchant code>`,
   `ESEWA_SECRET_KEY=<your production secret>`; production URLs switch
   automatically from `ESEWA_ENV`.
5. **URLs must match your deployed domains**:
   `CLIENT_URL=https://your-site.example`,
   `API_PUBLIC_URL=https://api.your-site.example`. eSewa
   success/failure URLs derive from `API_PUBLIC_URL` and must be
   reachable HTTPS GET endpoints on the backend, which verifies with
   eSewa and redirects to the frontend result page.
6. **Test before launch**: restart the API after changing env vars;
   pay via eSewa sandbox and confirm Paid/Confirmed only after backend
   verification; try the cancel path (no booking marked paid on
   cancel); cancel a paid booking and record the refund reference;
   match Admin > Payments against your eSewa dashboard; make one small
   live payment, refund it, and rotate any key that was ever shared or
   committed.

Defaults without keys: eSewa is available only when `ESEWA_SECRET_KEY`
is set (no test secret is embedded in code); the demo card is off
unless `ALLOW_MOCK_PAYMENTS=true`; production is fail-closed.

## Merchant setup

1. **eSewa**: create a merchant account at merchant.esewa.com.np. For
   sandbox, use product code `EPAYTEST` and the sandbox secret from
   developer.esewa.com.np. Production product code + secret come from
   your merchant dashboard after activation.
2. Set env vars on the server only (see `.env.example`): `ESEWA_*`,
   `API_PUBLIC_URL` (public HTTPS API base used for return URLs),
   `CLIENT_URL`. Never put secrets in the React bundle, git, or chat.
3. Return URLs are derived:
   `{API_PUBLIC_URL}/api/v1/payments/esewa/return/<paymentId>` (and the
   matching failure URL); both redirect to
   `{CLIENT_URL}/payment-result?paymentId=…&status=…`.

## Test checklist (manual)

- [ ] Demo card: book a slot → pay with `4242 4242 4242 4242` → booking
      confirmed, receipt shows Card (Demo) + last 4 digits.
- [ ] Demo card decline: pay with `4000 0000 0000 0002` → friendly
      decline message, booking still waiting for payment; retry with
      the 4242 card → paid.
- [ ] eSewa sandbox: book a slot → pay with eSewa test credentials from
      the developer docs → result page shows Paid from backend state;
      receipt shows provider `esewa` + reference.
- [ ] eSewa cancel path: abandon/fail on eSewa → booking not paid, slot
      released after attempt expiry, retry creates a new attempt.
- [ ] Duplicate return: reload the return URL → still single paid state.
- [ ] Refund: cancel a paid booking ≥24h ahead → admin approves and
      records the refund → statuses show refunded.
- [ ] Reconciliation: leave an eSewa payment pending, wait for the
      5-minute job, confirm the attempt resolves via the status API.
- [ ] Daily manual match: compare `GET /admin/payments` against your
      eSewa merchant dashboard.

Note: sandbox logins may require manual OTP/captcha steps that cannot
be automated.

## Environment variables

`ESEWA_ENV`, `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY`, `ESEWA_FORM_URL`,
`ESEWA_STATUS_URL`, `API_PUBLIC_URL`, `CLIENT_URL`,
`ALLOW_MOCK_PAYMENTS` (demo card payments, test mode only). URLs
default to the sandbox/production endpoints per `ESEWA_ENV` and can be
overridden.
