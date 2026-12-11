import crypto from "node:crypto";

/**
 * Stateless signed sessions. Two cookies share the same implementation:
 *  - nosh_admin: the single admin password session
 *  - nosh_vendor: a vendor dashboard session (vendorId)
 */
export interface SessionPayload {
  kind: "admin" | "vendor";
  vendorId?: string;
  iat: number;
  exp: number;
}

function secret(): string {
  const value =
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim();
  if (!value) {
    throw new Error("ADMIN_SESSION_SECRET or ADMIN_PASSWORD must be set.");
  }
  return value;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function sign(body: string): string {
  return base64url(
    crypto.createHmac("sha256", secret()).update(body).digest()
  );
}

export function createSessionToken(
  payload: Omit<SessionPayload, "iat" | "exp">,
  ttlSeconds: number
): string {
  const now = Math.floor(Date.now() / 1000);
  const full: SessionPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };
  const body = base64url(JSON.stringify(full));
  return `${body}.${sign(body)}`;
}

export function readSessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expected = sign(body);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(body, "base64").toString("utf8")
    ) as SessionPayload;
    if (
      !payload ||
      (payload.kind !== "admin" && payload.kind !== "vendor") ||
      typeof payload.exp !== "number" ||
      payload.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function safeEqual(a: string, b: string): boolean {
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  if (aa.length !== bb.length) return false;
  return crypto.timingSafeEqual(aa, bb);
}

// ---------------------------------------------------------------------------
// PIN hashing for vendors (scrypt, no extra dependency)
// ---------------------------------------------------------------------------

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pin, salt, 32).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  try {
    const [scheme, salt, expected] = stored.split("$");
    if (scheme !== "scrypt" || !salt || !expected) return false;
    const actual = crypto.scryptSync(pin, salt, 32);
    const expectedBytes = Buffer.from(expected, "hex");
    return (
      actual.length === expectedBytes.length &&
      crypto.timingSafeEqual(actual, expectedBytes)
    );
  } catch {
    return false;
  }
}
