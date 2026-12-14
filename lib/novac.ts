import type { PaymentStatus } from "@prisma/client";
import {
  getFeatureVirtualAccount,
  getNovacBaseUrl,
  getNovacPublicKey,
  getNovacSecretKey,
  getNovacTimeoutMs,
} from "@/lib/env";
import { koboToNaira, nairaToKobo } from "@/lib/money";
import { mapNovacPaymentStatus } from "@/lib/payment-status";

export { mapNovacPaymentStatus };


// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type NovacKeyKind = "public" | "secret";

export interface NovacMeta {
  ok: boolean;
  httpStatus: number | null;
  keyKind: NovacKeyKind | null;
  message: string | null;
  error: string | null;
  raw: unknown;
}

export interface InitiateCheckoutInput {
  reference: string;
  amountKobo: number;
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber?: string;
  redirectUrl: string;
  description?: string;
  checkoutTitle?: string;
  metadata?: Record<string, unknown>;
  split?: {
    referenceCode: string;
    type: "flat" | "percent";
    value: number;
  };
}

export interface InitiateCheckoutResult extends NovacMeta {
  paymentRedirectUrl: string | null;
  transactionReference: string | null;
}

export interface VerifyResult extends NovacMeta {
  status: PaymentStatus | null;
  rawStatus: string | null;
  reference: string | null;
  amountKobo: number | null;
  chargedAmountKobo: number | null;
  feeKobo: number | null;
  currency: string | null;
  channel: string | null;
  cardLast4Digits: string | null;
  transferAccountNumber: string | null;
  domain: string | null;
  /** True when the Verify response itself carries channel/card/transfer evidence of a real payment. */
  hasPaymentEvidence: boolean;
  /** True when a successful webhook for this reference has been received (set by the sync layer). */
  successfulWebhookReceived: boolean;
}

export interface Bank {
  name: string;
  code: string;
}

export interface BankListResult extends NovacMeta {
  banks: Bank[];
}

export interface AccountVerifyResult extends NovacMeta {
  accountName: string | null;
}

export interface TransferResult extends NovacMeta {
  status: "PENDING" | "SUCCESSFUL" | "FAILED" | null;
  reference: string | null;
}

export interface RefundResult extends NovacMeta {
  status: "PENDING" | "SUCCESSFUL" | "FAILED" | null;
  refundReference: string | null;
  amountKobo: number | null;
}

export interface VirtualAccountResult extends NovacMeta {
  accountNumber: string | null;
  accountName: string | null;
  bankName: string | null;
  bankCode: string | null;
  reference: string | null;
  expiresAt: string | null;
}

// ---------------------------------------------------------------------------
// Endpoint -> key policy. Flip this map (or NOVAC_KEY_OVERRIDES) if Novac
// returns 401 for a documented key choice.
// ---------------------------------------------------------------------------

export type NovacEndpoint =
  | "initiate"
  | "verify"
  | "virtualAccountCreate"
  | "virtualAccountBankList"
  | "banks"
  | "accountVerify"
  | "transfer"
  | "transferStatus"
  | "balance"
  | "refund"
  | "partialRefund"
  | "refundStatus";

export const NOVAC_KEY_POLICY: Record<NovacEndpoint, NovacKeyKind> = {
  initiate: "public",
  verify: "secret",
  virtualAccountCreate: "secret",
  virtualAccountBankList: "secret",
  banks: "secret",
  accountVerify: "secret",
  transfer: "secret",
  transferStatus: "secret",
  balance: "secret",
  refund: "secret",
  partialRefund: "secret",
  refundStatus: "secret",
};

function keyFor(endpoint: NovacEndpoint): NovacKeyKind {
  const raw = process.env.NOVAC_KEY_OVERRIDES;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed[endpoint] === "public" || parsed[endpoint] === "secret") {
        return parsed[endpoint];
      }
    } catch {
      // ignore invalid override JSON; documented default stands
    }
  }
  return NOVAC_KEY_POLICY[endpoint];
}

