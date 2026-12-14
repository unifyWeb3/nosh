import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StudentAccount } from "@/components/student-account";
import { studentSession } from "@/lib/session";
import { getStudentDashboard } from "@/lib/student-account";

export const metadata: Metadata = {
  title: "My account",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

export default async function MePage() {
  const session = await studentSession().catch(() => null);
  if (!session) redirect("/me/login?next=/me");

  let dashboard;
  try {
    dashboard = await getStudentDashboard(session.student.id);
  } catch {
    return (
      <div className="shell py-16">
        <div className="card mx-auto max-w-xl p-8">
          <p className="eyebrow">Account unavailable</p>
          <h1 className="mt-2 text-3xl text-forest">We cannot load your orders</h1>
          <p className="mt-3 text-sm leading-6 text-ink/65">
            The database did not answer. Try again in a moment, or return to the{" "}
            <Link href="/">kitchens</Link>.
          </p>
        </div>
      </div>
    );
  }
  if (!dashboard) redirect("/");

  return <StudentAccount initialDashboard={dashboard} />;
}
