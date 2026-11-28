import type { Metadata } from "next";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { formatBDT } from "@/lib/money";
import {
  getAdminSystemStatusSnapshot,
  requireAdminPanelAccess,
} from "@/lib/server/admin/page-guard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "System Status",
};

export default async function AdminSettingsPage() {
  await requireAdminPanelAccess();
  const snapshot = getAdminSystemStatusSnapshot();

  const insideSylhet = snapshot.deliveryZones.find(
    (z) => z.id === "inside_sylhet",
  );
  const outsideSylhet = snapshot.deliveryZones.find(
    (z) => z.id === "outside_sylhet",
  );

  const deliverySummary =
    insideSylhet && outsideSylhet
      ? `${insideSylhet.label} ${formatBDT(insideSylhet.chargeBDT)} / ${outsideSylhet.label} ${formatBDT(outsideSylhet.chargeBDT)}`
      : snapshot.deliveryZones
          .map((z) => `${z.label} ${formatBDT(z.chargeBDT)}`)
          .join(" / ");

  const rows = [
    {
      label: "Admin configuration",
      description:
        "Server-side operator credentials, scrypt policy, signing key, and trusted origin allowlist.",
      value: snapshot.adminConfigured ? "Configured" : "Not configured",
      tone: snapshot.adminConfigured ? ("success" as const) : ("danger" as const),
    },
    {
      label: "Supabase configuration",
      description:
        "Local presence check for server-side Supabase URL and service-role key (no live network call).",
      value: snapshot.supabaseConfigured ? "Configured" : "Not configured",
      tone: snapshot.supabaseConfigured
        ? ("success" as const)
        : ("neutral" as const),
    },
    {
      label: "Admin writes",
      description:
        "Server-side mutation gate (ADMIN_WRITES_ENABLED). Remains disabled by default until write phases are approved.",
      value: snapshot.writesEnabled ? "Enabled" : "Disabled",
      tone: snapshot.writesEnabled ? ("warning" as const) : ("storm" as const),
    },
    {
      label: "Trusted proxy mode",
      description:
        "Explicit proxy header trust (JV_TRUSTED_PROXY=1) for per-IP login rate limiting.",
      value: snapshot.trustedProxyEnabled ? "Enabled" : "Not enabled",
      tone: snapshot.trustedProxyEnabled
        ? ("cyan" as const)
        : ("neutral" as const),
    },
    {
      label: "Session maximum lifetime",
      description:
        "Hard ceiling on stateless HMAC-SHA256 Admin session tokens and HttpOnly cookies.",
      value: `${snapshot.maxSessionLifetimeHours} hours`,
      tone: "neutral" as const,
    },
    {
      label: "Delivery charge configuration",
      description:
        "Confirmed Cash on Delivery (COD) zone rates enforced across checkout and database constraints.",
      value: deliverySummary,
      tone: "neutral" as const,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="rounded-lg border border-line/50 bg-paper p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text">
          Diagnostics · Local Configuration Only
        </p>
        <h1 className="mt-2 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
          System Status
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
          Read-only posture check evaluated in memory on the server. Secret
          values, hashes, signing keys, and session tokens are never read into
          this view, and no external network or database connection is opened.
        </p>
      </header>

      <section
        aria-label="Operational configuration status"
        className="overflow-hidden rounded-lg border border-line/50 bg-paper"
      >
        <dl className="divide-y divide-line/35">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6"
            >
              <div className="min-w-0">
                <dt className="text-sm font-semibold text-ink">{row.label}</dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-muted">
                  {row.description}
                </dd>
              </div>
              <dd className="shrink-0">
                <AdminStatusBadge label={row.value} tone={row.tone} />
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
