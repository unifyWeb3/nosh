# Nosh, decisions and open questions

This is the working log of defaults, guesses and verification gaps. It is not
marketing copy. Items marked **verified** were checked against the Novac OpenAPI
document or exercised in the test suite; everything else is a stated assumption.

## Product

| # | Decision | Why |
| --- | --- | --- |
| 1 | Product is **Nosh**, order references start `NOSH-`. | Product rename request. Package name, UI, seed data, docs and titles all use Nosh. |
| 2 | Pickup-only campus food. No delivery, no student accounts. **Superseded by 61 (accounts) and 64 (delivery).** | The order-ahead-and-collect loop is the whole product; every extra surface weakens it. |
| 3 | Checkout is the only exposed payment flow. `Payment.method` and the virtual-account client remain in the data model/lib. | The jam asked for checkout; keeping the capability avoids deleting working code, but the UI does not offer it. |
| 4 | Demo PIN is `123456` for all seeded kitchens; admin password comes from `ADMIN_PASSWORD`. | Easy for judges, no secret in the repository. |
| 5 | Seeded settlement batch is labelled `SIMULATED`. | No real transfer is made for demo data; claiming a successful payout would be false. |

## Money and amounts

| # | Decision | Why |
| --- | --- | --- |
| 6 | All storage is **integer kobo**. Novac amounts are **naira**. | Removes float drift and the classic 100× error. `koboToNaira()` / `nairaToKobo()` are the only boundary converters. |
| 7 | Verify gate matches **reference + amount + currency**. `chargedAmount` is never used for matching. | Novac may add its fee on top; `chargedAmount` can legitimately exceed the order amount. |
| 8 | Outbound initiate/refund/transfer/split amounts use naira; inbound amount/fee/chargedAmount/balance use kobo. | Verified from the Novac OpenAPI field types and examples (naira, decimals). |
| 9 | Platform fee defaults to **₦50 (5000 kobo)** and is overridable by `Setting("platformFeeKobo")`. | Small enough for campus orders; admin can change it without a deploy. |
| 10 | Payout uses the **subtotal only**; platform fee stays with Nosh. | The fee is Nosh revenue; paying it out would make the business model negative. |

## Novac integration

| # | Decision | Why / status |
| --- | --- | --- |
| 11 | `/api/v1/initiate` uses the **public key first**, retries with the secret key on `401`/`403`. | **Verified 2026-12-11** by `npm run smoke` against the test keys: public key returned HTTP 200 with `data.paymentRedirectUrl`; no retry was needed. Retry-on-401/403 remains as defence. |
| 12 | Verify uses `GET /api/v1/checkout/{reference}/verify`, falling back to `/api/v1/transaction/{reference}/verify` on 404/405. | **Verified 2026-12-11**: the checkout verify path returned HTTP 200 with the secret key in test mode. Fallback remains defensive. |
| 13 | Key choice is one map (`NOVAC_KEY_POLICY`) with per-endpoint override JSON. | The smoke script prints which key actually worked; when it succeeds, update the map rather than hard-coding in callers. |
| 14 | Verify statuses map `pending`, `verification_pending`, `successful`, `failed`, `abandoned`, `reversed`; extra spellings are accepted defensively. | The six documented values come from the OpenAPI enums. Unknown values leave the payment unchanged and record the raw status in `lastVerifyError`. |
| 15 | Webhooks are triggers only. Nothing becomes paid from a webhook payload. | Novac has no documented signature header. Verify is the trust boundary. |
| 16 | Store the webhook first, acknowledge, then process. Duplicate deliveries are idempotent. | Prevents lost events and duplicate transitions. A DB failure returns 500 so Novac retries. |
| 17 | Webhook IP `18.233.137.110` is the documented/default source. Test mode logs mismatches but accepts; live rejects only with `ENFORCE_WEBHOOK_IP=true`. | Avoids locking a demo out while keeping a production switch. **Verified live 2026-12-12**: a real Novac test webhook for `NOSH-MAMAPUT-CF3361A4` arrived with `ipAllowed: true` and processed `verified:SUCCESSFUL`. |
| 18 | A later `SUCCESSFUL` may override `FAILED`/`ABANDONED`; success is never downgraded. | Novac retries and events arrive out of order. Tested. |
| 19 | Page polling throttles Verify to once per 10 seconds; redirects and webhooks force a fresh check. | Prevents hammering Novac while keeping the return-from-checkout path instant. |
| 20 | Split payment is behind `FEATURE_SPLIT`, **off by default**, flat split of the subtotal in naira, vendor `splitReferenceCode`. | Optional jam feature; fails back to normal checkout on refusal, then settles by payout. |
| 21 | Virtual-account response mapping is defensive (multiple field spellings). | The OpenAPI response shape is undocumented; the capability is not exposed in the UI. |
| 22 | Refund calls are full-amount only from the product. Partial-refund client exists but is unused. **Superseded by 69 for the delivery-fee switch; all other refunds stay full-amount.** | The rules require reject = full refund. A partial refund has no product surface yet. |
| 23 | Test-mode refund/payout refusals are recorded as `SIMULATED`, never as success. | Honesty rule for the demo; UI labels them. In live mode a refused refund leaves the order `REJECTED` with a `FAILED` refund. |
| 24 | Bank list falls back to a static Nigerian list only when Novac is unreachable. Admin shows the source. | The admin must be able to set up a vendor before keys exist, without pretending the list came from Novac. |

## Orders, time and operations

