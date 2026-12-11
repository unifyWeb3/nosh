import type { Metadata } from "next";
import { VendorConsole } from "@/components/vendor-console";

export const metadata: Metadata = {
  title: "Vendor console",
  robots: { index: false },
};

export default function VendorPage() {
  return <VendorConsole />;
}