function keysFor(endpoint: NovacEndpoint): Array<{
  kind: NovacKeyKind;
  value: string;
}> {
  const primary = keyFor(endpoint);
  const candidates: Array<NovacKeyKind> =
    primary === "public" ? ["public", "secret"] : ["secret", "public"];
  return candidates
    .map((kind) => ({
      kind,
      value:
        (kind === "public" ? getNovacPublicKey() : getNovacSecretKey()) ?? "",
    }))
    .filter((entry) => entry.value.length > 0);
}

// ---------------------------------------------------------------------------
// Defensive field mapping helpers
// ---------------------------------------------------------------------------

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

function pickString(obj: Record<string, unknown> | null, ...keys: string[]): string | null {
  if (!obj) return null;
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}

function pickNumber(obj: Record<string, unknown> | null, ...keys: string[]): number | null {
  if (!obj) return null;
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim().length > 0) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function pickBoolean(
  obj: Record<string, unknown> | null,
  ...keys: string[]
): boolean | null {
  if (!obj) return null;
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "boolean") return value;
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return null;
}

export function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[TRUNCATED]";
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (
        /(secret|authorization|api[_-]?key|publickey|access[_-]?token|refresh[_-]?token|(?:^|[_-])token(?:$|[_-]))/i.test(
          key
        )
      ) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = redactSensitive(entry, depth + 1);
      }
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// HTTP transport + NovacLog
// ---------------------------------------------------------------------------

interface RawCall {
  httpStatus: number | null;
  body: unknown;
  rawText: string | null;
  keyKind: NovacKeyKind | null;
  error: string | null;
}

async function writeNovacLog(
  endpoint: string,
  request: unknown,
  response: unknown,
  httpStatus: number | null
): Promise<void> {
  const safeRequest = redactSensitive(request);
  const safeResponse = redactSensitive(response);
  if (process.env.NODE_ENV !== "test") {
    console.log(`[novac] ${endpoint} -> ${httpStatus ?? "network error"}`);
  }
  if (!process.env.DATABASE_URL) return;
  try {
    const { getDb } = await import("@/lib/db");
    await getDb().novacLog.create({
      data: {
        endpoint,
        requestJson:
          safeRequest === null || safeRequest === undefined
            ? undefined
            : (safeRequest as object),
        responseJson:
          safeResponse === null || safeResponse === undefined
            ? undefined
            : (safeResponse as object),
        httpStatus,
      },
    });
  } catch (error) {
    console.warn(
      "[novac] could not write NovacLog:",
      error instanceof Error ? error.message : error
    );
  }
}

async function call(
  endpoint: NovacEndpoint,
  method: "GET" | "POST",
  path: string,
  payload?: unknown
): Promise<RawCall> {
  const options = keysFor(endpoint);
  if (options.length === 0) {
    await writeNovacLog(
      `${method} ${path}`,
      payload ?? null,
      { error: "No Novac keys configured" },
      null
    );
    return {
      httpStatus: null,
      body: null,
      rawText: null,
      keyKind: null,
      error:
        "No Novac API keys configured. Set NOVAC_PUBLIC_KEY and NOVAC_SECRET_KEY.",
    };
  }

  let last: RawCall = {
    httpStatus: null,
    body: null,
    rawText: null,
    keyKind: null,
    error: "Novac request did not run",
  };

  for (let attempt = 0; attempt < options.length; attempt += 1) {
    const key = options[attempt];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), getNovacTimeoutMs());
    const url = `${getNovacBaseUrl()}${path}`;

    try {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${key.value}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: method === "POST" ? JSON.stringify(payload ?? {}) : undefined,
        signal: controller.signal,
        cache: "no-store",
      });
      const text = await response.text();
      let body: unknown = text;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }
      } else {
        body = null;
      }

      await writeNovacLog(
        `${method} ${path} (${key.kind} key)`,
        payload ?? null,
        body,
        response.status
      );

      last = {
        httpStatus: response.status,
        body,
        rawText: text || null,
        keyKind: key.kind,
        error:
          response.ok
            ? null
            : pickString(asRecord(body), "message", "error") ??
              `Novac returned HTTP ${response.status}`,
      };

      const authFailed = response.status === 401 || response.status === 403;
      if (authFailed && attempt < options.length - 1) {
        continue;
      }
      return last;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.name === "AbortError"
            ? `Novac request timed out after ${getNovacTimeoutMs()}ms`
            : error.message
          : "Unknown Novac network error";
      await writeNovacLog(
        `${method} ${path} (${key.kind} key)`,
        payload ?? null,
        { error: message },
        null
      );
      last = {
        httpStatus: null,
        body: null,
        rawText: null,
        keyKind: key.kind,
        error: message,
      };
      // Network errors are not fixed by swapping keys.
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  return last;
}