| # | Decision | Why |
| --- | --- | --- |
| 25 | Order statuses: `AWAITING_PAYMENT`, `PAID`, `ACCEPTED`, `READY`, `COLLECTED`, `REJECTED`, `REFUNDED`, `PAYMENT_FAILED`, `ABANDONED`. **Extended by 71 with the delivery statuses.** | Requested set. Payment success is the only path to `PAID`. |
| 26 | Ten-minute auto-reject is **lazy** (vendor dashboard, student order, admin page) plus optional protected cron. | A free Vercel deployment cannot guarantee a per-minute worker. |
| 27 | Reject/refund sets `REJECTED` then `REFUNDED` on provider confirmation; `rejectionReason` records why. | Keeps both facts visible in the timeline. |
| 28 | Pickup codes are six characters from an unambiguous alphabet, unique per vendor, consumed once under a row lock. | Prevents shoulder-surfing confusion and double collection. Tested. |
| 29 | Sessions are stateless HMAC cookies (`nosh_admin`, `nosh_vendor`, 12h); PINs are scrypt hashes. | No session table needed for one admin and a few kitchens. |
| 30 | Rate limits are in-memory per instance. | Enough for a campus demo; not a distributed guarantee. |
| 31 | The app refreshes vendor dashboards every 5 seconds and student order pages every 4 seconds. | Matches the requested vendor cadence and keeps the student page live. |
| 32 | Seed deletes and recreates `NOSH-SEED-*` orders and `PAYOUT-SEED-*` batches on each run. | Idempotency without duplicating demo data; real orders are never touched. |
| 33 | Vendor dashboard typing a pickup code is the collect action; no camera/QR scan. | Faster to build and use at a counter; QR is a later enhancement. |
| 34 | Time display uses `Africa/Lagos`; daily boundaries use WAT (UTC+1, no DST). | OAU campus is in Lagos time; avoids server-timezone drift. |
| 35 | Test suite uses an embedded PostgreSQL on port `55439`, not the developer's database. | Tests truncate tables; they must never touch real data. |
| 36 | Novac is mocked **only in tests**; the app and smoke script always call the real client. | Required test isolation without shipping a mock payment mode. |
| 37 | A Verify verdict of `successful` counts as paid **only with payment evidence**: non-empty `channel`, or `card.last4Digits`, or `transferDetail.accountNumber` in the Verify response, or a received successful webhook for that reference. Otherwise the payment stays `PENDING` and polling continues. | **Verified live 2026-12-11**: Novac test mode returns `status:"successful"` (HTTP 200, `gatewayResponseCode:"00"`) for initiated-but-unpaid checkouts with all evidence fields empty. Status-mapping tests in `tests/novac-money.test.ts` pin this exact response; `tests/order-flow.test.ts` proves such an order never reaches `PAID` and pays once evidence (or a successful webhook) arrives. |
| 38 | **Never call Verify before the checkout redirect returns or a webhook arrives.** Student polling (`syncPaymentForOrderPoll`) verifies only after a redirect return, after a received successful webhook, or once the payment already left `INITIATED` via an earlier post-payment Verify. The smoke script initiates only by default; Verify runs solely via explicit `--verify <ref>` after payment. | A pre-payment Verify in test mode poisons the transaction (fee step 400 `Transaction record does not exist`, `card-payment` 400, evidence never populates, see the 2026-12-12 clean retest below). Commits `e35496b` (poll gate + smoke) and `930e697` (redirect-return detection). |
| 39 | Hosted checkout is the only/default payment flow. No `FEATURE_CUSTOM_CHECKOUT` card form was added. | The clean retest (no pre-payment Verify) completed end-to-end on the hosted page: fee step HTTP 200, `card-payment` HTTP 200, redirect return, app Verify → `PAID`. The earlier fee-step 400s all involved transactions that had been verified before payment. If live mode ever shows fee failures on untouched transactions, revisit a `card-payment` fallback then. |
| 40 | Pending refunds are reconciled lazily against Novac’s refund-status endpoint (queried by payment reference; the refund-reference form 404s). | Live lesson 2026-12-12: auto-reject refund submitted `pending`, Novac settled it, Nosh stayed `PENDING`/`REJECTED` forever. `syncPendingRefunds` now runs on admin overview, order poll, and refund retries (`e40765c`). |
| 41 | No student accounts yet. Guest checkout stays; “My orders” on the home page lists orders remembered in this browser (`localStorage`), linking to the tracking page. **Superseded by 61; browser-local orders remain for guests.** | Chowdeck-style accounts (OTP signup, wallet, saved cards, cross-device order history) are the roadmap, not the starting point: guest checkout has zero signup friction for a one-off campus order, and accounts add auth/support cost. Ship phone-OTP accounts when reorder/history across devices is demanded, vendor/admin dashboards already exist per-role. |
| 42 | `/admin` (and vendor console) are **not linked from the public header**. Vendor console stays in the footer’s Operators column for kitchen discovery; Admin is unlinked everywhere public. | Hiding a link is not security, `/admin` remains password + signed-session protected either way, but advertising the operator surface in consumer nav invites attacks/typosquatting confusion and looks unfinished to students. Operators bookmark their console. |
| 43 | The vendor console shows a live acceptance countdown per paid order, a top “oldest ticket” banner, and audible escalation at 5:00 and 2:00 remaining. The backend still owns the hard 10-minute rule; the UI only mirrors `AUTO_REJECT_AFTER_MS`. | The live test order auto-refunded because nobody saw it in time. A static “accept within 10 min” label was not enough; the countdown turns the deadline into an operational cue without changing refund policy. Thresholds live in `lib/order-policy.ts` so client and server cannot drift. |
| 44 | Vendor insights show **paid orders today**, average order value, average payment-to-accept time, and collected-today vs the **same elapsed window yesterday**. | Chowdeck’s vendor home leads with orders/revenue/average order and settlement state. Nosh already had raw numbers; surfacing them makes slow acceptance visible before it becomes refunds. Comparing the same elapsed window avoids the “today is behind” false alarm in the morning. |
| 45 | Menu search is client-side, case-insensitive, matches name and description, and moves sold-out dishes below available ones. | A campus menu is small enough that client filtering is instant and needs no API or index. Sold-out items stay visible (students know the dish exists) but do not block the orderable list. Photos and stored categories are deferred until kitchens supply real images. |
| 46 | Order notifications use a database outbox (`Notification` rows, deduped by order + event + channel) with provider-neutral dispatch. Email goes through Resend when `RESEND_API_KEY` + `NOTIFICATION_FROM_EMAIL` are set; WhatsApp Cloud API and Termii SMS are optional env-gated channels. Without a provider the row is stored as `SIMULATED`, never silently dropped. | Email first because Resend has a free tier and needs only a sender/API key. WhatsApp/SMS APIs that actually deliver in Nigeria require an account and (for SMS) credit, so they are wired but not faked: the tracking page always offers free `wa.me` and `sms:` deep links with a prefilled order update. Dispatch is lazy (transition, order poll, admin overview, cron) because the free deployment has no always-on worker; failures retry up to 3 attempts and never fail the underlying order transition. |
| 47 | Order emails are branded HTML tickets (stored `htmlBody`) with an order-summary table, money breakdown, pickup-code block and one CTA; text is a structured fallback. Pickup is a segmented choice, ASAP (labelled with the kitchen’s real prep estimate), in 30 minutes, in 1 hour, or later today, defaulting to ASAP. | The first email (plain paragraphs, repeated item line, vague “Within 1 hour”) read as unfinished in a real inbox test. Item7Go’s model applies directly: pre-order pickup, customize, ready notice, and food kept warm ~30 minutes after ready. The ticket-before-payment pattern (Roster Finance: cost and worst case on the table before clicking) is mirrored in the tray’s “Before you pay” box. |
| 48 | Modifiers are structured, server-priced options (`MenuItemModifier`, snapshotted into `itemsJson` with the unit price) created from the admin console. Free-text preferences are a separate order-level `specialInstructions` field shown to the kitchen, student and email. | Structured modifiers (extra protein ₦700, no pepper ₦0) keep money correct, the server recomputes the unit price and never trusts client totals. Free text covers what options can’t (“pack protein separately”) without pretending to price it. Chowdeck and Item7Go both surface customization at item level; their users ask for order notes explicitly. |
| 49 | Menu items carry a `category` (filter chips) and optional `imageUrl` photo; items without a photo render a designed initial tile. Students rate a collected order 1-5 stars + optional comment (one rating per order, upserted via the tracking link); averages show on the vendor page and console. | Categories + photo-ready tiles make menus scannable now; real photos need kitchen-supplied (or generated) assets per dish, no fabricated URLs. Ratings only after collection keeps them honest, and the order reference acts as the capability until student accounts exist. |
| 50 | A READY order nobody collects becomes `EXPIRED` (3 hours after ready, or 11:58 PM Lagos on the day it became ready, never sooner than the 30 minute warm window). It is **not refunded**; the kitchen is still settled its subtotal in the next payout, and the student gets an email saying so. Expiry runs lazily where the 10 minute rule runs, plus the cron. | Item7Go cancels unclaimed orders at 11:58 PM. Without a rule, a READY order sat forever and the vendor's payout was stuck on food they had already made. Refunding would make the kitchen carry the loss of a student who never came. This is a business policy, not a technical one: change `READY_EXPIRE_AFTER_MS` or refund on expiry if you want the opposite. |
| 51 | Kitchens can set daily opening hours (Lagos time, supports crossing midnight). Ordering needs both the manual open switch and being within hours; the server rejects orders outside hours with the hours in the message. Missing hours mean always within hours. | Item7Go outlets run set hours. The manual toggle alone meant a kitchen that forgot to close took orders at 2 AM that nobody would accept, ending in an auto refund. |
| 52 | "Someone else is collecting" stores an optional `collectorName` shown to the kitchen, tracker and email. The pickup code stays the only proof of collection. | Item7Go supports ordering for someone else. A name helps the counter, but names are not verified, so the code remains the authority. |
| 53 | `SUPPORT_WHATSAPP` (optional) adds a "Problem with this order?" button that opens WhatsApp with the order reference and status prefilled. Hidden when unset. | Item7Go publishes WhatsApp support lines. Prefilling the reference removes the back and forth of asking for it. |
| 54 | Run functions in `fra1`, next to the Neon database in eu-central-1, instead of the default US regions. | Production logs showed iad1 and lhr1 functions talking to Frankfurt, which added cross-Atlantic round trips to every query and made checkout slow. |
| 55 | Use `@prisma/adapter-neon` on Neon with the pooled `DATABASE_URL` (`pgbouncer=true&connect_timeout=15`), cached once per instance. Migrations run through `scripts/migrate.mjs` on `DATABASE_URL_UNPOOLED`. | One webhook logged five `Error { kind: Closed }` PostgreSQL connections before succeeding. The serverless driver reconnects cleanly and the direct URL avoids pgbouncer for DDL and advisory locks. Local and CI Postgres keep the standard engine. |
| 56 | Every order create carries a client `idempotencyKey`; a retry returns the same order and the stored `Payment.redirectUrl` instead of creating a second order. The pay button locks on first tap, shows "Opening secure Novac checkout...", offers the same link after 8 seconds, and a retry message after 20 seconds. | A double tap or a blocked in-app browser must never charge twice or strand the student. The checkout URL is stored so `/o/[reference]` can show "Continue to payment" without initiating a new transaction. |
| 57 | Only `https` URLs on Novac checkout hosts (default `novacpayment.com` and its subdomains, overridable with `NOVAC_CHECKOUT_HOSTS`) may be handed to the browser. The redirect is always `window.location.assign` in the same tab. | Novac is the only party that should receive the student after checkout. Same-tab navigation works in WhatsApp and X in-app browsers, which block popups opened after an await. |

