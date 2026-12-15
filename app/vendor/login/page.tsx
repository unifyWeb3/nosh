import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { VendorLogin } from "@/components/vendor-login";
import { getNovacMode } from "@/lib/env";
import { vendorSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Staff sign in",
  robots: { index: false },
};

export default async function VendorLoginPage(props: {
  searchParams: Promise<{ phone?: string }>;
}) {
  const session = await vendorSession().catch(() => null);
  if (session) redirect("/vendor");
  const { phone } = await props.searchParams;
  const demo = getNovacMode() !== "live";
  return <VendorLogin demo={demo} initialPhone={phone} />;
}
