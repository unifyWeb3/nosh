# Nosh

**Campus food pre-order for OAU.** Order ahead from the kitchens you already
know, pay with Novac, then collect with a six-character pickup code or have a
Nosh rider bring it to your campus zone.

Built for the **GDG OAU × Novac Builders Jam 2026**.

Nosh is a working campus ordering system with two fulfilment paths:

- Students order from a kitchen's live menu and pay on Novac checkout.
- Pickup uses a six-character code consumed exactly once. Delivery uses a
  four-digit code the rider enters at the door.
- A kitchen ticket exists only after **Novac Verify** matches the payment's
  reference, amount and currency.
- Vendors accept within 10 minutes or the order is refused and refunded in full.
- Delivery orders are offered to approved riders only after the kitchen marks
  them ready. Two riders cannot take the same job.
- If no rider takes a delivery within 15 minutes, the student can switch to
  pickup and get the delivery fee back, or wait another 15 minutes.
- Collected and delivered balances settle in separate vendor and rider payout
  batches.
- Admin manages menus, delivery zones, riders, refunds, payout details, the
  platform fee and settlements.
- An optional campus shuttle sells fixed-price tickets on the same payment
  rails (off by default, `FEATURE_TICKETS`).

Live (Novac test mode): <https://nosh-oxunify.vercel.app>.

