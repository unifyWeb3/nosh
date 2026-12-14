import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { VendorLogin } from "@/components/vendor-login";
import { vendorSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Staff sign in",
  robots: { index: false },
};

export default async function VendorLoginPage() {
  const session = await vendorSession().catch(() => null);
  if (session) redirect("/vendor");
  return <VendorLogin />;
}
