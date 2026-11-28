import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminBrandMark } from "@/components/admin/AdminIcons";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { evaluateAdminPanelAccess } from "@/lib/server/admin/page-guard";

export const dynamic = "force-dynamic";

export default async function AdminPanelLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const access = evaluateAdminPanelAccess(cookieStore);

  if (access.status === "not_configured") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-storm px-4 py-12 text-white">
        <div className="w-full max-w-md rounded-lg border border-white/15 bg-ink-deep p-6 sm:p-8">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AdminBrandMark className="h-6 w-8 shrink-0" />
              <span className="font-display text-lg uppercase leading-none text-white">
                JERSEY VALLEY
              </span>
            </div>
            <AdminStatusBadge label="503 Fail Closed" tone="cyan" />
          </div>
          <h1 className="font-display text-2xl uppercase tracking-tight text-white">
            Admin Panel Not Configured
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-white/80">
            Access is locked because required server-side Admin environment
            settings are missing or invalid. No session can be verified until
            the operator completes server configuration.
          </p>
          <div className="mt-6 border-t border-white/15 pt-4">
            <Link
              href="/admin/login"
              className="inline-flex h-10 items-center justify-center rounded-md bg-cyan px-4 text-sm font-semibold text-storm transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
            >
              Return to Admin Sign-In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (access.status === "unauthenticated") {
    redirect("/admin/login");
  }

  return (
    <AdminShell writesEnabled={access.writesEnabled}>{children}</AdminShell>
  );
}
