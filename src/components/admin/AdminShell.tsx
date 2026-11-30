import type { ReactNode } from "react";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { AdminMobileNav } from "@/components/admin/AdminMobileNav";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";

export type AdminShellProps = {
  writesEnabled: boolean;
  role?: "owner" | "moderator";
  permissions?: readonly string[];
  openIncompleteCount?: number;
  pendingReviewsCount?: number;
  children: ReactNode;
};

/**
 * Authenticated Admin Workspace Shell ("Matchday Operations Room").
 * ---------------------------------------------------------------------------
 * Rendered only inside `src/app/admin/(panel)/layout.tsx` AFTER server-side
 * session verification succeeds. Receives boolean operational flags only —
 * never secrets, verifiers, or raw session tokens.
 */
export function AdminShell({
  writesEnabled,
  role = "owner",
  permissions,
  openIncompleteCount = 0,
  pendingReviewsCount = 0,
  children,
}: AdminShellProps) {
  return (
    <div className="min-h-screen w-full bg-bone text-ink">
      <AdminSidebar
        writesEnabled={writesEnabled}
        role={role}
        permissions={permissions}
        openIncompleteCount={openIncompleteCount}
        pendingReviewsCount={pendingReviewsCount}
      />
      <AdminMobileNav
        writesEnabled={writesEnabled}
        role={role}
        permissions={permissions}
        openIncompleteCount={openIncompleteCount}
        pendingReviewsCount={pendingReviewsCount}
      />

      <div className="flex min-h-screen min-w-0 flex-col lg:pl-64">
        {/* Desktop Top Operational Strip */}
        <div className="hidden h-16 shrink-0 items-center justify-between border-b border-line/40 bg-paper px-8 lg:flex">
          <div className="flex items-center gap-3">
            <span className="h-2 w-2 rounded-full bg-storm" aria-hidden="true" />
            <p className="text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
              Jersey Valley · Private Operator Console
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <AdminStatusBadge
              label={role === "owner" ? "OWNER" : "MODERATOR"}
              tone={role === "owner" ? "cyan" : "neutral"}
            />
            <AdminStatusBadge
              label={
                writesEnabled
                  ? "Admin Writes: Enabled"
                  : "Read-Only Mode · Writes Disabled"
              }
              tone={writesEnabled ? "warning" : "storm"}
            />
          </div>
        </div>

        {/* Main Workspace Content */}
        <main id="admin-main" className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="mx-auto w-full max-w-6xl min-w-0">{children}</div>
        </main>
      </div>
    </div>
  );
}

export default AdminShell;