## Live Novac test-mode responses (2026-12-11)

Real test-mode run with the workspace test keys. `npm run smoke` initiated a
₦100 checkout with the public key (HTTP 200, `data.paymentRedirectUrl`) and
verified it with the secret key. Completing payment used Novac's own
`POST /api/v1/card-payment` endpoint (the endpoint the hosted checkout page
calls) with a documented test card (`5555555555554444`, any future expiry,
CVV `123`, empty `cardHolderName` as the hosted form sends).

Two quirks matter:

1. ~~**The hosted checkout page cannot complete a payment right now.**~~
   Superseded 2026-12-12 by the clean retest below: on a brand-new app order
   that was never verified or polled before payment, the fee step returned
   HTTP 200, `card-payment` HTTP 200, and the order reached `PAID` on
   redirect return. The HTTP 400 `Transaction record does not exist` fee
   responses seen on 2026-12-11 all involved transactions that had been
   Verified before payment (quirk 2), including the smoke reference whose
   hosted-page attempts all failed at the fee step. Direct `card-payment`
   calls (same payload the page sends) also succeed on untouched
   transactions and populate Verify evidence.
2. **Calling Verify before paying appears to poison a test-mode
   transaction.** Pay-first-then-verify (`NOSH-ABTEST-…-A`): `card-payment`
   HTTP 200, Verify afterwards shows `channel:"card"`. Verify-first-then-pay
   (`NOSH-ABTEST-…-B` and six retries): `card-payment` HTTP 400 and Verify
   stays empty forever. That is why the before/after pair below uses two
   references: the before-Verify transaction can no longer be paid in test
   mode. Nosh itself only verifies after the student returns from checkout,
   so this does not affect the normal flow; it only affects pre-payment
   probing (including `npm run smoke`).