**Demo film:** ["The ten-minute promise" (98 seconds)](https://nosh-oxunify.vercel.app/demo-film.mp4),
following one real test order from menu to kitchen, rider and settlement.
Captions: [demo-film.srt](https://nosh-oxunify.vercel.app/demo-film.srt). The
film is a HyperFrames composition built from live captures of this deployment;
its source and review notes live outside this repo.

**Novac features used:** hosted checkout, Verify, webhooks, refunds and
partial refunds, bank list, account name check, transfers (vendor and rider
payouts) and virtual accounts. The endpoint table is under
[Novac endpoints used](#novac-endpoints-used).

---

## Demo

The seed is idempotent and creates three kitchens, fifteen menu items, a
shuttle operator with five routes, five campus delivery zones, a demo rider, past collected orders and one settlement
batch.

```bash
npm install
cp .env.example .env.local   # fill DATABASE_URL, ADMIN_PASSWORD, Novac keys
npm run db:push
npm run seed
npm run dev
```

| Surface | URL | Login |
| --- | --- | --- |
| Student | `/` and `/v/mama-put` | none, guest checkout |
| Student account (optional) | `/me` | `08000000010` + PIN `123456` |
| Vendor staff console | `/vendor/login` | staff phone + PIN `123456` |
| Rider console | `/rider/login` | `08000000011` + PIN `123456` |
| Admin console | `/admin` | `ADMIN_PASSWORD` from the environment |
| Demo guide | `/demo` | none |
| Health | `/api/health` | none |

Seeded kitchens: **Mama Put Kitchen** (`/v/mama-put`), **Suya Spot**
(`/v/suya-spot`) and **Green Bowl** (`/v/green-bowl`).

Demo staff accounts, test mode only. Every account uses PIN `123456`:

| Kitchen | Phone |
| --- | --- |
| Mama Put Kitchen | `08000000001` |
| Suya Spot | `08000000002` |
| Green Bowl | `08000000003` |
| All three kitchens (multi-kitchen owner) | `08000000009` |
| OAU Campus Shuttle (tickets, needs `FEATURE_TICKETS=true`) | `08000000004` |

Sign in at `/vendor/login`. Sessions last 12 hours. Use **Sign out** before
handing the phone to another kitchen, or use **Switch kitchen** when the owner
account is linked to more than one.

The login form takes the staff phone number plus the six-digit staff PIN. It
is not the admin password, and a random phone number is refused on purpose:
only the numbers above exist. On the `test` Novac mode the login page lists
every demo kitchen with a tap-to-fill **Use** button, and each card on `/demo`
links straight to `/vendor/login?phone=...` with the number prefilled.

The demo student account is **Ada Obi**, phone `08000000010`, PIN `123456`,
with email `ada.obi@example.com`. Sign in at `/me/login`. A guest order placed
with that phone joins the account on first sign-in.

The demo rider is **Nosh Demo Rider**, phone `08000000011`, PIN `123456`, with
test payout details on file. Sign in at `/rider/login`. Riders only see open
jobs after a kitchen marks a delivery order ready.

Each seeded kitchen has five items, six past collected orders and its payout
account. Menus have search, category chips, per-item **Customize** options
(extra protein, spice level) and a free-text “anything the kitchen should
know?” preferences box at checkout. Items with a photo URL (admin-managed)
show the photo; others show a designed tile. **Mama Put has one seeded
settlement batch** covering two orders; it is labelled `SIMULATED` because no
real transfer was made for demo data.

### Judge path

1. Open `/v/mama-put`, filter by category or search, tap **Customize** on a
   dish (e.g. extra protein, no pepper), add a preference note and pick ASAP
   (labelled with the kitchen’s prep estimate), then submit. The order is
   created as `AWAITING_PAYMENT`; it is not visible to the kitchen.
2. Complete the Novac checkout when keys are configured. Nosh's own order call
   answers in about a second, but Novac's hosted checkout page itself can take
   several seconds to appear (measured 4 to 12 seconds). A full-screen handoff
   ("Creating your order", then "Opening Novac checkout") names the kitchen,
   total and reference while you wait, and the browser connection to Novac is
   preconnected from the page head. Stay on that screen; do not close the tab.
   You return to `/o/NOSH-...?source=redirect`, which runs Verify immediately.
3. Confirm the order turns `PAID` only with a matching reference, amount and
   currency. The order page shows the Novac status, channel and verification
   time.
4. Sign in at `/vendor/login` as Mama Put with phone `08000000001` and PIN
   `123456`. The ticket shows modifiers
   and the student’s preference note. Accept, mark ready, and collect with
   the student's six-character code. The console polls every five seconds,
   chimes on a new paid order, and shows a live countdown that turns amber at
   5:00 and red at 2:00 before the automatic refund.
5. Mark an order ready and leave it: the student page shows a warm window and a collection deadline, and an uncollected order closes as `EXPIRED` without a refund (the kitchen is still paid).
6. After collection, rate the order (1-5 stars) on its tracking page; the
   average shows on the kitchen page and vendor console.
7. Leave a paid order unaccepted for ten minutes to see the automatic reject and
   full refund.
8. Sign in at `/admin` and open **Settlements** to run a payout batch. Vendors are
   paid the subtotal of `COLLECTED`, not-yet-paid-out orders. The platform fee
   stays with Nosh. Test-mode refusals are recorded as `SIMULATED`.
9. Sign in at `/me/login` as the demo student (`08000000010`, PIN `123456`).
   Guest orders placed with that phone attach on sign-in. `/me` shows active
   orders first, then past orders with kitchen, items, amount, date and rating.
   **Reorder** rebuilds the cart at today's prices and availability, then goes
   straight to checkout. Saved details prefill checkout, and up to three saved
   spots (hall plus landmark) prefill the delivery form.
10. Place a delivery order from `/v/mama-put`: choose **Delivery**, select a
    zone, add a landmark, and submit. The Novac amount is food + platform fee +
    delivery fee in one charge.
11. As the kitchen, accept and mark the order ready. Delivery uses **two
    different codes**, and mixing them up is the one confusing step. The
    kitchen screen shows a **Rider pickup code** (the order's six-character
    pickup code) once the order is `READY` or `ASSIGNED`; the rider reads that
    code from the kitchen. The student never has this code. Sign in at
    `/rider/login` as `08000000011` / `123456`, open **Open jobs**, and take it.
    The job shows the fee, kitchen, zone and landmark. Confirm pickup with the
    kitchen's six-character code.
12. The student page shows **Rider on the way** and only their four-digit
    delivery code. The rider enters that code to complete the delivery. A wrong
    code is rejected (including the kitchen pickup code), and the rider never
    receives the student's delivery code from the server. Five wrong codes lock
    the job for 15 minutes, counted in the database, so the four digits cannot
    be guessed. Verified live end to end on order
    `NOSH-MAMAPUT-09DB9A81`: the delivery code was refused at pickup, the
    kitchen code was refused at delivery, and the student code completed it.
13. Open the admin **Delivery** tab to see the live board, delivery zones,
    rider approvals and bank details, and rider earnings. Run **Run rider
    payouts** to pay each rider the delivery fees for completed deliveries,
    behind the same bank name check as vendor payouts.
14. To see the no-rider path, mark a delivery order ready and do not take it as
    a rider. After 15 minutes the student can switch to pickup for a delivery
    fee refund, or keep waiting. An admin can also fail a delivery before
    pickup for a full refund.

---

## How the payment path works

```
Student checkout
      │
      ▼
POST /api/orders ──► Order(AWAITING_PAYMENT) + Payment(INITIATED)
      │
      ▼
Novac /api/v1/initiate ──► paymentRedirectUrl
      │
      ▼
Novac hosted checkout
      │
      ├── webhook ─────────────┐
      ├── return redirect ─────┤──► Verify (reference + amount + currency)
      └── student page poll ───┘         │
                                        ▼
                             Payment(SUCCESSFUL), Order(PAID)
                                        │
                                        ▼
                                  kitchen sees it
```

**Verify-first is the rule.** The webhook, the return redirect and the page poll
are triggers only. None of them can move an order to `PAID`. Only
`syncPaymentFromNovac()` can, and only after `validateVerification()` confirms:

1. Novac reports a successful Verify call.
2. The reference matches the payment record.
3. The **amount** matches the payment amount, in kobo.
4. The currency is `NGN`.
5. The Verify response carries real payment evidence, a non-empty channel,
   `card.last4Digits`, or `transferDetail.accountNumber`, or a successful
   webhook for the reference was received. Novac test mode reports
   `successful` for initiated-but-unpaid checkouts with all evidence fields
   empty; those stay `PENDING` and polling continues.

`chargedAmount` is displayed for reconciliation but is never the match field,
Novac may add its fee on top of the requested amount.

### Money

- All database amounts are **integer kobo**.
- Novac takes and returns **naira**.
- Conversion happens only at the API boundary:
  - outbound `amount` / split `split_value`: `koboToNaira()`
  - inbound `amount`, `fee`, `chargedAmount`, balances: `nairaToKobo()`
- There are no float amounts in storage and no `*100` sprinkled through the UI.
- The platform fee is integer kobo (`PLATFORM_FEE_KOBO`, default `5000` = ₦50) and
  is overridable from the admin `Setting`.

### Status machines

Payments: `INITIATED → PENDING → SUCCESSFUL → REFUNDED` plus `FAILED`,
`ABANDONED` and `REVERSED`. A later `SUCCESSFUL` may override `FAILED` or
`ABANDONED` because Novac retries and events can arrive out of order. A
successful payment is never downgraded.

Orders, pickup: `AWAITING_PAYMENT → PAID → ACCEPTED → READY → COLLECTED`,
with `REJECTED → REFUNDED`, `EXPIRED`, `PAYMENT_FAILED` and `ABANDONED`
branches.

Orders, delivery: `AWAITING_PAYMENT → PAID → ACCEPTED → READY → ASSIGNED →
PICKED_UP → DELIVERED`. A delivery that cannot be completed before pickup can
be failed for a full refund. Delivery orders never use the pickup code as
proof of handoff, and the kitchen cannot collect them from the counter.

### Webhooks

`POST /api/webhooks/novac` stores every payload in `WebhookEvent` before doing
anything else. Processing is idempotent: duplicate deliveries do not duplicate
the status transition. Webhooks are acknowledged immediately and processed
after the response.

Novac does not send a signature header, so the payload is never trusted. The
source IP is recorded and checked against `NOVAC_WEBHOOK_IP`; in test mode a
mismatch is logged but accepted, in live mode it is rejected only when
`ENFORCE_WEBHOOK_IP=true`.

### Refunds and the 10-minute rule

- A vendor reject or admin refund before pickup always refunds the **full
  verified amount**.
- Delivery has one **partial refund** path: when a student switches an
  unassigned delivery to pickup, only the delivery fee is refunded through
  Novac's partial-refund endpoint. The order keeps its food charge and becomes
  a pickup order.
- The `Refund.kind` column separates `FULL` from `PARTIAL`, so full-refund
  reconciliation never mistakes a delivery-fee refund for a refunded order.
- After a rider has picked the food up, neither the student nor an admin can
  refund it from the product. The delivery must be completed or handled
  outside the app.
- In test mode, if Novac refuses a refund, the refund is recorded as `SIMULATED`
  and labelled in the UI. It is never presented as a real refund.
- A `PAID` order not accepted within 10 minutes is rejected and refunded. Because
  the free deployment has no always-on worker, the rule runs lazily on vendor
  dashboard, student order page and admin page loads, plus the
  `GET/POST /api/cron/auto-reject` endpoint protected by `CRON_SECRET`.
  `.github/workflows/background-jobs.yml` calls that endpoint every 5 minutes
  once a `CRON_SECRET` Actions secret is set (same value as the Vercel env),
  so refunds, expiry and notifications run even when nobody opens a page.

### Order notifications

Paid, accepted, ready, rider-picked-up, delivered, rejected, refunded,
expired and payment-failed transitions queue one deduped `Notification` row per
channel, then dispatch best-effort. A
provider failure never rolls back the order transition; failed rows retry
lazily (order poll, admin overview, cron) up to three attempts. The admin
console’s **Notification log** shows `SENT`, `FAILED` or `SIMULATED`.

- **Email (first):** branded HTML ticket (summary table, money breakdown,
  pickup-code block, CTA) sent through [Brevo](https://www.brevo.com) when
  `BREVO_API_KEY` and `EMAIL_FROM` are set, or through
  [Resend](https://resend.com) when only `RESEND_API_KEY` is set. Brevo wins
  when both keys exist. Until a provider is set, rows are stored as
  `SIMULATED` for audit.
- **WhatsApp:** automated sending uses the WhatsApp Cloud API when
  `WHATSAPP_ACCESS_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID` are set. Independently
  of any key, the order page offers a free `wa.me` link with the update
  prefilled.
- **SMS:** automated sending uses Termii when `TERMII_API_KEY` +
  `TERMII_SENDER_ID` are set (this needs an approved sender ID and credit;
  there is no reliable free SMS API in Nigeria). The order page’s `sms:` link
  is free and needs no key.

#### Email that reaches students

Email is optional. The pickup, delivery and ticket codes are always shown on
the order page, so nothing depends on email arriving. Nosh sends through Brevo
when `BREVO_API_KEY` is set, which is the free route that reaches any inbox
without owning a domain. The admin **Notification log** shows a red banner
while the sender is Resend's test address or any email fails.

**Brevo without a domain (free tier, 300 emails a day)**

Brevo verifies a single sender address rather than a whole domain, so an
address you already own is enough.

1. In Brevo, open **Senders, Domains & Dedicated IPs**, then **Senders**, and
   add the address that should appear in the From line. Enter the code Brevo
   emails you.
2. Open **SMTP & API**, then **API keys**, and create a key with only
   **Transactional email: Read/write**. Copy it once; Brevo does not show it
   again.
3. Add it to Vercel as `BREVO_API_KEY` (Project, Settings, Environment
   Variables, or `vercel env add BREVO_API_KEY production`).
4. Set `EMAIL_FROM` to the verified sender exactly, for example
   `EMAIL_FROM="Nosh <you@gmail.com>"`, then redeploy. A mismatch is refused by
   Brevo and appears as `FAILED` in the Notification log.
5. Place a test order with a different email address and confirm the log shows
   `SENT` with provider `brevo`.

A free mailbox such as Gmail is not DKIM aligned for its own domain when
another service sends it. Brevo keeps the display name but rewrites the address
domain to `<account-id>.brevosend.com`, so the delivered From line reads
`Nosh <you@xxxx.brevosend.com>`. Some recipients may still see the message in
spam. For a real launch, verify a domain and send from it.

Verified live on 2026-12-15: a production order notification to an outside
inbox was recorded as `SENT` with provider `brevo` and a Brevo relay message id,
and the branded HTML ticket arrived with the order reference and summary intact.

**Resend with a domain (permanent sender)**

Resend's `onboarding@resend.dev` sender only delivers to the Resend account
owner. Nosh keeps Resend as a fallback when `RESEND_API_KEY` is set and
`BREVO_API_KEY` is not.

1. Own a domain you control DNS for (for example `yourdomain.com`).
2. In Resend, open **Domains**, choose **Add Domain**, enter the domain
   (a subdomain such as `mail.yourdomain.com` is fine) and pick a region.
3. Add the DNS records Resend shows (SPF and DKIM TXT records, and the MX
   record for the return path) at your DNS provider, then press **Verify** in
   Resend. Status must read **Verified**.
4. Set the sender on Vercel (Project, Settings, Environment Variables, or
   `vercel env add EMAIL_FROM production`):
   `EMAIL_FROM="Nosh <orders@yourdomain.com>"`. `RESEND_API_KEY` must already
   be set. The old `NOTIFICATION_FROM_EMAIL` name still works if `EMAIL_FROM`
   is empty.
5. Redeploy, place a test order with a non-owner email, and check the admin
   Notification log shows `SENT` and the banner is gone.

### Payouts

Vendor batches:

- Batch = sum of `COLLECTED` pickup orders and `DELIVERED` delivery orders
  where `payoutId` is null and `splitSettled` is false.
- The vendor receives the **subtotal only**; the platform fee and delivery fee
  stay outside the vendor batch.
- A Novac bank account-name check must succeed before the transfer.
- Payouts are behind `FEATURE_PAYOUTS`.
- Test-mode refusals are recorded as `SIMULATED` and labelled. Live failures
  release the orders back to the unassigned pool and mark the batch `FAILED`.

Rider batches:

- Batch = sum of the delivery fee for `DELIVERED` orders where
  `riderPayoutId` is null.
- Each rider gets one transfer per batch, with the same bank name check.
- Rider payouts are separate from vendor payouts and have their own
  `RiderPayout` reference (`RIDERPAYOUT-...`).
- Test-mode refusals are recorded as `SIMULATED`; a live failure releases the
  orders so the next batch retries them.

### Shuttle tickets

Behind `FEATURE_TICKETS` (default **off**). A vendor has a `kind`: `KITCHEN`
(every existing vendor) or `TRANSPORT`. The seed creates **OAU Campus
Shuttle** with fixed-price campus routes as items. It reuses the order,
payment, refund and notification code; there is no second payment path.

- Payment is verified exactly as for food, then the ticket is issued in the
  same transaction (status `ACCEPTED`), with no kitchen accept step.
- The code is shown as **Ticket code**. At `/vendor/login` the shuttle desk
  sees **Scan or enter ticket**; a valid code marks the order `COLLECTED`
  (boarded) once.
- A ticket is valid until 11:58 PM Lagos on the day it was paid. An unused
  ticket is expired and refunded in full through the normal refund path. This
  runs lazily (order poll, vendor and admin loads) and from the cron endpoint.
- With the flag off the home page hides the card, `/v/oau-shuttle` returns
  404 and checkout refuses tickets.

### Split payments

`FEATURE_SPLIT=true` enables an optional Novac split at checkout, using the
vendor's `splitReferenceCode` and the order subtotal (naira, flat). If Novac
refuses the split, checkout automatically retries without it and the order
settles later through normal payouts. Split is **off by default**.

---

## Novac endpoints used

Base URL: `https://api.novacpayment.com` (`NOVAC_API_BASE_URL`).

| Capability | Endpoint | Key |
| --- | --- | --- |
| Initiate checkout | `POST /api/v1/initiate` | public first, secret on 401/403 |
| Verify | `GET /api/v1/checkout/{reference}/verify` | secret |
| Verify fallback | `GET /api/v1/transaction/{reference}/verify` | secret |
| Refund | `POST /api/v1/refund` | secret |
| Partial refund | `POST /api/v1/partial-refund` | secret |
| Refund status | `GET /api/v1/refund/{reference}` | secret |
| Bank list | `GET /api/v1/banks/NG` | secret |
| Bank name check | `POST /api/v1/banks/account/verify` | secret |
| Payout transfer | `POST /api/v1/transfers` | secret |
| Transfer status | `GET /api/v1/transfers/{reference}` | secret |
| Balance | `GET /api/v1/balance/NGN` | secret |
| Checkout virtual account | `POST /api/v1/virtual-account` | secret |
| Virtual-account banks | `GET /api/v1/virtual-accounts/bank-list` | secret |

The key choice is centralised in `NOVAC_KEY_POLICY` in `lib/novac.ts` and can be
overridden per endpoint with `NOVAC_KEY_OVERRIDES`, for example
`{"initiate":"secret"}`. The client retries once with the other key on
`401`/`403` and records which key worked in `NovacLog`.

Documented verify statuses mapped by the client: `pending`,
`verification_pending`, `successful`, `failed`, `abandoned`, `reversed`. Extra
spellings are mapped defensively.

### Smoke check

```bash
npm run smoke
# complete the printed checkout URL, then:
npm run smoke -- --verify <reference>
# or: npx tsx scripts/novac-smoke.ts
```

The script loads `.env.local` / `.env` and initiates a ₦100 checkout, printing
the HTTP status, key kind and the full redacted response. It deliberately
does **not** verify the fresh reference: a pre-payment Verify appears to
poison Novac test-mode transactions. Verify only after payment, with
`--verify`. It exits non-zero on failure. With no keys it explains what is
missing instead of pretending to pass.

> **Current status (2026-12-11):** the smoke run passes against Novac test
> mode, initiate succeeds with the public key, Verify with the secret key.
> Two test-mode quirks are now handled and documented in `DECISIONS.md` with
> full before/after Verify responses: Verify reports `successful` for
> initiated-but-unpaid checkouts (Nosh stays `PENDING` until real payment
> evidence or a successful webhook arrives), and the hosted checkout page's
> fee step currently returns HTTP 400 in test mode.

---

## Run it

### Requirements

- Node 20+
- PostgreSQL 14+ (Neon, Vercel Postgres, Supabase, or local)

### Setup

```bash
npm install
cp .env.example .env.local
# fill DATABASE_URL, ADMIN_PASSWORD, ADMIN_SESSION_SECRET and Novac keys
npx prisma generate
npm run db:push
npm run seed
npm run dev
```

Open <http://localhost:3000>. Without Novac keys the UI still works, but
checkout fails honestly and the order is recorded as failed rather than paid.

### Environment

Every variable is listed in `.env.example`. Required for a working payment flow:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `ADMIN_PASSWORD` | Admin console password |
| `ADMIN_SESSION_SECRET` | HMAC secret for cookies (falls back to `ADMIN_PASSWORD`) |
| `NOVAC_PUBLIC_KEY` / `NOVAC_SECRET_KEY` | Novac API keys |
| `NOVAC_MODE` | `test` or `live`; inferred from keys when omitted |
| `NEXT_PUBLIC_APP_URL` | Public base URL for Novac redirects |
| `PLATFORM_FEE_KOBO` | Default platform fee in kobo |
| `FEATURE_PAYOUTS` | Enable settlement batches |
| `FEATURE_DELIVERY` | Enable delivery zones, rider jobs and delivery checkout (default true) |
| `FEATURE_TICKETS` | Enable shuttle tickets (default false) |
| `EMAIL_FROM` | Sender name and address; must be a Brevo-verified sender, or an address on a Resend-verified domain |
| `BREVO_API_KEY` | Brevo transactional email key; preferred provider when set |
| `FEATURE_SPLIT` | Enable optional split settlement |
| `CRON_SECRET` | Protects the optional auto-reject cron endpoint |

See `.env.example` for the full list, including webhook IP controls and key
overrides.

### Tests

```bash
npm test
npm run build
```

Tests start an embedded PostgreSQL instance on port `55439`, push the Prisma
schema into `nosh_test`, and use a fake Novac gateway. **Novac is mocked only in
tests**; no test contacts the real API. The suite covers:

- naira/kobo conversion, the 100× amount mistake, and the Verify gate
  (reference, amount, currency, `chargedAmount` ignored)
- payment and order status machines
- verify-first flow: a mismatched Verify leaves the order unpaid
- webhook idempotency and out-of-order success after failure
- pickup code consumption exactly once
- reject/refund, test-mode `SIMULATED` refunds, and the 10-minute auto-reject
- payout batching: subtotal only, idempotent, excludes split-settled orders,
  test-mode `SIMULATED` payouts
- delivery checkout: one Novac charge covers food, platform fee and delivery
  fee; zone and landmark are required
- rider jobs: two riders cannot take the same job; the kitchen pickup code
  confirms pickup and the student delivery code confirms delivery; a wrong
  delivery code is rejected
- delivery refunds: switching to pickup refunds only the delivery fee as
  `PARTIAL`; failing before pickup refunds the full order; post-pickup refunds
  are refused
- delivery settlements: riders are paid the delivery fees, vendors the food
  subtotal of delivered orders, and missing rider bank details leave earnings
  unpaid

### Deploy

1. Create a Postgres database and set `DATABASE_URL` on the host.
2. Set every required variable from `.env.example` in the hosting dashboard.
   Never commit `.env` or `.env.local`.
3. Set `NEXT_PUBLIC_APP_URL` to the public URL.
4. Run `npx prisma db push` (or `prisma migrate deploy` if you adopt migrations)
   and `npm run seed` against the production database.
5. Point the Novac webhook at `https://<host>/api/webhooks/novac`.
6. For automatic 10-minute rejects, call `/api/cron/auto-reject` with
   `Authorization: Bearer $CRON_SECRET` from a scheduler; otherwise lazy
   enforcement still applies whenever the dashboards are opened.

---

## Architecture

```
app/
  page.tsx                    landing / kitchens
  v/[slug]/                   menu + cart + checkout form
  o/[reference]/              student ticket, pickup or delivery code, timeline
  vendor/                     staff phone+PIN login, server sessions, live board
  rider/                      rider phone+PIN login and open/active jobs
  me/                         optional student account, history and reorder
  admin/                      menus, delivery, refunds, payouts, settings
  demo/                       judge guide and seeded logins
  api/
    orders/                   create order, student poll + verify
    webhooks/novac/           store-then-process webhook
    vendor/                   login, dashboard poll, actions, collect, settings
    rider/                    login, jobs, take, pickup, deliver
    student/                  register, login, logout, account, spots
    admin/                    login, overview, vendors, delivery, refunds, payouts, settings
    cron/auto-reject/         optional protected worker
    health/                   DB + config presence
components/
  order-builder.tsx           cart, pickup/delivery choice and checkout form
  order-tracker.tsx           student live ticket, rider card and codes
  vendor-console.tsx          kitchen board, chime, pickup code
  rider-login.tsx             rider phone and PIN sign in
  rider-console.tsx           open jobs, active deliveries, earnings
  student-login.tsx           phone and PIN sign in or create account
  student-account.tsx         active orders, history, reorder, saved spots
  admin-console.tsx           operations console
lib/
  novac.ts                    client, key policy, field mapping, logging
  payments.ts                 Verify-first state transitions
  refunds.ts                  full refunds + SIMULATED fallback
  payouts.ts                  settlement batches + name check
  webhooks.ts                 idempotent trigger handling
  orders.ts                   order creation + initiate + split fallback
  money.ts                    kobo <-> naira
  auth.ts / session.ts        scrypt PINs, HMAC cookies, server session rows
  student-auth.ts             student registration, PIN login and sessions
  student-account.ts          order history, guest order attach, saved spots
  reorder.ts                  rebuild a past cart at current prices
  delivery.ts                 zones, rider jobs, delivery codes, partial refunds
  rider-auth.ts               rider PIN login, approval gate and sessions
prisma/
  schema.prisma               Nosh data model
  seed.ts                     idempotent demo
scripts/
  novac-smoke.ts              real Novac smoke check
```

Key data rules:

- `Payment` is one-per-order (`orderId` unique).
- `PaymentEvent` records every real payment transition with its source.
- `WebhookEvent` stores the raw payload, source IP, allowlist result and outcome.
- `NovacLog` stores redacted request/response pairs.
- `Payout.orderIds` plus `Order.payoutId` make vendor batch membership explicit.
- `RiderPayout.orderIds` plus `Order.riderPayoutId` make rider batch membership explicit.
- `Refund` rows keep the provider reference, amount, `FULL`/`PARTIAL` kind and
  failure reason.
- `DeliveryZone.vendorId` null means a campus default; a kitchen's own zones
  replace the default list for that kitchen.
- `Order.fulfilment` is `PICKUP` or `DELIVERY`; delivery stores the zone name,
  landmark, flat fee, fee refunded, rider id, delivery code and timestamps.

---

## Security notes

- Staff, student and rider PINs are hashed with scrypt. Vendor, student and
  rider sessions are server-side rows behind httpOnly, secure, sameSite=lax
  cookies; sign out deletes the row. The three session types are separate.
- Guest checkout never requires an account. A guest order joins an account
  only when the order phone matches the account and the reference is in that
  browser's local order list.
- Admin uses one password (`ADMIN_PASSWORD`) with a signed session; there is no
  user table by design.
- Webhook payloads are never trusted; Verify is authoritative.
- No secrets are committed. `.env`, `.env.local` and `.next` are ignored.
- API errors do not echo keys. `NovacLog` redacts key material.
- Pickup codes are unique per vendor and can only be consumed once.
- Delivery codes are four digits, returned only to the student's order page and
  email, never to a rider API. Riders see the student's first name, zone,
  landmark and a call link; the phone is hidden after delivery.

## What is deliberately not built

- Saved cards and payment methods. The account stores order history only.
- Live rider GPS, route optimisation and proof-of-delivery photos.
- Favourites and push notifications.
- Refunds after rider pickup, or discretionary partial refunds beyond the
  delivery-fee switch. The product refunds the full verified amount before
  pickup.
- A multi-admin role model. One admin password is the whole role system.
- Always-on background workers. The 10-minute rule, delivery offer window and
  notification retries are lazy plus optional cron.

## Team

Built at GDG OAU × Novac Builders Jam 2026.

- Product and engineering: Nosh
- Landing page motion and the "Good to know" FAQ: vincentDev ([vincentofweb3](https://github.com/vincentofweb3))
- Payments: [Novac](https://novacpayment.com)
