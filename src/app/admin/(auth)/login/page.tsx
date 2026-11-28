import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AdminBrandMark } from "@/components/admin/AdminIcons";
import { AdminLoginForm } from "@/components/admin/AdminLoginForm";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { evaluateAdminLoginAccess } from "@/lib/server/admin/page-guard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Operator Sign-In",
};

export default async function AdminLoginPage() {
  const cookieStore = await cookies();
  const access = evaluateAdminLoginAccess(cookieStore);

  if (access.status === "redirect_to_panel") {
    redirect("/admin");
  }

  return (
    <main className="flex min-h-screen w-full flex-col justify-between bg-storm px-4 py-8 text-white sm:px-6 sm:py-12">
      {/* Top Identity Strip */}
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <div className="flex items-center gap-2.5">
          <AdminBrandMark className="h-7 w-9 shrink-0" />
          <div className="flex flex-col">
            <span className="font-display text-lg uppercase leading-none text-white">
              JERSEY VALLEY
            </span>
            <span className="mt-0.5 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-cyan">
              Matchday Operations
            </span>
          </div>
        </div>
        <AdminStatusBadge label="Private Access" tone="cyan" />
      </div>

      {/* Centered Sign-In Card */}
      <section
        aria-labelledby="admin-signin-heading"
        className="mx-auto my-8 w-full max-w-md rounded-lg border border-white/15 bg-paper p-6 text-ink shadow-2xl sm:p-8"
      >
        <div className="mb-6 border-b border-line/35 pb-5">
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text">
            Single-Operator Console
          </p>
          <h1
            id="admin-signin-heading"
            className="mt-1.5 font-display text-3xl uppercase tracking-tight text-ink"
          >
            Admin Sign-In
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Authorised personnel only. Sessions are bound to an HttpOnly cookie
            and expire automatically after 8 hours.
          </p>
        </div>

        <AdminLoginForm adminConfigured={access.adminConfigured} />
      </section>

      {/* Bottom Security Note */}
      <footer className="mx-auto w-full max-w-md text-center">
        <p className="text-xs text-white/65">
          Protected by strict origin validation and rate-limited credential
          verification.
        </p>
      </footer>
    </main>
  );
}