### Before payment, Verify on an initiated-only checkout (evidence empty)

Reference `NOSH-SMOKE-MXJKQM6DGY9N`, from `npm run smoke`, re-verified later;
nothing was ever paid on it. Despite `status:"successful"` and
`gatewayResponseCode:"00"`, `channel`, `card.last4Digits` and
`transferDetail.accountNumber` are all empty, Nosh maps this to `PENDING`.

```json
{
  "status": true,
  "message": "Transaction details retrieved successfully",
  "data": {
    "status": "successful",
    "id": 2106050,
    "transactionReference": "NOSH-SMOKE-MXJKQM6DGY9N",
    "amount": 100,
    "chargedAmount": 100,
    "expectedSettlementAmount": 100,
    "currency": "NGN",
    "transactionFee": 0,
    "gatewayResponseCode": "00",
    "authorizationCode": "",
    "gatewayResponseMessage": "Transaction successful",
    "domain": "test",
    "channel": "",
    "requestIp": "[REDACTED]",
    "paymentDescriptor": "NOVAC",
    "redirectUrl": "http://localhost:3000/o/NOSH-SMOKE-MXJKQM6DGY9N?reference=NOSH-SMOKE-MXJKQM6DGY9N&status=successful",
    "checkoutMetadata": "{\"smoke\": true}",
    "splitPaymentData": "{}",
    "card": {
      "first6Digits": "",
      "last4Digits": "",
      "issuer": "",
      "country": "",
      "type": "",
      "token": ""
    },
    "customer": {
      "id": "[REDACTED]",
      "customerCode": "[REDACTED]",
      "email": "smoke@nosh.ng",
      "name": "Nosh"
    },
    "transferDetail": {
      "bankCode": "",
      "bankName": "",
      "accountNumber": "",
      "sessionId": "",
      "creditAccountName": "",
      "originatorName": "",
      "originatorAccountNumber": ""
    },
    "isIpoPurchase": false
  }
}
```

### After payment, Verify on a completed test checkout (evidence present)

Reference `NOSH-ABTEST-1797029676418-A`, paid via `card-payment` with the
documented test card, then verified. `channel:"card"` is the payment
evidence; Nosh maps this to `SUCCESSFUL` (amount/reference/currency matched).

```json
{
  "status": true,
  "message": "Transaction details retrieved successfully",
  "data": {
    "status": "successful",
    "id": 2106073,
    "transactionReference": "NOSH-ABTEST-1797029676418-A",
    "amount": 100,
    "chargedAmount": 100,
    "expectedSettlementAmount": 98.5,
    "currency": "NGN",
    "transactionFee": 1.5,
    "gatewayResponseCode": "00",
    "authorizationCode": "",
    "gatewayResponseMessage": "Transaction successful",
    "domain": "test",
    "channel": "card",
    "requestIp": "[REDACTED]",
    "paymentDescriptor": "NOVAC",
    "transactionType": "sale",
    "redirectUrl": "http://localhost:3000/o/NOSH-ABTEST-1797029676418-A?reference=NOSH-ABTEST-1797029676418-A&status=verification_pending",
    "checkoutMetadata": "{}",
    "splitPaymentData": "{}",
    "card": {
      "first6Digits": "",
      "last4Digits": "",
      "issuer": "",
      "country": "",
      "type": "",
      "token": ""
    },
    "customer": {
      "id": "[REDACTED]",
      "customerCode": "[REDACTED]",
      "email": "smoke@nosh.ng",
      "name": "Nosh"
    },
    "transferDetail": {
      "bankCode": "",
      "bankName": "",
      "accountNumber": "",
      "sessionId": "",
      "creditAccountName": "",
      "originatorName": "",
      "originatorAccountNumber": ""
    },
    "isIpoPurchase": false
  }
}
```

## Clean hosted-checkout retest and Verify-call audit (2026-12-12)

Retest conditions: brand-new order created through the app UI (Mama Put
Kitchen, Jollof rice & chicken, ₦2,350.00 total), browser taken straight to
the hosted `paymentRedirectUrl`, paid with the documented success test card
`5555555555554444`. No Verify call and no order poll happened between order
creation and payment.

### Audit of every Verify-calling path

| Path | Verdict |
| --- | --- |
| `POST /api/orders` (pay endpoint) | Initiate only; returns `paymentRedirectUrl`. Never verifies. OK. |
| `GET /api/orders/[reference]` (student poll) | **Fixed** (`e35496b`): previously verified on every poll, including pre-payment direct opens. Now gated by `syncPaymentForOrderPoll`, verify only after redirect return, a received successful webhook, or once payment left `INITIATED`. Tests prove zero Verify calls pre-payment. |
| `/api/payments/[reference]` | **Does not exist** in this app (searched all routes and client fetches). The student payment poll is the route above. No code path calls Verify from a payments endpoint. |
| `app/o/[reference]/page.tsx` (order page) | Verifies only on checkout redirect return. **Detection fixed** (`930e697`): Novac appends `?reference=…&status=…` to the redirectUrl, which mangled our `?source=redirect` into `?source=redirect?reference=…` and broke the strict equality check. Redirect URL now carries no query; return is recognised via `isCheckoutRedirectReturn` in both forms. |
| `POST /api/webhooks/novac` | Stores the event, then verifies, i.e. only after a webhook arrives. OK. |
| `scripts/novac-smoke.ts` | **Fixed** (`e35496b`): previously verified immediately after initiate (the original poisoning path). Default is now initiate-only; Verify runs only via explicit `npm run smoke -- --verify <ref>` after payment. |
| Vendor/admin dashboards | No Verify calls (auto-reject/refund/payout flows only). OK. |

### Run 1, `NOSH-MAMAPUT-4E7D7067` (found the redirect bug)

