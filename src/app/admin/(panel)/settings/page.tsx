import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminSiteSettingsEditor } from "@/components/admin/AdminSiteSettingsEditor";
import { formatBDT } from "@/lib/money";
import { getAdminSystemStatusSnapshot } from "@/lib/server/admin/page-guard";
import { requireAdminPermission } from "@/lib/server/admin/rbac";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Storefront Settings & System Status",
};

export default async function AdminSettingsPage() {
  const gate = await requireAdminPermission("cms:manage");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="Storefront CMS & Settings"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }

  const snapshot = getAdminSystemStatusSnapshot();
  const config = await fetchSiteSettings();
  const updatedAt: string | null = null;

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
    <AdminSiteSettingsEditor
      initialConfig={config}
      writesEnabled={gate.writesEnabled}
      systemStatusRows={rows}
      updatedAt={updatedAt}
    />
  );
}
