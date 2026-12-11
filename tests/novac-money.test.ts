import { describe, expect, it } from "vitest";
import {
  buildInitiatePayload,
  hasVerifyPaymentEvidence,
  mapNovacPaymentStatus,
  mapVerifyResponseBody,
  redactSensitive,
  validateVerification,
  type VerifyResult,
} from "@/lib/novac";
import {
  formatNaira,
  koboToNaira,
  nairaToKobo,
} from "@/lib/money";

function verify(amountNaira: number, overrides: Partial<VerifyResult> = {}): VerifyResult {
  return {
    ok: true,
    httpStatus: 200,
    keyKind: "secret",
    message: "Transaction details retrieved successfully",
    error: null,
    raw: {},
    status: "SUCCESSFUL",
    rawStatus: "successful",
    reference: "NOSH-CSC-TESTREF0001",
    amountKobo: nairaToKobo(amountNaira),
    chargedAmountKobo: null,
    feeKobo: null,
    currency: "NGN",
    channel: "card",
    cardLast4Digits: "4242",
    transferAccountNumber: null,
    domain: "test",
    hasPaymentEvidence: true,
    successfulWebhookReceived: false,
    ...overrides,
  };
}

describe("naira/kobo boundary", () => {
  it("converts ₦2,500 to 250,000 kobo and back", () => {
    expect(nairaToKobo(2500)).toBe(250_000);
    expect(koboToNaira(250_000)).toBe(2500);
  });

  it("handles decimals without float drift", () => {
    expect(nairaToKobo(10.5)).toBe(1050);
    expect(koboToNaira(1050)).toBe(10.5);
    expect(koboToNaira(999)).toBe(9.99);
    expect(nairaToKobo(0.1 + 0.2)).toBe(30);
  });

  it("formats integer kobo as NGN", () => {
    const formatted = formatNaira(250_000);
    expect(formatted).toContain("2,500");
    expect(formatted).toContain("₦");
  });
});

describe("Novac initiate payload", () => {
  it("sends ₦2,500 as 2500 naira for a 250,000 kobo order", () => {
    const payload = buildInitiatePayload({
      reference: "NOSH-MAMAPUT-ABCDEF1234",
      amountKobo: 250_000,
      email: "ada@example.com",
      firstName: "Ada",
      lastName: "Obi",
      redirectUrl: "https://nosh.ng/o/NOSH-MAMAPUT-ABCDEF1234",
    });
    expect(payload.amount).toBe(2500);
    expect(payload.currency).toBe("NGN");
    expect(payload.transactionReference).toBe("NOSH-MAMAPUT-ABCDEF1234");
    expect(payload.metaData).toBe("{}");
  });

  it("rejects references outside Novac's 16-50 character range", () => {
    expect(() =>
      buildInitiatePayload({
        reference: "SHORT",
        amountKobo: 10_000,
        email: "a@b.com",
        firstName: "A",
        lastName: "B",
        redirectUrl: "https://nosh.ng",
      })
    ).toThrow(/16-50/);
  });
});