- 23:08:55Z order created via UI → hosted checkout, no app Verify/poll before payment.
- Fee step HTTP 200 (`transactionFee` 35.25 on ₦2,350); `card-payment` HTTP 200
  `Proceed with user 3DS2 authentication` / `Transaction Completed` (23:09:17Z).
- Hosted page redirected back to `/o/…?source=redirect?reference=…`, the
  mangled double-`?` URL. The strict `source === "redirect"` check missed it
  and the gated poll (correctly, pre-signal) did not verify: order sat at
  `INITIATED`. A deliberate post-payment `GET ?source=redirect` then verified
  it to `SUCCESSFUL`/`PAID` (channel `card`), proving the payment itself was fine.
- Fix: commit `930e697`.

### Run 2, `NOSH-MAMAPUT-FC1E45D4` (clean pass)

- 23:11:41Z order `INITIATED` (payment event) via UI; browser straight to hosted checkout.
- 23:11:52Z fee step HTTP 200; 23:11:53Z `card-payment` HTTP 200
  (`Transaction Completed`); hosted page verified and redirected back to
  `/o/NOSH-MAMAPUT-FC1E45D4?reference=…&status=verification_pending`.
- App verified on redirect return (`REDIRECT` payment event 23:12:06Z):
  payment `SUCCESSFUL`, channel `card`, Novac fee ₦35.25; order `PAID` with
  pickup code released.
- Proof of no pre-payment Verify: `NovacLog` contains exactly one Verify row
  for this reference, timestamped 23:12:05Z, after the 23:11:53Z payment.
  Between initiation (23:11:41Z) and payment there is no Verify call at all.

### Conclusion on the fee step / fallback

The clean retest **passes the hosted fee step** (HTTP 200 on both runs). Every
fee-step HTTP 400 `Transaction record does not exist` observed on 2026-12-11
involved a transaction that had been Verified before payment. Hosted checkout
therefore stays the default and only flow; the conditional
`FEATURE_CUSTOM_CHECKOUT` fallback form was **not** added (decision 39).

### Verification status

| Claim | Evidence |
| --- | --- |
| Kobo/naira boundary and the 100× mistake are covered | `tests/novac-money.test.ts` |
| Verify gates reference/amount/currency and ignores `chargedAmount` | `tests/novac-money.test.ts`, `tests/order-flow.test.ts` |
| Test-mode `successful` with empty channel/card/transfer stays `PENDING`, never `PAID`; pays on later evidence or a successful webhook | `tests/novac-money.test.ts` (exact response mapping), `tests/order-flow.test.ts` |
| Payment/order state machines, late success after failure | `tests/status-machine.test.ts`, `tests/order-flow.test.ts` |
| Webhook idempotency and out-of-order processing | `tests/order-flow.test.ts` |
| Pickup code one-time use | `tests/order-flow.test.ts` |
| Refund, `SIMULATED` fallback, 10-minute auto-reject | `tests/refund-payout.test.ts` |
| Payout subtotal-only, idempotent, excludes split-settled | `tests/refund-payout.test.ts` |
| Real Novac initiate/verify response shape | **Verified 2026-12-11** in test mode, see "Live Novac test-mode responses" above |
| Hosted checkout end-to-end (initiate → hosted pay → redirect → app Verify → PAID), no pre-payment Verify | **Verified 2026-12-12** clean retest `NOSH-MAMAPUT-FC1E45D4`, see above; first app Verify logged after payment |
| No Verify before checkout redirect returns / webhook arrives (poll route, smoke script) | `tests/order-flow.test.ts` poll-gating tests; commits `e35496b`, `930e697` |
| Real Novac key policy | **Verified 2026-12-11**: initiate = public key (HTTP 200 first try), verify = secret key (HTTP 200), `card-payment` = public key |
| Real webhook source IP | **Verified live 2026-12-12**, `ipAllowed: true` on a real test webhook |
| Pending refund reconciliation (Novac settles async; status endpoint by payment reference) | `tests/refund-payout.test.ts` |
| Real virtual-account response fields | **Unverified**, undocumented; capability not exposed |

## Known gaps and risks

1. **Live mode is still unproven.** Initiate, Verify, direct `card-payment`,
   and the full hosted checkout (fee step included) are verified live in test
   mode on transactions never verified before payment (see above). Remaining
   live risks: whether the fee-step 400 / pre-payment-Verify poisoning quirks
   exist in live mode at all (and whether any other caller could trigger a
   pre-payment Verify, now gated); and no real webhook has been received
   yet, so the webhook payload shape and source IP are still
   documentation-based.
2. **No production database in this workspace.** `DATABASE_URL` is still the
   placeholder. `prisma db push`, `seed`, the build and the live flow need a real
   Postgres URL.
3. **Webhook IP enforcement still has no signature backup.** The documented
   IP is now observed live (`ipAllowed: true`, 2026-12-12), but Novac sends
   no signature header. Verify still protects money state; enabling
   `ENFORCE_WEBHOOK_IP=true` in live mode remains a policy decision.
4. **In-memory rate limits** reset on deploy and are per instance.
5. **Lazy auto-reject** depends on someone opening a page or the cron being
   configured. An order can sit `PAID` longer than ten minutes if nobody looks;
   it is still refunded on the next dashboard/admin/order load.
6. **Pending refunds reconcile lazily** on admin overview, order poll, and
   refund retries (no background worker). A refund Novac accepted as
   `PENDING` at submission settles to `REFUNDED` on the next such load once
   Novac’s status endpoint reports `successful`, observed live 2026-12-12
   on `NOSH-MAMAPUT-CF3361A4` (auto-reject refund ₦2,350, Novac
   `successful`, Nosh initially stuck `PENDING` until this reconciliation
   shipped in `e40765c`).
7. **Migrations are adopted incrementally.** Recent schema changes ship as
   Prisma migrations and the production build runs `prisma migrate deploy`;
   older local databases may still have been created with `db push`.

