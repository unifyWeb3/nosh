import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { VendorConsole } from "@/components/vendor-console";
import { vendorSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Vendor console",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

export default async function VendorPage() {
  const session = await vendorSession().catch(() => null);
  if (!session) redirect("/vendor/login");
  return <VendorConsole />;
}
