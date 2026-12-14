import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RiderLogin } from "@/components/rider-login";
import { riderSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Rider sign in",
  robots: { index: false },
};

export default async function RiderLoginPage() {
  const session = await riderSession().catch(() => null);
  if (session) redirect("/rider");
  return <RiderLogin />;
}