| 58 | Vendor access is a `VendorStaff` account (name, phone, scrypt PIN, OWNER or STAFF) linked to one or more kitchens. `/vendor/login` takes phone and PIN and creates a server-side `VendorSession` row behind an opaque httpOnly cookie; sign out deletes the row. Five failed PINs for a phone block further tries for 15 minutes. | The old slug plus PIN cookie stuck to the browser, so testing a second kitchen on one phone required clearing cache. Server sessions make Sign out real, let an owner switch kitchens in place, and end a person's sessions immediately when an admin resets their PIN. |
| 59 | Admin manages staff accounts from the overview: create, reset PIN, and end one or all sessions per person. Reset and delete end sessions in the same transaction. Reject actions verify the order belongs to the active kitchen. | A PIN reset that leaves old sessions alive is not a reset. The ownership check closes the gap where a staff cookie for one kitchen could act on another kitchen's order id. |
| 60 | Seeded demo staff use phones `08000000001` to `08000000003`, plus `08000000009` as a multi-kitchen owner, all PIN `123456`. They are listed only in the README demo section and provisioned lazily in Novac test mode, so a database seeded before staff existed still gets them. The seed script creates them for local demos. | Judges need accounts; live mode must never ship a known PIN. Lazy test-mode provisioning covers the production database without re-seeding it. |

| 61 | Student accounts are optional and self-serve: a name, phone, 6-digit PIN and optional email. `/me/login` handles both sign in and account creation. The session is a `StudentSession` row behind its own httpOnly cookie, lasting 30 days, and Sign out is always visible on `/me`. Guest checkout, guest tracking and the browser-local order list are unchanged. | An account must never be a condition for ordering. A campus student should not pay SMS costs or wait for a code, and 30 days keeps history and reorder useful between visits while still allowing immediate revocation. |
| 62 | Guest orders attach on sign-in only when the order reference is in that browser's local order list **and** the order phone matches the account phone. An order already attached to another student is never moved. Orders created while signed in attach immediately. | A reference alone is not proof of ownership, and order pages are shareable. Requiring the local reference plus the phone keeps a guessed link from claiming someone else's history, while matching the "orders this device knows" rule. |
| 63 | Reorder rebuilds the cart from today's menu, never the stored snapshot: current prices, current availability. Unavailable dishes are dropped with a visible note, unavailable modifiers are removed with a note, and the student lands on the kitchen checkout with the cart ready to pay. Saved details prefill name, phone and email; up to three saved delivery spots (hall plus landmark) are stored and now prefill the delivery form. | Reusing an old price would either undercharge the kitchen or surprise the student at checkout. Current prices plus an explicit note is the only honest rebuild. |

## Delivery and riders (Phase 3)

| # | Decision | Why |
| --- | --- | --- |
| 64 | Delivery is a second fulfilment path behind `FEATURE_DELIVERY`, default **true** now that the delivery tests pass. Pickup stays the checkout default and its code, expiry and payout rules are unchanged. A kitchen sees delivery only when at least one active zone resolves for it. | The product still has to work as a pickup service if delivery is switched off. A flag lets the owner turn delivery off without a deploy, and the zones are the real readiness gate: no zones means no delivery option at checkout. |
| 65 | Zones are campus defaults (`vendorId` null) plus optional per-kitchen overrides. A kitchen's own zones replace the default list for that kitchen. Fees are flat integer kobo per zone, admin-managed, with an active switch and sort order. Zone name, fee and a required landmark are snapshotted on the order. | Campus delivery is priced by hall/area, not distance. Flat kobo fees keep the money boundary simple, and a snapshot keeps an old order readable after an admin changes the zone. |
| 66 | Riders are separate `Rider` accounts with name, phone, scrypt PIN, admin approval and bank details. `/rider/login` creates a 12-hour server-side `RiderSession`; five failed PINs for a phone block tries for 15 minutes. An unapproved rider can sign in but sees no jobs. The demo rider `08000000011` / PIN `123456` is seeded only in Novac test mode and listed only in the README. | Riders are not kitchen staff and must not share a kitchen session. Approval prevents a self-created account from taking food, the block mirrors vendor/student login, and test-only seeding avoids shipping a known PIN in live mode. |
| 67 | A delivery becomes takeable only when the kitchen marks it `READY`. The take action runs in a transaction with a conditional `updateMany` (`status=READY AND riderId IS NULL`), so two riders racing produce exactly one `ASSIGNED` order and the loser gets `JOB_TAKEN`. | Riders should not hold food that is not cooked. The conditional update is the race boundary; a read-then-write check alone is not enough on serverless Postgres. Covered by `tests/delivery.test.ts`. |
| 68 | The kitchen's six-character pickup code confirms rider pickup (`PICKED_UP`). A separate four-digit delivery code confirms handoff (`DELIVERED`) and is returned only to the student order page and email, never to rider APIs. Riders see the student's first name, zone, landmark, items and a call link; the phone is withheld after delivery. | The pickup code proves the rider collected from the kitchen, and the delivery code proves the student received the food. Reusing one code for both would let a rider close an order without the student. |
| 69 | If a delivery sits `READY` with no rider for 15 minutes, the student can switch to pickup and get **only the delivery fee** refunded, or keep waiting for another 15 minutes. The switch records `Refund.kind=PARTIAL`, updates the order to pickup, and reconciles the partial refund lazily. A delivery can be failed for a full refund only before pickup. After pickup there is no automatic refund. | The food was cooked and the student still wants it; refunding the whole order would punish the kitchen for a logistics failure. Once the rider has the food, an automatic refund would pay the student and the kitchen for food that left the kitchen, so that case goes to support. Partial rows keep full-refund reconciliation from hiding the order. |
| 70 | Rider earnings are the delivery fee of each `DELIVERED` order, paid in a separate `RiderPayout` batch (`RIDERPAYOUT-...`) with the same Novac bank name check as vendors. Vendor batches now include `DELIVERED` orders at the food subtotal; the delivery fee never enters the vendor batch. Test-mode refusals are `SIMULATED`; a live failure releases the orders for the next batch. | The rider did the delivery work, so the delivery fee is the rider's, not the kitchen's. Separate batches keep a rider's name check or bank failure from blocking kitchen settlements. |
| 71 | The delivery order machine is `READY → ASSIGNED → PICKED_UP → DELIVERED`; `COLLECTED` remains pickup-only. Pickup expiry skips delivery orders, and the pickup uncollected rule never closes a delivery. Admin has a live delivery board with waiting, assigned and picked-up orders, a fail-before-pickup action, zone/rider management and rider stats. | A delivery is not "collected" at the counter; mixing the two would break the pickup code proof. The board is the operations surface when no background worker exists. |
| 72 | Delivery copy, emails and status labels use delivery wording ("Rider assigned", "Rider on the way", "Delivered", "Deliver to"), the kitchen collect box is labelled pickup-only, and delivery orders show the zone/landmark instead of a pickup slot or warm-window countdown. | A student, kitchen or rider should never see a pickup instruction on a delivery order. The wrong label at the counter is an operational error, not cosmetic. |
| 73 | Shuttle tickets reuse the order rails. `Vendor.kind` is `KITCHEN` (default, every existing vendor) or `TRANSPORT`, and `FEATURE_TICKETS` defaults to false. Routes are fixed-price menu items; a TRANSPORT order jumps from PAID to ACCEPTED inside the same payment transaction, so there is no kitchen accept step and no 10 minute auto-refund. The pickup code is shown as "Ticket code" and the vendor "Scan or enter ticket" box marks it COLLECTED (boarded). | One payment, refund and notification path means no second set of money code to get wrong. The auto-accept sits in `syncOrderFromPaymentInTx`, after Verify gating, so Verify rules and webhook semantics are untouched. |
| 74 | An unused ticket is valid until 11:58 PM Lagos on the day it was paid. `expireUnusedTickets` stamps `expiredAt` (once, race-safe) and sends the order through `refundOrder` with source AUTO, so it ends REFUNDED like a rejected order. It runs lazily from the order poll, vendor dashboard, admin overview and cron. Boarded tickets are never touched, and kitchens are never ticket-expired. | A ticket has no value after its day, and the student paid for a seat, not a meal that was cooked, so unlike uncollected food it is refunded. Reusing the refund path keeps the pending-refund reconciliation. |
| 75 | With the flag off, transport vendors are hidden from the home page, their pages return 404 and checkout refuses a ticket ("Ticket sales are paused"). Tickets cannot be delivered. | Provisioning can be deployed and tested in production without anyone seeing it. |
| 76 | The email sender comes from `EMAIL_FROM` (the old `NOTIFICATION_FROM_EMAIL` is a fallback so the live deployment keeps sending). The repo does not buy or verify a domain. README lists the exact Resend steps: add domain, add SPF/DKIM/MX records, verify, set `EMAIL_FROM`, redeploy, test with a non-owner address. Meanwhile every code (pickup, delivery, ticket) is already shown on the order page, and the admin overview returns an `emailHealth` block that renders a banner with the failure count, last Resend error and a warning when the sender is `resend.dev`. | Resend's test sender reaches only the account owner, so email cannot be the only way a student gets a code. Surfacing failures in the admin console, not only the server log, is how the owner finds out before students do. |

