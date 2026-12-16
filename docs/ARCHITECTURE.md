# Nosh architecture

The payment path, money rules, status machines, webhooks, refunds, payouts and
the code layout. The README summarises the parts a judge needs.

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