function metaFromRaw(raw: RawCall, ok: boolean, message: string | null): NovacMeta {
  return {
    ok,
    httpStatus: raw.httpStatus,
    keyKind: raw.keyKind,
    message: message ?? pickString(asRecord(raw.body), "message"),
    error: raw.error,
    raw: raw.body,
  };
}

function httpOk(raw: RawCall): boolean {
  return (
    raw.httpStatus !== null && raw.httpStatus >= 200 && raw.httpStatus < 300
  );
}

function novacReportedSuccess(body: unknown): boolean {
  const record = asRecord(body);
  const status = pickBoolean(record, "status", "success");
  return status !== false;
}

// ---------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------

export interface NovacInitiatePayload {
  transactionReference: string;
  amount: number;
  currency: string;
  redirectUrl: string;
  allowedPaymentOptions: string;
  checkoutCustomerData: {
    email: string;
    firstName: string;
    lastName: string;
    phoneNumber?: string;
  };
  checkoutCustomizationData?: {
    paymentDescription?: string;
    checkoutModalTitle?: string;
  };
  metaData: string;
  splitPaymentTransactionInfo?: {
    use_preconfiguration: boolean;
    splitDetails: Array<{
      split_reference_code: string;
      split_type: "flat" | "percent";
      split_value: number;
    }>;
  };
}

export function buildInitiatePayload(input: InitiateCheckoutInput): NovacInitiatePayload {
  const reference = input.reference.trim();
  if (reference.length < 16 || reference.length > 50) {
    throw new Error("Novac transactionReference must be 16-50 characters.");
  }
  if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) {
    throw new Error("amountKobo must be a positive integer.");
  }

  const customization: NovacInitiatePayload["checkoutCustomizationData"] = {};
  if (input.description) customization.paymentDescription = input.description.slice(0, 255);
  if (input.checkoutTitle) customization.checkoutModalTitle = input.checkoutTitle;

  const payload: NovacInitiatePayload = {
    transactionReference: reference,
    // The API boundary: integer kobo in storage, naira in the request.
    amount: koboToNaira(input.amountKobo),
    currency: "NGN",
    redirectUrl: input.redirectUrl,
    allowedPaymentOptions:
      process.env.NOVAC_ALLOWED_PAYMENT_OPTIONS?.trim() || "CARD,PWBT,USSD",
    checkoutCustomerData: {
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      ...(input.phoneNumber ? { phoneNumber: input.phoneNumber } : {}),
    },
    metaData: JSON.stringify(input.metadata ?? {}),
  };

  if (customization && Object.keys(customization).length > 0) {
    payload.checkoutCustomizationData = customization;
  }

  if (input.split) {
    payload.splitPaymentTransactionInfo = {
      use_preconfiguration: true,
      splitDetails: [
        {
          split_reference_code: input.split.referenceCode,
          split_type: input.split.type,
          split_value: input.split.value,
        },
      ],
    };
  }

  return payload;
}

/**
 * Only https links on Novac's own checkout hosts may be handed to a browser.
 * This stops a compromised or mistaken API response from turning the pay
 * button into an open redirect.
 */