describe("test-mode successful without payment evidence", () => {
  // The exact shape Novac test mode returned for an initiated-but-unpaid
  // checkout: status "successful", channel "", card.last4Digits "" and an
  // empty transferDetail. Status alone must not count as paid.
  const unpaidSuccessfulBody = {
    status: true,
    data: {
      transactionReference: "NOSH-CSC-TESTREF0001",
      status: "successful",
      amount: 2500,
      chargedAmount: 2500,
      currency: "NGN",
      channel: "",
      card: { last4Digits: "" },
      transferDetail: {},
    },
  };

  it("maps the exact empty-evidence response to PENDING, not SUCCESSFUL", () => {
    const result = mapVerifyResponseBody(unpaidSuccessfulBody);
    expect(result.ok).toBe(true);
    expect(result.rawStatus).toBe("successful");
    expect(result.status).toBe("PENDING");
    expect(result.channel).toBeNull();
    expect(result.cardLast4Digits).toBeNull();
    expect(result.transferAccountNumber).toBeNull();
    expect(result.hasPaymentEvidence).toBe(false);
    expect(hasVerifyPaymentEvidence(result)).toBe(false);
    expect(result.amountKobo).toBe(250_000);
    expect(result.reference).toBe("NOSH-CSC-TESTREF0001");
  });

  it("counts the same response as paid once any evidence field is present", () => {
    const withChannel = mapVerifyResponseBody({
      ...unpaidSuccessfulBody,
      data: { ...unpaidSuccessfulBody.data, channel: "card" },
    });
    expect(withChannel.status).toBe("SUCCESSFUL");
    expect(withChannel.hasPaymentEvidence).toBe(true);

    const withCard = mapVerifyResponseBody({
      ...unpaidSuccessfulBody,
      data: {
        ...unpaidSuccessfulBody.data,
        card: { last4Digits: "4242" },
      },
    });
    expect(withCard.status).toBe("SUCCESSFUL");
    expect(withCard.cardLast4Digits).toBe("4242");

    const withTransfer = mapVerifyResponseBody({
      ...unpaidSuccessfulBody,
      data: {
        ...unpaidSuccessfulBody.data,
        transferDetail: { accountNumber: "0123456789" },
      },
    });
    expect(withTransfer.status).toBe("SUCCESSFUL");
    expect(withTransfer.transferAccountNumber).toBe("0123456789");
  });

  it("refuses a SUCCESSFUL verdict with no evidence and no successful webhook", () => {
    const payment = {
      reference: "NOSH-CSC-TESTREF0001",
      amountKobo: 250_000,
      currency: "NGN",
    };
    const result = validateVerification(
      payment,
      verify(2500, {
        channel: null,
        cardLast4Digits: null,
        transferAccountNumber: null,
        hasPaymentEvidence: false,
        successfulWebhookReceived: false,
      })
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("no payment evidence");
  });
});

describe("Verify gate", () => {
  const payment = {
    reference: "NOSH-CSC-TESTREF0001",
    amountKobo: 250_000,
    currency: "NGN",
  };

  it("matches a Verify of 2500 naira against 250,000 kobo", () => {
    const result = validateVerification(payment, verify(2500));
    expect(result.ok).toBe(true);
  });

  it("does NOT match a Verify of 250000 naira and must leave the order unpaid", () => {
    const result = validateVerification(payment, verify(250_000));
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("Amount mismatch");
  });

  it("rejects a reference mismatch", () => {
    const result = validateVerification(
      payment,
      verify(2500, { reference: "NOSH-OTHER-REFERENCE" })
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("Reference mismatch");
  });

  it("rejects a currency mismatch or missing currency", () => {
    expect(
      validateVerification(payment, verify(2500, { currency: "USD" })).ok
    ).toBe(false);
    expect(
      validateVerification(payment, verify(2500, { currency: null })).ok
    ).toBe(false);
  });

  it("rejects a failed Verify call", () => {
    const result = validateVerification(
      payment,
      verify(2500, { ok: false, error: "HTTP 500" })
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("HTTP 500");
  });
});

describe("status mapping", () => {
  it("maps documented and defensive values", () => {
    expect(mapNovacPaymentStatus("successful")).toBe("SUCCESSFUL");
    expect(mapNovacPaymentStatus("verification_pending")).toBe("PENDING");
    expect(mapNovacPaymentStatus("failed")).toBe("FAILED");
    expect(mapNovacPaymentStatus("abandoned")).toBe("ABANDONED");
    expect(mapNovacPaymentStatus("reversed")).toBe("REVERSED");
    expect(mapNovacPaymentStatus("mystery")).toBeNull();
  });
});

describe("log redaction", () => {
  it("redacts key material but keeps transaction references", () => {
    const redacted = redactSensitive({
      publicKey: "pk_test_123",
      secretKey: "sk_test_456",
      data: { transactionReference: "NOSH-ABC-12345678", nested: { token: "x" } },
    }) as Record<string, unknown>;
    expect(redacted.publicKey).toBe("[REDACTED]");
    expect(redacted.secretKey).toBe("[REDACTED]");
    const data = redacted.data as Record<string, unknown>;
    expect(data.transactionReference).toBe("NOSH-ABC-12345678");
    expect((data.nested as Record<string, unknown>).token).toBe("[REDACTED]");
  });
});
