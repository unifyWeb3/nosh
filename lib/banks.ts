import { novacGateway, type Bank, type NovacGateway } from "@/lib/novac";

/**
 * Fallback list used only when Novac's bank list cannot be reached (for
 * example before keys are configured). The admin UI labels the source.
 */
export const FALLBACK_BANKS: Bank[] = [
  { name: "Access Bank", code: "044" },
  { name: "Guaranty Trust Bank", code: "058" },
  { name: "First Bank of Nigeria", code: "011" },
  { name: "United Bank for Africa", code: "033" },
  { name: "Zenith Bank", code: "057" },
  { name: "Fidelity Bank", code: "070" },
  { name: "Union Bank", code: "032" },
  { name: "Sterling Bank", code: "232" },
  { name: "Wema Bank", code: "035" },
  { name: "Stanbic IBTC", code: "221" },
  { name: "First City Monument Bank", code: "214" },
  { name: "Kuda", code: "50211" },
  { name: "OPay", code: "999992" },
  { name: "PalmPay", code: "999991" },
  { name: "Moniepoint", code: "50515" },
];

export interface BankList {
  banks: Bank[];
  source: "novac" | "fallback";
  error: string | null;
}

export async function loadBankList(
  gateway: NovacGateway = novacGateway
): Promise<BankList> {
  try {
    const result = await gateway.getBanks("NG");
    if (result.banks.length > 0) {
      return { banks: result.banks, source: "novac", error: null };
    }
    return {
      banks: FALLBACK_BANKS,
      source: "fallback",
      error: result.error ?? "Novac returned an empty bank list.",
    };
  } catch (error) {
    return {
      banks: FALLBACK_BANKS,
      source: "fallback",
      error: error instanceof Error ? error.message : "Bank list unavailable.",
    };
  }
}