| 77 | Vendor staff sign-in stays phone plus six-digit PIN, and numbers outside the seeded staff list are refused (401 "Wrong phone or PIN."). Discoverability is the fix, not a looser login: `lib/demo-accounts.ts` is the single source for the demo numbers, the login page shows every kitchen with a tap-to-fill Use button in test mode, `/vendor/login?phone=...` prefills from the `/demo` kitchen cards, and the copy says plainly this PIN is not the admin password. | A random number failing is the auth working. The failure users hit was not knowing each kitchen has its own designated number, so the numbers moved onto the screens where sign-in happens. |
| 78 | Delivery has two codes by design and the UI now says so at each box. The six-character pickup code is the kitchen-to-rider proof: shown to the kitchen as "Rider pickup code" while READY or ASSIGNED, entered by the rider at pickup, never shown to the student. The four-digit delivery code is the student-to-rider proof: shown only on the student order page, entered by the rider at the door. | The student seeing only a delivery code while the rider asked for a "kitchen code" read as a bug. It is two handoffs needing two proofs, so each screen now names who holds its code. Live check on `NOSH-MAMAPUT-09DB9A81`: delivery code refused at pickup, kitchen code refused at delivery, student code completed the order. |
| 79 | Checkout latency is Novac's hosted page, not Nosh. Measured live: page load 2.54s, Add item 0.79s, `POST /api/orders` about 0.7s server time (1.66s from tap), Novac checkout URL 4 to 12s, checkout ready about 2s after that, card pay to return about 12s. Nosh cannot speed Novac's page, so it preconnects to `checkout.novacpayment.com` from the layout head and shows a full-screen handoff naming kitchen, total and reference while waiting. Payment and Verify semantics are unchanged. | The wait is real but external. Explaining it on screen and warming the connection is honest; pretending a spinner on the Pay button is enough is what made it feel broken. |
| 80 | Production `EMAIL_FROM` is set to `Nosh <onboarding@resend.dev>` and the legacy `NOTIFICATION_FROM_EMAIL` is removed. Without a verified domain Resend only delivers to the account owner, so this changes the variable name, not who receives mail. A custom sender still needs a domain the owner controls DNS for (README steps). | One documented name, no fallback ambiguity. The no-domain limit is a Resend account limit, not a Nosh setting that can be configured away. |


| 81 | The demo film is hosted at `/demo-film.mp4` on the Vercel deployment (HyperFrames render from live captures, 98.7 s, voiceover plus burned-in captions, -16.2 LUFS). No YouTube account was used. The shuttle scene is drawn and labelled "PREVIEW · FEATURE_TICKETS=true" because production runs with the flag off. | A self-hosted file needs no account and cannot be lost to a processing queue. Labelling the one drawn frame keeps the honesty rule that every other screen is captured. |

| 82 | Email now sends through Brevo when `BREVO_API_KEY` is set, and Resend stays as the fallback when only `RESEND_API_KEY` is set. Brevo is preferred because it verifies a single sender address on the free tier, so students receive mail without a domain. `EMAIL_FROM` must match that verified sender exactly, and `/api/health` reports `features.notifications.provider`. | Resend's shared test sender only reaches the account owner and no Nosh setting can widen it. Brevo closes the no-domain gap with the same outbox, retries and audit rows, and the provider switch is two environment variables. Verified live on 2026-12-15: the first send failed on Brevo's authorised-IP allowlist (Vercel egress is not a fixed IP), the restriction was removed, and the retry was `SENT` through Brevo and arrived in an outside inbox. Brevo rewrites a free-mailbox sender domain to `<account-id>.brevosend.com` while keeping the display name, so a verified domain remains the permanent sender. |

