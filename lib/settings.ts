import { PrismaClient } from "@prisma/client";
import { getDb } from "@/lib/db";
import { getPlatformFeeKoboFromEnv } from "@/lib/env";

export const PLATFORM_FEE_KEY = "platformFeeKobo";

type SettingsClient = Pick<PrismaClient, "setting">;

export async function getPlatformFeeKobo(
  client: SettingsClient = getDb()
): Promise<number> {
  try {
    const row = await client.setting.findUnique({ where: { key: PLATFORM_FEE_KEY } });
    if (row) {
      const parsed = Number(row.value);
      if (Number.isInteger(parsed) && parsed >= 0) return parsed;
    }
  } catch {
    // Fall through to env default if the settings table is not reachable.
  }
  return getPlatformFeeKoboFromEnv();
}

export async function setPlatformFeeKobo(valueKobo: number): Promise<number> {
  if (!Number.isInteger(valueKobo) || valueKobo < 0) {
    throw new Error("Platform fee must be a non-negative integer kobo amount.");
  }
  await getDb().setting.upsert({
    where: { key: PLATFORM_FEE_KEY },
    create: { key: PLATFORM_FEE_KEY, value: String(valueKobo) },
    update: { value: String(valueKobo) },
  });
  return valueKobo;
}
