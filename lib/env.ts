export type NovacMode = "test" | "live";

function optional(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim().length > 0 ? value.trim() : undefined;
}

export function getDatabaseUrl(): string {
  const url = optional("DATABASE_URL");
  if (!url) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
  }
  return url;
}

export function getAdminPassword(): string | null {
  return optional("ADMIN_PASSWORD") ?? null;
}

export function getSessionSecret(): string {
  const secret =
    optional("ADMIN_SESSION_SECRET") ?? optional("ADMIN_PASSWORD");
  if (!secret) {
    throw new Error(
      "ADMIN_SESSION_SECRET or ADMIN_PASSWORD must be set to sign sessions."
    );
  }
  return secret;
}

export function getNovacPublicKey(): string | null {
  return optional("NOVAC_PUBLIC_KEY") ?? null;
}

export function getNovacSecretKey(): string | null {
  return optional("NOVAC_SECRET_KEY") ?? null;
}

export function getNovacBaseUrl(): string {
  return (optional("NOVAC_API_BASE_URL") ?? "https://api.novacpayment.com").replace(
    /\/+$/,
    ""
  );
}

export function getNovacTimeoutMs(): number {
  const parsed = Number(optional("NOVAC_TIMEOUT_MS") ?? "20000");
  return Number.isFinite(parsed) && parsed >= 1000 ? parsed : 20000;
}

export function getNovacMode(): NovacMode {
  const explicit = optional("NOVAC_MODE")?.toLowerCase();
  if (explicit === "test" || explicit === "live") return explicit;

  const fingerprints = [getNovacPublicKey(), getNovacSecretKey()]
    .filter((key): key is string => Boolean(key))
    .join(" ")
    .toLowerCase();

  // Novac keys are not documented to carry a test/live prefix. When the mode
  // cannot be inferred we default to test, which makes the TEST MODE badge
  // visible rather than silently presenting test data as live.
  if (/(^|[^a-z])live([^a-z]|$)|_live_/.test(fingerprints)) return "live";
  return "test";
}

export function isTestMode(): boolean {
  return getNovacMode() === "test";
}

export function novacKeysPresent(): boolean {
  return Boolean(getNovacPublicKey() && getNovacSecretKey());
}

export function getFeatureVirtualAccount(): boolean {
  return (optional("FEATURE_VIRTUAL_ACCOUNT") ?? "true") === "true";
}

export function getFeaturePayouts(): boolean {
  return (optional("FEATURE_PAYOUTS") ?? "true") === "true";
}

export function getFeatureDelivery(): boolean {
  return (optional("FEATURE_DELIVERY") ?? "true") === "true";
}

/**
 * Shuttle tickets. Off by default so the food product stays unchanged until a
 * transport operator is provisioned. When off, transport vendors are hidden
 * from the home page, their pages 404 and checkout refuses new tickets.
 */
export function getFeatureTickets(): boolean {
  return (optional("FEATURE_TICKETS") ?? "false") === "true";
}

export function getFeatureSplit(): boolean {
  return (optional("FEATURE_SPLIT") ?? "false") === "true";
}

export function getEnforceWebhookIp(): boolean {
  return (optional("ENFORCE_WEBHOOK_IP") ?? "false") === "true";
}

export function getWebhookAllowedIp(): string {
  return optional("NOVAC_WEBHOOK_IP") ?? "18.233.137.110";
}

export function getVirtualAccountBankCode(): string | null {
  return optional("NOVAC_VA_BANK_CODE") ?? null;
}

export function getVirtualAccountExpiryMinutes(): number {
  const parsed = Number(optional("NOVAC_VA_EXPIRY_MINUTES") ?? "20");
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 20;
}

export function getAllowedPaymentOptions(): string {
  return optional("NOVAC_ALLOWED_PAYMENT_OPTIONS") ?? "CARD,PWBT,USSD";
}

export function getAppUrl(): string {
  const explicit = optional("NEXT_PUBLIC_APP_URL");
  if (explicit) return explicit.replace(/\/+$/, "");
  if (optional("VERCEL_URL")) {
    return `https://${optional("VERCEL_URL")}`;
  }
  return "http://localhost:3000";
}

export function getPlatformFeeKoboFromEnv(): number {
  const parsed = Number(optional("PLATFORM_FEE_KOBO") ?? "5000");
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 5000;
}