## Phase 3 live verification (2026-12-14)

Delivery, riders and the switch path were exercised against production at
`https://nosh-oxunify.vercel.app` in Novac test mode, on commit `8948fe2`
(deployment `nosh-dj4ffcwl2-oxunify.vercel.app`, Ready). `/api/health` returned
`ok:true`, `db:ok` and `FEATURE_DELIVERY:true`.

| Check | Order | Result |
| --- | --- | --- |
| Guest delivery, rider take, pickup and delivery codes | `NOSH-MAMAPUT-D9CAA1D9` | Paid ₦2,650.00, including the ₦300.00 delivery fee. Kitchen accepted and marked ready. Demo rider took the job, pickup code `N2MLPV` moved it to `PICKED_UP`, wrong delivery code `0000` returned `400 BAD_CODE`, correct code `5857` moved it to `DELIVERED`. Student page showed the rider, call link and delivery code. |
| Signed-in delivery and kitchen visibility | `NOSH-MAMAPUT-6299C5D2` | Demo student prefill worked, paid ₦2,650.00. Student page showed `RIDER ON THE WAY` with delivery code `5079`. Kitchen console showed "Picked up by Nosh Demo Rider" and did not contain `5079`; the rider API does not return the delivery code. |
| Guest pickup unchanged | `NOSH-MAMAPUT-23522928` | Paid ₦2,350.00, accepted and marked ready, six-character code `ACVVKG` collected once, status `COLLECTED`. |
| Kitchen reject full refund | `NOSH-MAMAPUT-77A1C3A2` | Kitchen reject moved the order to `REJECTED`; the next order poll settled the refund as `SUCCESSFUL` for the full ₦2,350.00 and the order became `REFUNDED`. |
| Delivery fail before pickup full refund | `NOSH-MAMAPUT-AD0B86A9` | Accepted and marked ready, then admin fail-delivery. Refund settled `SUCCESSFUL` for the full ₦2,650.00 and the order became `REFUNDED`, with `deliveryFailedAt` recorded. |
| No-rider switch to pickup partial refund | `NOSH-MAMAPUT-5E9C6198` | After 15 minutes waiting, `/api/orders/NOSH-MAMAPUT-5E9C6198/delivery-choice` with `PICKUP` changed `fulfilment` to `PICKUP`, kept the ₦2,650.00 charge and created a `PARTIAL` refund for the ₦300.00 delivery fee only. The order stayed `READY` with pickup code `2VDLN9`; the partial refund was `PENDING` at Novac when checked and reconciles lazily. |
| Rider payout | `RIDERPAYOUT-NOSHDEMORIDER-D579A3E8` | One delivered order, ₦300.00, status `SIMULATED` because the demo account name check fails in test mode. The rider's unpaid balance moved to 0. |

Admin created the five campus zones and the demo rider through the deployed
admin APIs. The delivery code was found exposed in the kitchen dashboard during
the live run and removed in `8948fe2`; live vendor dashboard, vendor action and
admin overview responses then returned `deliveryCode: null`.

Verification at this checkpoint: `npm test` 112 passing across 13 files,
`tsc --noEmit` clean, `npm run build` clean, and a fresh `prisma migrate deploy`
against an empty database applied all migrations.

## Phase 4 to 6 live verification (2026-12-14)

Production `https://nosh-oxunify.vercel.app`, Novac test mode. Phase 4 shipped
as `366540f`, Phase 5 as `8077932`. `/api/health` returned `ok:true`, `db:ok`
and `features.tickets:false` after each deploy. The first Phase 4 build failed
with Prisma `P1001` (Neon unreachable from the build container) before any
code ran; redeploying the same commit succeeded and applied the migration.

| Check | Result |
| --- | --- |
| Guest pickup, signed-in delivery with rider, kitchen reject auto refund | Verified in the Phase 3 section above. |
| Documented failure test card `1234567898765432` | Novac hosted checkout in test mode returned "Payment Completed" and a successful webhook, so the order `NOSH-MAMAPUT-398F0249` was genuinely PAID. This is the gateway's test behaviour, not a Nosh defect, and it means the PAYMENT_FAILED path was **not** exercised live; it is covered by unit tests only. The test order was refunded in full through the admin API (`SUCCESSFUL`, ₦2,350.00). |
| Payout run | Admin run paid two kitchens ₦10,000.00 in total (Green Bowl 1 order, Mama Put 3 orders), status `SIMULATED` because demo bank name checks fail in test mode. |
| Vendor sign-out then second kitchen, same cookie jar | Mama Put login, dashboard OK, sign out returned 401 on the next dashboard call, Suya Spot login in the same jar showed Suya Spot. |
| Shuttle ticket, flag on in preview only | A preview deployment with `FEATURE_TICKETS=true` showed the "Shuttle tickets" card and `/v/oau-shuttle` (200, no delivery control). Production with the flag off returned 404 for the page and no card. Ticket `NOSH-OAUSHUTTLE-66F6930C` paid ₦250.00 (₦200 route plus ₦50 fee), became `ACCEPTED` with no kitchen step, the shuttle desk boarded it with the code (`COLLECTED`) and a second scan returned 404. |

Not verified live: end-of-day ticket expiry and refund (it needs 11:58 PM
Lagos to pass; covered by `tests/tickets.test.ts`), and the Phase 3 partial
delivery-fee refund `NOSH-MAMAPUT-5E9C6198`, which Novac still reported
`PENDING` an hour after submission.

The shuttle operator and its staff login (`08000000004`) were created in the
production database through the admin API. They are invisible while
`FEATURE_TICKETS` is off.

## Git checkpoints

The two requested checkpoint messages are used in order:

1. `fix: naira/kobo conversion and Novac smoke check`
2. `feat: pivot to Nosh campus food pre-order`

Phase 1 to 3 checkpoints:

3. `feat: add delivery zones, riders and delivery settlement` (`9dda4af`)
4. `fix: keep the delivery code out of kitchen and admin views` (`8948fe2`)
