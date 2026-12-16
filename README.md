<div align="center">

<img src="docs/brand/nosh-overview.png" alt="Nosh's live Mama Put menu beside a delivered OAU order with its four-digit delivery code and final state" width="880" />

# Nosh

[![live](https://img.shields.io/badge/live-nosh--oxunify.vercel.app-1f4d3a)](https://nosh-oxunify.vercel.app)
![tests](https://img.shields.io/badge/tests-124%20passing-2f6b4f)
![Novac](https://img.shields.io/badge/Novac-test%20mode-b45309)
![tickets](https://img.shields.io/badge/tickets-off-6b7280)

### Order ahead. **Pay before the kitchen cooks.**

Nosh is campus food pre-order for OAU. Students order from the kitchens they
already know, pay on Novac checkout, then collect with a six-character code or
have a Nosh rider bring it to their zone. A kitchen ticket is created only
after **Novac Verify** matches the payment's reference, amount and currency.

**[ Demo video ↗ ](https://youtu.be/QHIe1OtGxeQ)** ·
**[ Live app ↗ ](https://nosh-oxunify.vercel.app)** ·
**[ Judge path ↓ ](#judge-path)** ·
**[ How Nosh uses Novac ↓ ](#how-nosh-uses-novac)**

Built for **GDG OAU × Novac Builders Jam 2026**.

</div>

---

- [What Nosh is](#what-nosh-is)
- [Demo video](#demo-video)
- [Judge path](#judge-path)
- [How Nosh uses Novac](#how-nosh-uses-novac)
- [What Nosh enforces](#what-nosh-enforces)
- [What is real vs simplified](#what-is-real-vs-simplified)
- [Verify it yourself](#verify-it-yourself)
- [Repository layout](#repository-layout)
- [Run it locally](#run-it-locally)
- [Docs and team](#docs-and-team)

## What Nosh is

The lunch queue at an OAU kitchen is a WhatsApp thread, a cash box and a crowd
at the counter. Nosh moves the order into the kitchen's day before the student
gets there, and makes the payment the thing that creates the ticket.

- **Students** browse a kitchen's live menu, customise a dish, choose pickup or
  delivery, and pay once on Novac hosted checkout. No account is required.
- **Kitchens** work one screen: accept within 10 minutes, mark ready, and hand
  over against a six-character pickup code that works once.
- **Riders** see delivery jobs only after the kitchen marks them ready. One
  rider can take a job, and the student's four-digit code closes it at the door.
- **Admin** manages menus, delivery zones, riders, refunds, payout details, the
  platform fee and settlement batches.

| | |
| --- | --- |
| Live app | <https://nosh-oxunify.vercel.app> |
| Demo video | <https://youtu.be/QHIe1OtGxeQ> |
| Launch post on X | <https://x.com/oxunify/status/2133017694861414543> |
| Repository | <https://github.com/unifyWeb3/nosh> |
| Health | <https://nosh-oxunify.vercel.app/api/health> |
| Verified order | [`NOSH-MAMAPUT-09DB9A81`](https://nosh-oxunify.vercel.app/o/NOSH-MAMAPUT-09DB9A81) |
| Mode | Novac test mode; shuttle tickets off |

## Demo video

Ninety-nine seconds, narrated, built from the live deployment. It follows the
lunch rush from the student menu through Novac checkout, the ten-minute accept
rule, the kitchen console and a rider delivery, then the admin board that
settles the money.

**[ Watch on YouTube ↗ ](https://youtu.be/QHIe1OtGxeQ)** ·
**[ Launch post on X ↗ ](https://x.com/oxunify/status/2133017694861414543)**

## Judge path

Five minutes, no setup. The seed is idempotent and the app wears **TEST MODE**
in the header so nobody mistakes this for live money.

1. **Order.** Open the [Mama Put menu](https://nosh-oxunify.vercel.app/v/mama-put),
   add Jollof rice & chicken, customise it, choose pickup and submit. The order
   starts `AWAITING_PAYMENT` and the kitchen cannot see it.
2. **Pay.** Novac hosted checkout opens. Use the test card below. When you
   return, the order page runs Verify and turns `PAID` only when the reference,
   amount and currency match. The kitchen ticket appears at that moment.
3. **Accept.** Sign in to the vendor console as Mama Put. The ticket carries the
   modifiers, the student's note and a 10:00 countdown. Accept, then mark ready.
4. **Collect.** The student page shows the six-character pickup code. Enter it
   in the console to close the order.
5. **Deliver (optional).** Place a delivery order, mark it ready, then sign in
   as the rider. Take the job, confirm pickup with the kitchen's six-character
   code, and finish with the student's four-digit code. The two codes are
   different on purpose.
6. **Settle (optional).** The admin console batches vendor payouts for collected
   orders and rider payouts for delivered ones. Test-mode transfers are marked
   `SIMULATED`.

Demo accounts, test mode only. Every PIN is `123456`:

| Surface | URL | Login |
| --- | --- | --- |
| Student | `/v/mama-put` | guest, no account |
| Student account | `/me/login` | `08000000010` |
| Vendor, Mama Put | `/vendor/login` | `08000000001` |
| Vendor, Suya Spot | `/vendor/login` | `08000000002` |
| Vendor, Green Bowl | `/vendor/login` | `08000000003` |
| All three kitchens | `/vendor/login` | `08000000009` |
| Rider | `/rider/login` | `08000000011` |
| Admin | `/admin` | password held by the operator |
| Full guide | `/demo` | none |

Novac test card: `5555 5555 5555 4444`, expiry `12/34`, CVV `123`. A guest
order placed with `08000000010` joins the demo student account on first sign-in.

## How Nosh uses Novac

Novac is the payment rail, not a redirect Nosh trusts. The integration covers
the full money path:

- **Checkout.** `POST /api/v1/initiate` with the total in naira. The public key
  is tried first and the secret key is the fallback on `401`/`403`.
- **Verification.** `GET /api/v1/checkout/{reference}/verify`, with
  `GET /api/v1/transaction/{reference}/verify` as the fallback. The secret key
  is used. A webhook, the return redirect and the page poll are only triggers;
  the Verify response is the proof.
- **Refunds.** Full refunds for rejected or failed orders, partial refunds for
  the delivery-fee switch, and refund status polling.
- **Payouts.** Bank list, account name check, transfer, transfer status and
  balance. Vendors and riders settle in separate batches.
- **Split.** An optional Novac split at checkout, off by default. If Novac
  refuses it, checkout retries without it and the order settles through normal
  payouts.

| Capability | Endpoint | Key |
| --- | --- | --- |
| Initiate checkout | `POST /api/v1/initiate` | public, secret on 401/403 |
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
| Virtual account | `POST /api/v1/virtual-account` | secret |

One policy in [`lib/novac.ts`](lib/novac.ts) chooses the key per endpoint,
retries once with the other key on `401`/`403`, and records which key worked in
`NovacLog` with the request and response redacted.

## What Nosh enforces

- **Verify first.** The webhook, return redirect and page poll cannot move an
  order to `PAID`. Only the Verify gate can.
- **The payment must match.** Reference, amount in kobo and currency `NGN` must
  equal the payment record, and Verify must carry payment evidence (a channel,
  card last4 or transfer account number) or a successful webhook must exist.
  Novac test mode reports `successful` for initiated-but-unpaid checkouts; those
  stay pending.
- **Unpaid orders are invisible.** A kitchen ticket exists only after a verified
  payment.
- **Ten minutes to accept.** A paid order the kitchen ignores is rejected and
  refunded in full automatically.
- **One code, one use.** The pickup code is unique per kitchen and consumed
  exactly once.
- **Two codes for delivery.** The kitchen's six-character code confirms pickup;
  the student's four-digit code confirms delivery. Five wrong delivery codes
  lock the job for 15 minutes, and two riders cannot take the same job.
- **No rider in 15 minutes.** The student can switch to pickup and get the
  delivery fee back, or wait another 15 minutes.
- **Settlements follow fulfilment.** Vendors are paid the food subtotal of
  collected, delivered or expired orders; riders are paid the delivery fees of
  delivered orders; the platform fee stays with Nosh.

## What is real vs simplified

| Part | Real | Simplified, and why |
| --- | --- | --- |
| Novac payments | Hosted checkout, webhooks, Verify, refunds and transfers are live test-mode API calls, each logged | Test money only; no live keys and no real settlement |
| Order and money rules | Enforced in the database and code; 124 tests cover the status machines, Verify gate, refunds, rider codes and payouts | A single app instance; timers are lazy plus an optional cron |
| Email | Order mail is sent through Brevo with retries and `SENT` / `FAILED` audit rows; delivery to an outside inbox was verified | Free tier is 300 a day; a free-mailbox sender is rewritten to `<account-id>.brevosend.com` and can still land in spam |
| SMS and WhatsApp | The order timeline shows exactly what would be sent | No gateway is connected, so they are marked simulated |
| Riders | Real job locking, two codes, earnings and payout batches | One seeded demo rider; no GPS, routing or proof-of-delivery photos |
| Shuttle | A separate fixed-price ticket flow on the same order rail | Off in production (`FEATURE_TICKETS=false`) |
| Split payments | Optional Novac split with an automatic fallback | Off by default |
| Admin | Menus, zones, riders, refunds, payout details, fee and settlements | One password, no role model |
| Hosting | Vercel and Neon, deployed from `master` | Free tier; a cold start can add a few seconds to the first request |

## Verify it yourself

No login needed.

```bash
curl -s https://nosh-oxunify.vercel.app/api/health \
  | jq '{ok, mode, tickets: .features.tickets, email: .features.notifications.provider}'
# {"ok":true,"mode":"test","tickets":false,"email":"brevo"}
```

```bash
curl -s https://nosh-oxunify.vercel.app/api/orders/NOSH-MAMAPUT-09DB9A81 \
  | jq '{status: .order.status, totalKobo: .order.totalKobo, payment: .order.payment.status, channel: .order.payment.channel, verifiedAt: .order.payment.verifiedAt}'
# {"status":"DELIVERED","totalKobo":265000,"payment":"SUCCESSFUL","channel":"card","verifiedAt":"2026-12-15T10:36:10.228Z"}
```

The same order is linked at the top. Its page shows the full timeline, the
Novac reference and the payment record.

| Evidence | Value |
| --- | --- |
| Order | `NOSH-MAMAPUT-09DB9A81`, Mama Put Kitchen |
| Total | ₦2,650: food ₦2,300, platform fee ₦50, delivery ₦300 |
| Payment | `SUCCESSFUL` on card, verified 15 Dec 2026 at 11:36 |
| Kitchen pickup code | `A5HB3S` |
| Student delivery code | `3877` |
| Delivered | 15 Dec 2026 at 11:36, after the rider passed both code checks |

## Repository layout

| Path | What is in it |
| --- | --- |
| `app/` | Student menu and ticket, vendor, rider, student account, admin and API routes |
| `components/` | Order builder, live ticket, vendor console, rider console, admin console |
| `lib/novac.ts` | Client, key policy, field mapping and redacted logs |
| `lib/payments.ts` | The Verify-first state transitions |
| `lib/refunds.ts`, `lib/payouts.ts` | Full and partial refunds, vendor and rider batches |
| `lib/delivery.ts` | Zones, rider jobs, delivery codes and the delivery-fee refund |
| `lib/notifications.ts` | Outbox, retries, Brevo with Resend fallback |
| `prisma/schema.prisma` | The data model; `prisma/seed.ts` is the demo seed |
| `tests/` | 124 tests against an embedded Postgres and a fake Novac gateway |
| `scripts/novac-smoke.ts` | Real test-mode initiate and Verify check |
| `docs/ARCHITECTURE.md` | Payment path, money rules, status machines, webhooks, payouts |
| `docs/OPERATIONS.md` | Setup, environment, deploy, email and the security model |

## Run it locally

Requirements: Node 20 or newer and a Postgres database.

```bash
git clone https://github.com/unifyWeb3/nosh.git && cd nosh
npm install
cp .env.example .env.local     # fill DATABASE_URL, ADMIN_PASSWORD, ADMIN_SESSION_SECRET and the Novac keys
npm run db:push
npm run seed
npm run dev
```

```bash
npm test        # 124 tests; embedded Postgres and a fake Novac gateway
npm run build
```

The app boots without Novac keys, but checkout and verification need them. Full
environment, deploy, email and smoke-check notes are in
[`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## Docs and team

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): how the payment path, refunds
  and payouts work.
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md): running, deploying and operating
  Nosh.
- [`DECISIONS.md`](DECISIONS.md): the decision log, including the Novac
  test-mode quirks and the Brevo delivery check.

Built at GDG OAU × Novac Builders Jam 2026.

- Product and engineering: Nosh
- Landing page motion and the "Good to know" FAQ: vincentDev ([vincentofweb3](https://github.com/vincentofweb3))
- Payments: [Novac](https://novacpayment.com)
