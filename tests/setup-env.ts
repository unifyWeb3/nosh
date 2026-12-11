import fs from "node:fs";
import path from "node:path";

const urlFile = path.join(process.cwd(), ".nosh-test", "db-url");
if (!process.env.DATABASE_URL && fs.existsSync(urlFile)) {
  process.env.DATABASE_URL = fs.readFileSync(urlFile, "utf8").trim();
}
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_SESSION_SECRET = "test-session-secret-for-vitest-only";
process.env.NOVAC_MODE = "test";
process.env.NOVAC_PUBLIC_KEY = "pk_test_fake";
process.env.NOVAC_SECRET_KEY = "sk_test_fake";
process.env.FEATURE_PAYOUTS = "true";
process.env.FEATURE_SPLIT = "false";
process.env.PLATFORM_FEE_KOBO = "5000";
process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
(process.env as { NODE_ENV?: string }).NODE_ENV = "test";
