import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RiderConsole } from "@/components/rider-console";
import { getFeatureDelivery } from "@/lib/env";
import { riderSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Rider jobs",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

export default async function RiderPage() {
  const session = await riderSession().catch(() => null);
  if (!session) redirect("/rider/login");
  if (!getFeatureDelivery()) {
    return (
      <div className="shell py-16">
        <div className="card mx-auto max-w-xl p-8 text-center">
          <p className="eyebrow">Rider jobs</p>
          <h1 className="mt-2 text-3xl text-forest">Delivery is paused</h1>
          <p className="mt-3 text-sm leading-6 text-ink/65">
            Nosh delivery is switched off right now. Pickup orders are still
            running, and this page will work again once delivery is enabled.
          </p>
        </div>
      </div>
    );
  }
  return <RiderConsole />;
}
