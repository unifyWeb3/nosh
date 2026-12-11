# Nosh — decisions and open questions

This is the working log of defaults, guesses and verification gaps. It is not
marketing copy. Items marked **verified** were checked against the Novac OpenAPI
document or exercised in the test suite; everything else is a stated assumption.

## Product

| # | Decision | Why |
| --- | --- | --- |
| 1 | Product is **Nosh**, order references start `NOSH-`. | Product rename request. Package name, UI, seed data, docs and titles all use Nosh. |
| 2 | Pickup-only campus food. No delivery, no student accounts. | The order-ahead-and-collect loop is the whole product; every extra surface weakens it. |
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
| 17 | Webhook IP `18.233.137.110` is the documented/default source. Test mode logs mismatches but accepts; live rejects only with `ENFORCE_WEBHOOK_IP=true`. | Avoids locking a demo out while keeping a production switch. **Unverified**: the IP was taken from Novac documentation and not observed live. |
| 18 | A later `SUCCESSFUL` may override `FAILED`/`ABANDONED`; success is never downgraded. | Novac retries and events arrive out of order. Tested. |
| 19 | Page polling throttles Verify to once per 10 seconds; redirects and webhooks force a fresh check. | Prevents hammering Novac while keeping the return-from-checkout path instant. |
| 20 | Split payment is behind `FEATURE_SPLIT`, **off by default**, flat split of the subtotal in naira, vendor `splitReferenceCode`. | Optional jam feature; fails back to normal checkout on refusal, then settles by payout. |
| 21 | Virtual-account response mapping is defensive (multiple field spellings). | The OpenAPI response shape is undocumented; the capability is not exposed in the UI. |
| 22 | Refund calls are full-amount only from the product. Partial-refund client exists but is unused. | The rules require reject = full refund. A partial refund has no product surface yet. |
| 23 | Test-mode refund/payout refusals are recorded as `SIMULATED`, never as success. | Honesty rule for the demo; UI labels them. In live mode a refused refund leaves the order `REJECTED` with a `FAILED` refund. |
| 24 | Bank list falls back to a static Nigerian list only when Novac is unreachable. Admin shows the source. | The admin must be able to set up a vendor before keys exist, without pretending the list came from Novac. |

## Orders, time and operations

| # | Decision | Why |
| --- | --- | --- |
| 25 | Order statuses: `AWAITING_PAYMENT`, `PAID`, `ACCEPTED`, `READY`, `COLLECTED`, `REJECTED`, `REFUNDED`, `PAYMENT_FAILED`, `ABANDONED`. | Requested set. Payment success is the only path to `PAID`. |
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

## Live Novac test-mode responses (2026-12-11)

Real test-mode run with the workspace test keys. `npm run smoke` initiated a
₦100 checkout with the public key (HTTP 200, `data.paymentRedirectUrl`) and
verified it with the secret key. Completing payment used Novac's own
`POST /api/v1/card-payment` endpoint (the endpoint the hosted checkout page
calls) with a documented test card (`5555555555554444`, any future expiry,
CVV `123`, empty `cardHolderName` as the hosted form sends).

Two quirks matter:

1. **The hosted checkout page cannot complete a payment right now.** Its
   `POST /api/v1/transaction-fee` step returns HTTP 400
   `{"status":false,"message":"Transaction record does not exist"}` for a
   valid initiated transaction, and the page then shows "Payment Failed"
   even though its `card-payment` call answers `Transaction successful`.
   Direct `card-payment` calls (same payload the page sends) succeed and
   populate Verify evidence.
2. **Calling Verify before paying appears to poison a test-mode
   transaction.** Pay-first-then-verify (`NOSH-ABTEST-…-A`): `card-payment`
   HTTP 200, Verify afterwards shows `channel:"card"`. Verify-first-then-pay
   (`NOSH-ABTEST-…-B` and six retries): `card-payment` HTTP 400 and Verify
   stays empty forever. That is why the before/after pair below uses two
   references: the before-Verify transaction can no longer be paid in test
   mode. Nosh itself only verifies after the student returns from checkout,
   so this does not affect the normal flow; it only affects pre-payment
   probing (including `npm run smoke`).

### Before payment — Verify on an initiated-only checkout (evidence empty)

Reference `NOSH-SMOKE-MXJKQM6DGY9N`, from `npm run smoke`, re-verified later;
nothing was ever paid on it. Despite `status:"successful"` and
`gatewayResponseCode:"00"`, `channel`, `card.last4Digits` and
`transferDetail.accountNumber` are all empty — Nosh maps this to `PENDING`.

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

### After payment — Verify on a completed test checkout (evidence present)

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
| Real Novac initiate/verify response shape | **Verified 2026-12-11** in test mode — see "Live Novac test-mode responses" above |
| Real Novac key policy | **Verified 2026-12-11**: initiate = public key (HTTP 200 first try), verify = secret key (HTTP 200), `card-payment` = public key |
| Real webhook source IP | **Unverified** — documentation value only |
| Real virtual-account response fields | **Unverified** — undocumented; capability not exposed |

## Known gaps and risks

1. **Live mode is still unproven, and the hosted checkout page is broken in
   test mode.** Initiate, Verify and direct `card-payment` are verified live
   in test mode (see above), including the empty-evidence `successful`
   quirk. Remaining live risks: the hosted page's `transaction-fee` 400 would
   block real students if it also occurs in live mode; a pre-payment Verify
   appears to poison test-mode transactions; and no real webhook has been
   received yet, so the webhook payload shape and source IP are still
   documentation-based.
2. **No production database in this workspace.** `DATABASE_URL` is still the
   placeholder. `prisma db push`, `seed`, the build and the live flow need a real
   Postgres URL.
3. **Webhook IP enforcement is documentation-based.** If Novac adds a signature
   or changes the source IP, Verify still protects money state, but events may be
   rejected in live mode.
4. **In-memory rate limits** reset on deploy and are per instance.
5. **Lazy auto-reject** depends on someone opening a page or the cron being
   configured. An order can sit `PAID` longer than ten minutes if nobody looks;
   it is still refunded on the next dashboard/admin/order load.
6. **Refund pending state** is not polled in the background. If Novac returns
   `PENDING`, the refund stays pending until an operator checks or Novac retries.
7. **No migrations.** The project uses `prisma db push`; production should adopt
   migrations before schema changes matter.

## Git checkpoints

The two requested checkpoint messages are used in order:

1. `fix: naira/kobo conversion and Novac smoke check`
2. `feat: pivot to Nosh campus food pre-order`
