/**
 * Real Novac smoke check.
 *
 *   npm run smoke            (or npx tsx scripts/novac-smoke.ts)
 *
 * Reads .env.local / .env, initiates a ₦100 checkout, prints the HTTP status
 * and full (redacted) JSON, then verifies the reference. The client tries the
 * documented public key first for /initiate and retries with the secret key on
 * 401/403; the printed `keyKind` records which one worked.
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
    redirectUrl: "http://localhost:3000/o/" + reference,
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

  console.log("GET /api/v1/checkout/" + reference + "/verify");
  const verify = await verifyTransaction(reference);
  console.log("HTTP status:", verify.httpStatus);
  console.log("key used:", verify.keyKind);
  console.log("mapped status:", verify.status, "raw:", verify.rawStatus);
  console.log("reference:", verify.reference);
  console.log(
    "amount:",
    verify.amountKobo,
    "kobo =",
    verify.amountKobo === null ? null : verify.amountKobo / 100,
    "naira"
  );
  console.log("currency:", verify.currency);
  console.log("full response:", JSON.stringify(redactSensitive(verify.raw), null, 2));
  console.log();

  if (!initiate.ok || !verify.ok) {
    console.error("SMOKE FAILED: initiate.ok =", initiate.ok, "verify.ok =", verify.ok);
    console.error("initiate error:", initiate.error);
    console.error("verify error:", verify.error);
    process.exitCode = 1;
    return;
  }

  console.log("SMOKE PASSED");
  console.log(
    `If key used for initiate was "secret", update NOVAC_KEY_OVERRIDES or NOVAC_KEY_POLICY.`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