export function isAllowedNovacCheckoutUrl(value: string | null): boolean {
  if (!value) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  const allowed = (process.env.NOVAC_CHECKOUT_HOSTS ?? "novacpayment.com")
    .split(",")
    .map((entry) => entry.trim().toLowerCase().replace(/^\./, ""))
    .filter(Boolean);
  return allowed.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );
}

export async function initiateCheckout(
  input: InitiateCheckoutInput
): Promise<InitiateCheckoutResult> {
  let payload: NovacInitiatePayload;
  try {
    payload = buildInitiatePayload(input);
  } catch (error) {
    return {
      ok: false,
      httpStatus: null,
      keyKind: null,
      message: null,
      error: error instanceof Error ? error.message : "Invalid checkout input",
      raw: null,
      paymentRedirectUrl: null,
      transactionReference: null,
    };
  }

  const raw = await call("initiate", "POST", "/api/v1/initiate", payload);
  const body = asRecord(raw.body);
  const data = asRecord(body?.data) ?? asRecord(asRecord(body?.data)?.data);
  const redirect =
    pickString(data, "paymentRedirectUrl", "paymentUrl", "redirectUrl", "checkoutUrl", "authorizationUrl") ??
    pickString(body, "paymentRedirectUrl");
  const reference = pickString(data, "transactionReference", "reference");
  const reported = novacReportedSuccess(raw.body);
  const redirectAllowed = isAllowedNovacCheckoutUrl(redirect ?? null);
  const ok = httpOk(raw) && reported && Boolean(redirect) && redirectAllowed;

  return {
    ...metaFromRaw(
      raw,
      ok,
      pickString(body, "message") ??
        (httpOk(raw) && reported && redirect && !redirectAllowed
          ? "Novac returned an unsafe checkout URL."
          : ok
            ? null
            : "Novac did not return a checkout URL.")
    ),
    paymentRedirectUrl: redirect,
    transactionReference: reference,
  };
}

// ---------------------------------------------------------------------------
// Verify
// ---------------------------------------------------------------------------

/**
 * A Novac test-mode quirk: Verify can report status "successful" for a
 * transaction that was only initiated and never paid, with channel "",
 * card.last4Digits "" and an empty transferDetail. Status alone is therefore
 * never enough to count a payment as paid. Real payment evidence is a
 * non-empty channel, a card last-4, or a transfer account number in the
 * Verify response (or, separately, a successful webhook for the reference).
 */
export function hasVerifyPaymentEvidence(
  verify: Pick<VerifyResult, "channel" | "cardLast4Digits" | "transferAccountNumber">
): boolean {
  return Boolean(
    verify.channel?.trim() ||
      verify.cardLast4Digits?.trim() ||
      verify.transferAccountNumber?.trim()
  );
}

/** True when a webhook body is a successful transaction notification for `reference`. */
export function isSuccessfulWebhookBody(body: unknown, reference: string): boolean {
  const root = asRecord(body);
  if (!root) return false;
  const data =
    asRecord(root.data) ??
    asRecord(asRecord(root.data)?.data) ??
    root;
  const refCandidates: unknown[] = [
    data.transactionReference,
    data.reference,
    data.transactionRef,
    root.transactionReference,
    root.reference,
    root.transactionRef,
  ];
  const refValue = refCandidates.find(
    (value): value is string => typeof value === "string" && value.trim().length > 0
  );
  if (!refValue || refValue.trim().toUpperCase() !== reference.trim().toUpperCase()) {
    return false;
  }
  const statusCandidates: unknown[] = [
    root.notifyType,
    root.notify_type,
    data.status,
    data.transactionStatus,
    data.notifyType,
    root.transactionStatus,
  ];
  for (const candidate of statusCandidates) {
    if (
      typeof candidate === "string" &&
      mapNovacPaymentStatus(candidate) === "SUCCESSFUL"
    ) {
      return true;
    }
  }
  return data.successful === true || root.successful === true;
}

