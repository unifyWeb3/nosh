import type { Metadata } from "next";
import { AdminConsole } from "@/components/admin-console";

export const metadata: Metadata = {
  title: "Admin console",
  robots: { index: false },
};

export default function AdminPage() {
  return <AdminConsole />;
}
