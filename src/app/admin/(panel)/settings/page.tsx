import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminSiteSettingsEditor } from "@/components/admin/AdminSiteSettingsEditor";
import { isResendConfigured } from "@/lib/email-service";
import { isMetaCapiConfigured } from "@/lib/meta-capi";
import { formatBDT } from "@/lib/money";
import { getAdminSystemStatusSnapshot } from "@/lib/server/admin/page-guard";
import { requireAdminPermission } from "@/lib/server/admin/rbac";
import { isLiveCheckoutEnabled } from "@/lib/server/order-service";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";
import { resolveCanonicalPublicOrigin } from "@/lib/site-url";
import { isSteadfastConfigured } from "@/lib/steadfast";
import { isSupabaseConfigured, supabaseRestRequest } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Storefront Settings & System Status",
};

async function fetchCatalogReadiness(): Promise<{
  dbHealthy: boolean;
  club: number;
  national: number;
  retro: number;
}> {
  if (!isSupabaseConfigured()) {
    return { dbHealthy: false, club: 0, national: 0, retro: 0 };
  }
  const res = await supabaseRestRequest<
    Array<{ id: string; category: string | null }>
  >("products?select=id,category&is_active=eq.true&limit=500");

  if (res.error || !Array.isArray(res.data)) {
    return { dbHealthy: false, club: 0, national: 0, retro: 0 };
  }

  let club = 0;
  let national = 0;
  let retro = 0;
  for (const row of res.data) {
    const cat = (row.category ?? "").toLowerCase();
    if (cat === "national" || cat === "national-team") national += 1;
    else if (cat === "retro") retro += 1;
    else club += 1;
  }

  return { dbHealthy: true, club, national, retro };
}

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
  const [config, catalogHealth] = await Promise.all([
    fetchSiteSettings(),
    fetchCatalogReadiness(),
  ]);
  const updatedAt: string | null = null;

  const liveCheckout = isLiveCheckoutEnabled();
  const pixelConfigured = Boolean(
    config.operations.metaPixelId || process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim(),
  );
  const capiConfigured = isMetaCapiConfigured(config.operations.metaPixelId);
  const steadfastReady = isSteadfastConfigured();
  const resendReady = isResendConfigured();
  const canonicalOrigin = resolveCanonicalPublicOrigin();
  const isCustomDomain = !canonicalOrigin.includes(".vercel.app");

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

  const missingCategories = [
    catalogHealth.club === 0 ? "Club" : null,
    catalogHealth.national === 0 ? "National Team" : null,
    catalogHealth.retro === 0 ? "Retro" : null,
  ].filter(Boolean);

  const rows = [
    {
      label: "Live Checkout (LIVE_CHECKOUT_ENABLED)",
      description:
        "Controls whether real storefront guest orders persist to Supabase PostgreSQL.",
      value: liveCheckout ? "Live & Accepting Orders" : "Disabled (Demo Only)",
      tone: liveCheckout ? ("success" as const) : ("warning" as const),
    },
    {
      label: "Admin Writes (ADMIN_WRITES_ENABLED)",
      description:
        "Server-side mutation gate protecting catalog, order status, coupons, and CMS writes.",
      value: snapshot.writesEnabled ? "Enabled" : "Locked (Read-Only)",
      tone: snapshot.writesEnabled ? ("success" as const) : ("storm" as const),
    },
    {
      label: "Database & Storage Health",
      description:
        "Live connectivity check against Supabase PostgreSQL (strictly service-role server-side).",
      value: catalogHealth.dbHealthy
        ? "Connected & Healthy"
        : snapshot.supabaseConfigured
          ? "Unreachable"
          : "Not Configured",
      tone: catalogHealth.dbHealthy ? ("success" as const) : ("danger" as const),
    },
    {
      label: "Catalog Coverage (Active Jerseys)",
      description:
        missingCategories.length > 0
          ? `Missing active items in: ${missingCategories.join(", ")}. Add jerseys under /admin/products.`
          : "All 3 storefront collections (Club, National Team, Retro) have active inventory.",
      value: `Club: ${catalogHealth.club} · National: ${catalogHealth.national} · Retro: ${catalogHealth.retro}`,
      tone:
        missingCategories.length === 0
          ? ("success" as const)
          : ("warning" as const),
    },
    {
      label: "Meta Pixel & Server-Side CAPI",
      description:
        "Browser Pixel ID (CMS or env) paired with server-only META_CAPI_ACCESS_TOKEN for deduplicated Purchase tracking.",
      value:
        pixelConfigured && capiConfigured
          ? "Pixel + CAPI Active"
          : pixelConfigured
            ? "Pixel Only (Add META_CAPI_ACCESS_TOKEN)"
            : "Not Configured",
      tone:
        pixelConfigured && capiConfigured
          ? ("success" as const)
          : pixelConfigured
            ? ("cyan" as const)
            : ("neutral" as const),
    },
    {
      label: "Steadfast 1-Click Courier",
      description:
        "Checks server presence of STEADFAST_API_KEY & STEADFAST_SECRET_KEY (manual tracking works anytime).",
      value: steadfastReady ? "1-Click Ready" : "Manual Tracking Mode",
      tone: steadfastReady ? ("success" as const) : ("neutral" as const),
    },
    {
      label: "Branded Emails (Resend)",
      description:
        "Automated order confirmation & shipped tracking emails powered by RESEND_API_KEY.",
      value: resendReady ? "Active" : "Optional (Add RESEND_API_KEY)",
      tone: resendReady ? ("success" as const) : ("neutral" as const),
    },
    {
      label: "Custom Domain Readiness",
      description:
        "Canonical storefront origin from NEXT_PUBLIC_SITE_URL (used by sitemap, JSON-LD, and emails).",
      value: isCustomDomain
        ? `Custom Domain (${canonicalOrigin})`
        : `Vercel Preview (${canonicalOrigin})`,
      tone: isCustomDomain ? ("success" as const) : ("cyan" as const),
    },
    {
      label: "Delivery Charge Configuration",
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