function mapVerify(raw: RawCall): VerifyResult {
  const body = asRecord(raw.body);
  const data =
    asRecord(body?.data) ??
    asRecord(asRecord(body?.data)?.data) ??
    asRecord(body);
  const rawStatus = pickString(data, "status", "transactionStatus");
  const amount = pickNumber(data, "amount", "transactionAmount", "requestedAmount");
  const charged = pickNumber(data, "chargedAmount", "totalAmount");
  const fee = pickNumber(data, "transactionFee", "fee");
  const reported = novacReportedSuccess(raw.body);
  const ok = httpOk(raw) && reported && Boolean(data);

  const card = asRecord(data?.card);
  const transferDetail = asRecord(data?.transferDetail);
  const channel = pickString(data, "channel", "paymentChannel");
  const cardLast4Digits = pickString(card, "last4Digits", "last4digits", "lastFourDigits");
  const transferAccountNumber = pickString(
    transferDetail,
    "accountNumber",
    "account_number"
  );
  const hasPaymentEvidence = Boolean(channel || cardLast4Digits || transferAccountNumber);
  const mappedStatus = mapNovacPaymentStatus(rawStatus);
  // Test mode can report "successful" before anything was paid. Without
  // channel/card/transfer evidence that verdict stays PENDING (and polling
  // continues) instead of becoming SUCCESSFUL here. The sync layer may still
  // upgrade it to SUCCESSFUL if a successful webhook was received.
  const status =
    mappedStatus === "SUCCESSFUL" && !hasPaymentEvidence ? "PENDING" : mappedStatus;

  return {
    ...metaFromRaw(raw, ok, pickString(body, "message")),
    status,
    rawStatus,
    reference: pickString(data, "transactionReference", "reference", "transactionRef"),
    amountKobo: amount === null ? null : nairaToKobo(amount),
    chargedAmountKobo: charged === null ? null : nairaToKobo(charged),
    feeKobo: fee === null ? null : nairaToKobo(fee),
    currency: pickString(data, "currency"),
    channel,
    cardLast4Digits,
    transferAccountNumber,
    domain: pickString(data, "domain", "environment"),
    hasPaymentEvidence,
    successfulWebhookReceived: false,
  };
}

/** Map a raw Verify response body. Exported for tests and the smoke script. */
export function mapVerifyResponseBody(body: unknown, httpStatus = 200): VerifyResult {
  return mapVerify({
    httpStatus,
    body,
    rawText: typeof body === "string" ? body : null,
    keyKind: "secret",
    error:
      httpStatus >= 200 && httpStatus < 300
        ? null
        : `Novac returned HTTP ${httpStatus}`,
  });
}

export async function verifyTransaction(reference: string): Promise<VerifyResult> {
  const encoded = encodeURIComponent(reference);
  let raw = await call(
    "verify",
    "GET",
    `/api/v1/checkout/${encoded}/verify`
  );

  // Docs expose two verify paths. Fall back when the first is not found.
  if (raw.httpStatus === 404 || raw.httpStatus === 405) {
    const alternate = await call(
      "verify",
      "GET",
      `/api/v1/transaction/${encoded}/verify`
    );
    if (alternate.httpStatus !== 404) raw = alternate;
  }

  return mapVerify(raw);
}

export interface PaymentIdentity {
  reference: string;
  amountKobo: number;
  currency: string;
}

/**
 * The only gate for marking an order paid. All three must match.
 * chargedAmount is allowed to be greater than amount because Novac may add its
 * fee on top; we match on amount.
 */
