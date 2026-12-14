import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StudentLogin } from "@/components/student-login";
import { studentSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

export default async function StudentLoginPage(props: {
  searchParams: Promise<{ next?: string; mode?: string }>;
}) {
  const session = await studentSession().catch(() => null);
  if (session) redirect("/me");
  const { next, mode } = await props.searchParams;
  const nextPath =
    next && next.startsWith("/") && !next.startsWith("//") ? next : "/me";
  return (
    <StudentLogin
      initialMode={mode === "register" ? "register" : "login"}
      nextPath={nextPath}
    />
  );
}
