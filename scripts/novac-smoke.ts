/**
 * Real Novac smoke check.
 *
 *   npm run smoke            (or npx tsx scripts/novac-smoke.ts)
 *   npm run smoke -- --verify <reference>
 *
 * Default mode reads .env.local / .env and initiates a ₦100 checkout,
 * printing the HTTP status and full (redacted) JSON. It deliberately does
 * NOT verify the new reference: calling Verify before payment appears to
 * poison Novac test-mode transactions (the successful verdict comes back
 * with empty channel/card/transfer evidence and a later real payment never
 * records evidence). Complete the checkout at the printed
 * paymentRedirectUrl, then re-run with `--verify <reference>` to verify the
 * paid transaction. The client tries the documented public key first for
 * /initiate and retries with the secret key on 401/403; the printed
 * `keyKind` records which one worked.
 */
import fs from "node:fs";
import path from "node:path";

function loadEnvFile(file: string): void {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

async function main(): Promise<void> {
  const root = process.cwd();
  loadEnvFile(path.join(root, ".env.local"));
  loadEnvFile(path.join(root, ".env"));

  const {
    initiateCheckout,
    verifyTransaction,
    redactSensitive,
    novacConfigSummary,
  } = await import("../lib/novac");
  const { getAppUrl } = await import("../lib/env");

  const config = novacConfigSummary();
  console.log("Novac smoke check");
  console.log("-----------------");
  console.log("base URL:", config.baseUrl);
  console.log("public key present:", config.publicKeyPresent);
  console.log("secret key present:", config.secretKeyPresent);
  console.log("configured initiate key:", config.initiateKey);
  console.log("configured verify key:", config.verifyKey);
  console.log();

  if (!config.publicKeyPresent && !config.secretKeyPresent) {
    console.error(
      "No Novac keys found. Add NOVAC_PUBLIC_KEY and NOVAC_SECRET_KEY to .env.local."
    );
    process.exitCode = 1;
    return;
  }

  // Verify-only mode: run this only after the checkout redirect has returned
  // or the payment was completed, never against a freshly initiated checkout.
  const verifyFlagIndex = process.argv.indexOf("--verify");
  const verifyReference =
    verifyFlagIndex >= 0 ? process.argv[verifyFlagIndex + 1] : undefined;
  if (verifyFlagIndex >= 0 && !verifyReference) {
    console.error("Usage: npm run smoke -- --verify <transaction-reference>");
    process.exitCode = 1;
    return;
  }
  if (verifyReference) {
    console.log("GET /api/v1/checkout/" + verifyReference + "/verify");
    const verify = await verifyTransaction(verifyReference);
    console.log("HTTP status:", verify.httpStatus);
    console.log("key used:", verify.keyKind);
    console.log("mapped status:", verify.status, "raw:", verify.rawStatus);
    console.log("has payment evidence:", verify.hasPaymentEvidence, "successful webhook received:", verify.successfulWebhookReceived);
    console.log("reference:", verify.reference);
    console.log(
      "amount:",
      verify.amountKobo,
      "kobo =",
      verify.amountKobo === null ? null : verify.amountKobo / 100,
      "naira"
    );
    console.log("currency:", verify.currency);
    console.log("channel:", verify.channel, "card last4:", verify.cardLast4Digits, "transfer account:", verify.transferAccountNumber);
    console.log("full response:", JSON.stringify(redactSensitive(verify.raw), null, 2));
    console.log();
    if (!verify.ok) {
      console.error("SMOKE FAILED: verify.ok =", verify.ok);
      console.error("verify error:", verify.error);
      process.exitCode = 1;
      return;
    }
    console.log("SMOKE PASSED");
    return;
  }

  const reference = `NOSH-SMOKE-${Date.now().toString(36).toUpperCase()}${Math.random()
    .toString(36)
    .slice(2, 6)
    .toUpperCase()}`;
  const amountKobo = 10_000; // ₦100.00

  console.log("POST /api/v1/initiate", reference, "amount ₦100");
  const initiate = await initiateCheckout({
    reference,
    amountKobo,
    email: "smoke@nosh.ng",
    firstName: "Nosh",
    lastName: "Smoke",
    phoneNumber: "08000000000",
    redirectUrl: `${getAppUrl()}/o/${reference}`,
    description: "Nosh smoke check",
    checkoutTitle: "Nosh smoke check",
    metadata: { smoke: true },
  });

  console.log("HTTP status:", initiate.httpStatus);
  console.log("key used:", initiate.keyKind);
  console.log("paymentRedirectUrl:", initiate.paymentRedirectUrl);
  console.log(
    "full response:",
    JSON.stringify(redactSensitive(initiate.raw), null, 2)
  );
  console.log();

  if (!initiate.ok || !initiate.paymentRedirectUrl) {
    console.error("SMOKE FAILED: initiate.ok =", initiate.ok);
    console.error("initiate error:", initiate.error);
    process.exitCode = 1;
    return;
  }

  console.log("SMOKE PASSED (initiate only)");
  console.log(
    "Not verifying yet — a pre-payment Verify poisons test-mode transactions."
  );
  console.log("Complete the checkout at paymentRedirectUrl, then run:");
  console.log(`  npm run smoke -- --verify ${reference}`);
  console.log(
    `If key used for initiate was "secret", update NOVAC_KEY_OVERRIDES or NOVAC_KEY_POLICY.`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