export function validateVerification(
  payment: PaymentIdentity,
  verify: VerifyResult
): { ok: boolean; reason: string | null } {
  if (!verify.ok) {
    return {
      ok: false,
      reason: verify.error ?? "Novac verification did not succeed.",
    };
  }
  if (
    !verify.reference ||
    verify.reference.trim().toUpperCase() !== payment.reference.trim().toUpperCase()
  ) {
    return {
      ok: false,
      reason: `Reference mismatch: expected ${payment.reference}, got ${verify.reference ?? "none"}.`,
    };
  }
  if (
    verify.amountKobo === null ||
    verify.amountKobo !== payment.amountKobo
  ) {
    return {
      ok: false,
      reason: `Amount mismatch: expected ${payment.amountKobo} kobo, got ${verify.amountKobo ?? "none"} kobo.`,
    };
  }
  if (
    !verify.currency ||
    verify.currency.trim().toUpperCase() !== payment.currency.trim().toUpperCase()
  ) {
    return {
      ok: false,
      reason: `Currency mismatch: expected ${payment.currency}, got ${verify.currency ?? "none"}.`,
    };
  }
  // Status alone is not payment. Novac test mode reports "successful" for
  // initiated-but-unpaid checkouts with empty channel/card/transfer fields;
  // those must stay pending until real evidence (or a successful webhook)
  // arrives. The sync layer downgrades such verdicts to PENDING before this
  // gate, and this check remains as defence in depth.
  if (
    verify.status === "SUCCESSFUL" &&
    !hasVerifyPaymentEvidence(verify) &&
    !verify.successfulWebhookReceived
  ) {
    return {
      ok: false,
      reason:
        "Novac reported successful but the Verify response carries no payment evidence (channel, card last4Digits, or transfer accountNumber) and no successful webhook was received; keeping the payment pending.",
    };
  }
  return { ok: true, reason: null };
}

// ---------------------------------------------------------------------------
// Virtual accounts (generic capability retained from the payment engine)
// ---------------------------------------------------------------------------

export async function getVirtualAccountBanks(
  currency = "NGN"
): Promise<BankListResult> {
  const raw = await call(
    "virtualAccountBankList",
    "GET",
    `/api/v1/virtual-accounts/bank-list?currency=${encodeURIComponent(currency)}`
  );
  return mapBanks(raw);
}

export async function createVirtualAccount(input: {
  reference: string;
  amountKobo: number;
  accountName: string;
  bankCode: string;
  firstName: string;
  lastName: string;
  customerEmail: string;
  expiryInMinutes?: number;
}): Promise<VirtualAccountResult> {
  const raw = await call("virtualAccountCreate", "POST", "/api/v1/virtual-account", {
    reference: input.reference,
    amount: koboToNaira(input.amountKobo),
    accountType: "checkout",
    accountName: input.accountName,
    bankCode: input.bankCode,
    firstName: input.firstName,
    lastName: input.lastName,
    customerEmail: input.customerEmail,
    expiryInMinutes: input.expiryInMinutes ?? 20,
  });
  const body = asRecord(raw.body);
  const data =
    asRecord(body?.data) ??
    asRecord(asRecord(body?.data)?.account) ??
    asRecord(asRecord(body?.data)?.virtualAccount) ??
    asRecord(body?.data);
  const accountNumber = pickString(
    data,
    "accountNumber",
    "account_number",
    "virtualAccountNumber",
    "van",
    "accountNo"
  );
  const ok =
    httpOk(raw) &&
    novacReportedSuccess(raw.body) &&
    Boolean(accountNumber);
  return {
    ...metaFromRaw(raw, ok, pickString(body, "message")),
    accountNumber,
    accountName: pickString(data, "accountName", "account_name", "name"),
    bankName: pickString(data, "bankName", "bank_name", "bank"),
    bankCode: pickString(data, "bankCode", "bank_code"),
    reference: pickString(data, "reference", "transactionReference"),
    expiresAt: pickString(
      data,
      "expiresAt",
      "expiryDate",
      "expiryTime",
      "expires_at"
    ),
  };
}

// ---------------------------------------------------------------------------
// Payouts + bank name check
// ---------------------------------------------------------------------------

function mapBanks(raw: RawCall): BankListResult {
  const body = asRecord(raw.body);
  const dataRecord = asRecord(body?.data);
  const list =
    asArray(body?.data) ??
    asArray(dataRecord?.banks) ??
    asArray(body?.banks) ??
    [];
  const banks = list
    .map((entry) => {
      const record = asRecord(entry);
      const name = pickString(record, "bank_name", "bankName", "name");
      const code = pickString(record, "bank_code", "bankCode", "code");
      return name && code ? { name, code } : null;
    })
    .filter((bank): bank is Bank => bank !== null);

  return {
    ...metaFromRaw(raw, httpOk(raw) && novacReportedSuccess(raw.body), null),
    banks,
  };
}

