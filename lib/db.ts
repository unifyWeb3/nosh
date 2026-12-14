import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";

const globalForPrisma = globalThis as unknown as {
  __noshPrisma?: PrismaClient;
};

function isNeonUrl(connectionString: string): boolean {
  try {
    return new URL(connectionString).hostname.endsWith(".neon.tech");
  } catch {
    return false;
  }
}

/**
 * One client per serverless instance. On Neon we use the serverless driver
 * over WebSockets so a suspended compute does not surface as a closed PG
 * socket mid-request; local and CI Postgres keep the standard engine.
 */
export function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set.");
  }
  const log =
    process.env.NODE_ENV === "development"
      ? (["warn", "error"] as const)
      : (["error"] as const);

  if (isNeonUrl(connectionString)) {
    const adapter = new PrismaNeon({ connectionString });
    return new PrismaClient({ adapter, log: [...log] });
  }
  return new PrismaClient({ log: [...log] });
}

export function getDb(): PrismaClient {
  if (!globalForPrisma.__noshPrisma) {
    globalForPrisma.__noshPrisma = createPrismaClient();
  }
  return globalForPrisma.__noshPrisma;
}
