# Nosh operations

Everything an operator needs that a judge does not: running it locally, the
environment, deployment, email delivery, the Novac smoke check and the security
model. The README is the judge-facing tour.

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