export async function getBanks(countryCode = "NG"): Promise<BankListResult> {
  const raw = await call(
    "banks",
    "GET",
    `/api/v1/banks/${encodeURIComponent(countryCode)}`
  );
  return mapBanks(raw);
}

export async function verifyAccount(input: {
  bankCode: string;
  accountNumber: string;
  currency?: string;
}): Promise<AccountVerifyResult> {
  const raw = await call("accountVerify", "POST", "/api/v1/banks/account/verify", {
    account_number: input.accountNumber,
    bank_code: input.bankCode,
    currency: input.currency ?? "NGN",
  });
  const body = asRecord(raw.body);
  const data = body?.data;
  const accountName =
    (typeof data === "string" ? data.trim() : null) ??
    pickString(asRecord(data), "accountName", "account_name", "name");
  const reported = pickBoolean(body, "success");
  const ok = httpOk(raw) && reported !== false && Boolean(accountName);

  return {
    ...metaFromRaw(raw, ok, pickString(body, "message")),
    accountName,
  };
}

function mapTransferStatus(raw: string | null): TransferResult["status"] {
  if (!raw) return null;
  switch (raw.trim().toLowerCase()) {
    case "successful":
    case "success":
    case "completed":
      return "SUCCESSFUL";
    case "pending":
    case "processing":
    case "initiated":
      return "PENDING";
    case "failed":
    case "failure":
    case "reversed":
      return "FAILED";
    default:
      return null;
  }
}

export async function initiateTransfer(input: {
  reference: string;
  amountKobo: number;
  bankCode: string;
  accountNumber: string;
  accountName?: string;
  narration: string;
  purpose?: string;
}): Promise<TransferResult> {
  const raw = await call("transfer", "POST", "/api/v1/transfers", {
    accountNumber: input.accountNumber,
    amount: koboToNaira(input.amountKobo),
    bankCode: input.bankCode,
    currency: "NGN",
    narration: input.narration,
    reference: input.reference,
    ...(input.accountName ? { accountName: input.accountName } : {}),
  });
  const body = asRecord(raw.body);
  const data = asRecord(body?.data) ?? body;
  const status = mapTransferStatus(pickString(data, "status", "transferStatus"));
  const reported = pickBoolean(body, "success");
  const ok = httpOk(raw) && reported !== false && status !== "FAILED";
  return {
    ...metaFromRaw(raw, ok, pickString(body, "message")),
    status,
    reference: pickString(data, "reference", "transferReference"),
  };
}

export async function getTransferStatus(reference: string): Promise<TransferResult> {
  const raw = await call(
    "transferStatus",
    "GET",
    `/api/v1/transfers/${encodeURIComponent(reference)}`
  );
  const body = asRecord(raw.body);
  const data = asRecord(body?.data) ?? body;
  const status = mapTransferStatus(pickString(data, "status"));
  return {
    ...metaFromRaw(raw, httpOk(raw) && novacReportedSuccess(raw.body), null),
    status,
    reference: pickString(data, "reference"),
  };
}

export async function getBalance(currency = "NGN"): Promise<{
  ok: boolean;
  balanceKobo: number | null;
  raw: unknown;
}> {
  const raw = await call(
    "balance",
    "GET",
    `/api/v1/balance/${encodeURIComponent(currency)}`
  );
  const body = asRecord(raw.body);
  const data = asRecord(body?.data);
  const balance = pickNumber(data, "balance", "availableBalance");
  return {
    ok: httpOk(raw) && novacReportedSuccess(raw.body),
    balanceKobo: balance === null ? null : nairaToKobo(balance),
    raw: raw.body,
  };
}

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