/** Digits only, international format, e.g. 2348012345678. Optional. */
export function getSupportWhatsApp(): string | null {
  const raw = optional("SUPPORT_WHATSAPP");
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("234")) return digits;
  if (digits.startsWith("0")) return `234${digits.slice(1)}`;
  return digits || null;
}

export function getCronSecret(): string | null {
  return optional("CRON_SECRET") ?? null;
}

export function getFeatureNotifications(): boolean {
  return (optional("FEATURE_NOTIFICATIONS") ?? "true") === "true";
}

export function getNotificationFromEmail(): string | null {
  // EMAIL_FROM is the documented name. The old name still works so an
  // existing deployment keeps sending until the owner switches.
  return optional("EMAIL_FROM") ?? optional("NOTIFICATION_FROM_EMAIL") ?? null;
}

export function getResendApiKey(): string | null {
  return optional("RESEND_API_KEY") ?? null;
}

export function getBrevoApiKey(): string | null {
  return optional("BREVO_API_KEY") ?? null;
}

/**
 * Brevo wins when both keys are present, because its free tier allows a
 * verified single sender (no domain), while Resend's test sender only
 * delivers to the account owner. Resend stays as the fallback.
 */
export function getEmailProvider(): "brevo" | "resend" | null {
  if (getBrevoApiKey()) return "brevo";
  if (getResendApiKey()) return "resend";
  return null;
}

export function emailProviderConfigured(): boolean {
  return Boolean(getEmailProvider() && getNotificationFromEmail());
}

export function getWhatsAppAccessToken(): string | null {
  return optional("WHATSAPP_ACCESS_TOKEN") ?? null;
}

export function getWhatsAppPhoneNumberId(): string | null {
  return optional("WHATSAPP_PHONE_NUMBER_ID") ?? null;
}

export function getWhatsAppApiVersion(): string {
  return optional("WHATSAPP_API_VERSION") ?? "v21.0";
}

export function whatsappProviderConfigured(): boolean {
  return Boolean(getWhatsAppAccessToken() && getWhatsAppPhoneNumberId());
}

export function getTermiiApiKey(): string | null {
  return optional("TERMII_API_KEY") ?? null;
}

export function getTermiiSenderId(): string | null {
  return optional("TERMII_SENDER_ID") ?? null;
}

export function smsProviderConfigured(): boolean {
  return Boolean(getTermiiApiKey() && getTermiiSenderId());
}

export function notificationChannelsConfigured(): {
  email: boolean;
  whatsapp: boolean;
  sms: boolean;
} {
  return {
    email: emailProviderConfigured(),
    whatsapp: whatsappProviderConfigured(),
    sms: smsProviderConfigured(),
  };
}

/** Lists every env var the app reads, for /api/health. */
export function envPresence(): Record<string, boolean> {
  return {
    DATABASE_URL: Boolean(optional("DATABASE_URL")),
    ADMIN_PASSWORD: Boolean(optional("ADMIN_PASSWORD")),
    ADMIN_SESSION_SECRET: Boolean(optional("ADMIN_SESSION_SECRET")),
    NOVAC_PUBLIC_KEY: Boolean(optional("NOVAC_PUBLIC_KEY")),
    NOVAC_SECRET_KEY: Boolean(optional("NOVAC_SECRET_KEY")),
    NEXT_PUBLIC_APP_URL: Boolean(optional("NEXT_PUBLIC_APP_URL")),
    BREVO_API_KEY: Boolean(optional("BREVO_API_KEY")),
    RESEND_API_KEY: Boolean(optional("RESEND_API_KEY")),
    EMAIL_FROM: Boolean(optional("EMAIL_FROM")),
    NOTIFICATION_FROM_EMAIL: Boolean(optional("NOTIFICATION_FROM_EMAIL")),
    WHATSAPP_ACCESS_TOKEN: Boolean(optional("WHATSAPP_ACCESS_TOKEN")),
    WHATSAPP_PHONE_NUMBER_ID: Boolean(optional("WHATSAPP_PHONE_NUMBER_ID")),
    TERMII_API_KEY: Boolean(optional("TERMII_API_KEY")),
    TERMII_SENDER_ID: Boolean(optional("TERMII_SENDER_ID")),
    FEATURE_DELIVERY: getFeatureDelivery(),
    FEATURE_TICKETS: getFeatureTickets(),
  };
}
