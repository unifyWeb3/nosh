import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  __noshPrisma?: PrismaClient;
};

export function getDb(): PrismaClient {
  if (!globalForPrisma.__noshPrisma) {
    globalForPrisma.__noshPrisma = new PrismaClient({
      log:
        process.env.NODE_ENV === "development"
          ? ["warn", "error"]
          : ["error"],
    });
  }
  return globalForPrisma.__noshPrisma;
}