function mapRefundStatus(raw: string | null): RefundResult["status"] {
  if (!raw) return null;
  switch (raw.trim().toLowerCase()) {
    case "successful":
    case "success":
    case "completed":
    case "processed":
      return "SUCCESSFUL";
    case "pending":
    case "processing":
    case "initiated":
      return "PENDING";
    case "failed":
    case "failure":
    case "declined":
      return "FAILED";
    default:
      return null;
  }
}

function mapRefund(raw: RawCall): RefundResult {
  const body = asRecord(raw.body);
  const data = asRecord(body?.data) ?? body;
  const status = mapRefundStatus(pickString(data, "status", "refundStatus"));
  const amount = pickNumber(data, "amount");
  return {
    ...metaFromRaw(raw, httpOk(raw) && novacReportedSuccess(raw.body), pickString(body, "message")),
    status,
    refundReference: pickString(
      data,
      "refundReference",
      "reference",
      "refund_reference"
    ),
    amountKobo: amount === null ? null : nairaToKobo(amount),
  };
}

export async function refund(
  reference: string,
  notes?: { customerNote?: string; merchantNote?: string }
): Promise<RefundResult> {
  const raw = await call("refund", "POST", "/api/v1/refund", {
    reference,
    ...(notes?.customerNote ? { customer_note: notes.customerNote } : {}),
    ...(notes?.merchantNote ? { merchant_note: notes.merchantNote } : {}),
  });
  return mapRefund(raw);
}

export async function partialRefund(input: {
  reference: string;
  amountKobo: number;
  customerNote?: string;
  merchantNote?: string;
}): Promise<RefundResult> {
  const raw = await call("partialRefund", "POST", "/api/v1/partial-refund", {
    reference: input.reference,
    amount: koboToNaira(input.amountKobo),
    ...(input.customerNote ? { customer_note: input.customerNote } : {}),
    ...(input.merchantNote ? { merchant_note: input.merchantNote } : {}),
  });
  return mapRefund(raw);
}

export async function getRefundStatus(reference: string): Promise<RefundResult> {
  const raw = await call(
    "refundStatus",
    "GET",
    `/api/v1/refund/${encodeURIComponent(reference)}`
  );
  return mapRefund(raw);
}

// ---------------------------------------------------------------------------
// Gateway facade used by services. Tests inject a fake implementing these.
// ---------------------------------------------------------------------------

export interface NovacGateway {
  initiateCheckout(input: InitiateCheckoutInput): Promise<InitiateCheckoutResult>;
  verifyTransaction(reference: string): Promise<VerifyResult>;
  getBanks(countryCode?: string): Promise<BankListResult>;
  verifyAccount(input: {
    bankCode: string;
    accountNumber: string;
    currency?: string;
  }): Promise<AccountVerifyResult>;
  initiateTransfer(input: {
    reference: string;
    amountKobo: number;
    bankCode: string;
    accountNumber: string;
    accountName?: string;
    narration: string;
    purpose?: string;
  }): Promise<TransferResult>;
  refund(
    reference: string,
    notes?: { customerNote?: string; merchantNote?: string }
  ): Promise<RefundResult>;
  partialRefund(input: {
    reference: string;
    amountKobo: number;
    customerNote?: string;
    merchantNote?: string;
  }): Promise<RefundResult>;
  getRefundStatus(reference: string): Promise<RefundResult>;
}

export const novacGateway: NovacGateway = {
  initiateCheckout,
  verifyTransaction,
  getBanks,
  verifyAccount,
  initiateTransfer,
  refund,
  partialRefund,
  getRefundStatus,
};

/** Exposed for the health endpoint and smoke script without exposing keys. */
export function novacConfigSummary() {
  return {
    baseUrl: getNovacBaseUrl(),
    publicKeyPresent: Boolean(getNovacPublicKey()),
    secretKeyPresent: Boolean(getNovacSecretKey()),
    virtualAccountsEnabled: getFeatureVirtualAccount(),
    initiateKey: keyFor("initiate"),
    verifyKey: keyFor("verify"),
  };
}
