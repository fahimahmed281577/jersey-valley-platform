/**
 * Storefront CMS (`site_settings.config`) shared types and defaults.
 * Safe for both Server Components and Client Components.
 */

export type SizeGuideRow = {
  size: "S" | "M" | "L" | "XL" | "XXL";
  chestInches: string;
  lengthInches: string;
};

export const HOMEPAGE_SECTION_IDS = [
  "hero",
  "categories",
  "featured",
  "newArrivals",
  "retro",
  "why",
] as const;

export type HomepageSectionId = (typeof HOMEPAGE_SECTION_IDS)[number];

export const HOMEPAGE_SECTION_LABELS: Record<HomepageSectionId, string> = {
  hero: "Hero Campaign Banner",
  categories: "Shop by Category Cards",
  featured: "Featured Jerseys Grid",
  newArrivals: "New Arrivals Grid",
  retro: "Retro Collection Spotlight",
  why: "Why Jersey Valley Section",
};

export type SiteSettingsConfig = {
  branding: {
    logoUrl: string | null;
    brandName: string;
    tagline: string;
    announcementEnabled: boolean;
    announcementText: string;
  };
  theme: {
    accentColor: string;
    surfaceColor: string;
  };
  sections: {
    order: HomepageSectionId[];
    hidden: HomepageSectionId[];
  };
  homepage: {
    heroEyebrow: string;
    heroHeadlineLine1: string;
    heroHeadlineLine2: string;
    heroSubtitle: string;
    heroPrimaryCta: string;
    heroSecondaryCta: string;
    heroImageUrl: string | null;
    featuredTitle: string;
    featuredSubtitle: string;
    newArrivalsTitle: string;
    newArrivalsSubtitle: string;
    collectionsTitle: string;
    collectionsSubtitle: string;
    whyTitle: string;
    whySubtitle: string;
    retroEyebrow: string;
    retroHeadlineLine1: string;
    retroHeadlineLine2: string;
    retroDescription: string;
    retroCtaText: string;
    retroImageUrl: string | null;
  };
  operations: {
    whatsappNumber: string;
    insideSylhetChargeBDT: number;
    outsideSylhetChargeBDT: number;
    bkashNumber: string;
    bkashAccountType: "Personal" | "Merchant" | "Agent";
    nagadNumber: string;
    nagadAccountType: "Personal" | "Merchant" | "Agent";
    sizeGuideRows: SizeGuideRow[];
    sizeGuideFitNote: string;
    freeDeliveryMinQty: number;
    bundle2DiscountBdt: number;
    bundle3DiscountBdt: number;
    defaultPrintCostBdt: number;
    metaPixelId: string;
    metaTestEventCode: string;
  };
};

export const DEFAULT_SIZE_GUIDE_ROWS: readonly SizeGuideRow[] = [
  { size: "S", chestInches: "38", lengthInches: "27" },
  { size: "M", chestInches: "40", lengthInches: "28" },
  { size: "L", chestInches: "42", lengthInches: "29" },
  { size: "XL", chestInches: "44", lengthInches: "30" },
  { size: "XXL", chestInches: "46", lengthInches: "31" },
];

export const DEFAULT_SITE_SETTINGS: SiteSettingsConfig = {
  branding: {
    logoUrl: null,
    brandName: "JERSEY VALLEY",
    tagline: "Official-Grade Football Jerseys in Bangladesh",
    announcementEnabled: false,
    announcementText: "",
  },
  theme: {
    accentColor: "#02EFF0",
    surfaceColor: "#0F282F",
  },
  sections: {
    order: [...HOMEPAGE_SECTION_IDS],
    hidden: [],
  },
  homepage: {
    heroEyebrow: "2025/26 MATCHDAY COLLECTION",
    heroHeadlineLine1: "WEAR YOUR",
    heroHeadlineLine2: "IDENTITY.",
    heroSubtitle:
      "Football jerseys in Bangladesh — club football jerseys, national team jerseys, and retro football kits with Cash on Delivery nationwide.",
    heroPrimaryCta: "EXPLORE COLLECTION",
    heroSecondaryCta: "DISCOVER YOUR JERSEY",
    heroImageUrl: null,
    featuredTitle: "FEATURED JERSEYS",
    featuredSubtitle: "Top picks from the world's biggest clubs. Modern kits, iconic designs.",
    newArrivalsTitle: "FRESH ON THE PITCH",
    newArrivalsSubtitle: "The latest jerseys, just in. Stay ahead of the game.",
    collectionsTitle: "EXPLORE OUR JERSEY COLLECTIONS",
    collectionsSubtitle:
      "Explore club football jerseys, national team jerseys, and retro football jerseys — ready for home delivery across Bangladesh.",
    whyTitle: "BUILT FOR REAL FANS",
    whySubtitle: "Player-grade fabrics, custom name & number printing, and Cash on Delivery across Bangladesh.",
    retroEyebrow: "RETRO COLLECTION",
    retroHeadlineLine1: "LEGENDS",
    retroHeadlineLine2: "NEVER FADE.",
    retroDescription:
      "Iconic jerseys from football's golden eras. Relive the history, wear the legacy.",
    retroCtaText: "EXPLORE RETRO COLLECTION",
    retroImageUrl: "/images/retro-showcase.jpg",
  },
  operations: {
    whatsappNumber: "",
    insideSylhetChargeBDT: 70,
    outsideSylhetChargeBDT: 120,
    bkashNumber: "",
    bkashAccountType: "Personal",
    nagadNumber: "",
    nagadAccountType: "Personal",
    sizeGuideRows: DEFAULT_SIZE_GUIDE_ROWS.map((r) => ({ ...r })),
    sizeGuideFitNote:
      "Athletic stadium fit. If you prefer a looser fit or are between sizes, we recommend sizing up by one size.",
    freeDeliveryMinQty: 2,
    bundle2DiscountBdt: 100,
    bundle3DiscountBdt: 200,
    defaultPrintCostBdt: 80,
    metaPixelId: "",
    metaTestEventCode: "",
  },
};

function cleanText(raw: unknown, fallback: string, maxLen = 240): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim().replace(/[\u0000-\u001F\u007F]/g, "");
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : fallback;
}

function cleanOptionalText(raw: unknown, maxLen = 200): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/[\u0000-\u001F\u007F]/g, "").slice(0, maxLen);
}

/**
 * Normalizes Bangladesh WhatsApp numbers so entering local format (`01701454828`)
 * automatically converts to international `wa.me` format (`8801701454828`).
 */
export function normalizeBangladeshWhatsAppNumber(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 0) return "";
  if (/^01[3-9]\d{8}$/.test(digits)) {
    return `88${digits}`;
  }
  if (/^8801[3-9]\d{8}$/.test(digits)) {
    return digits;
  }
  return digits.slice(0, 20);
}

function cleanSafeImageUrl(raw: unknown, fallback: string | null): string | null {
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/images/") && !trimmed.includes("..")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return fallback;
}

function cleanCharge(raw: unknown, fallback: number): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 2000) return fallback;
  return Math.round(n);
}

function cleanAccountType(
  raw: unknown,
  fallback: "Personal" | "Merchant" | "Agent",
): "Personal" | "Merchant" | "Agent" {
  if (raw === "Merchant" || raw === "Agent" || raw === "Personal") return raw;
  return fallback;
}

function cleanHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  return /^#[0-9A-Fa-f]{6}$/.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

function cleanSectionOrder(raw: unknown): HomepageSectionId[] {
  const validSet = new Set<string>(HOMEPAGE_SECTION_IDS);
  const seen = new Set<HomepageSectionId>();
  const out: HomepageSectionId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string" && validSet.has(item)) {
        const id = item as HomepageSectionId;
        if (!seen.has(id)) {
          seen.add(id);
          out.push(id);
        }
      }
    }
  }
  for (const id of HOMEPAGE_SECTION_IDS) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

function cleanHiddenSections(raw: unknown): HomepageSectionId[] {
  const validSet = new Set<string>(HOMEPAGE_SECTION_IDS);
  const out: HomepageSectionId[] = [];
  if (!Array.isArray(raw)) return out;
  for (const item of raw) {
    if (
      typeof item === "string" &&
      validSet.has(item) &&
      !out.includes(item as HomepageSectionId)
    ) {
      out.push(item as HomepageSectionId);
    }
  }
  return out;
}

/**
 * Deep-merges partial/untrusted JSONB config from `public.site_settings`
 * with `DEFAULT_SITE_SETTINGS` so callers ALWAYS receive a complete, valid
 * `SiteSettingsConfig` even when the database row is empty or missing.
 */
export function mergeSiteSettingsConfig(raw: unknown): SiteSettingsConfig {
  const root =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const b =
    root.branding && typeof root.branding === "object"
      ? (root.branding as Record<string, unknown>)
      : {};
  const t =
    root.theme && typeof root.theme === "object"
      ? (root.theme as Record<string, unknown>)
      : {};
  const s =
    root.sections && typeof root.sections === "object"
      ? (root.sections as Record<string, unknown>)
      : {};
  const h =
    root.homepage && typeof root.homepage === "object"
      ? (root.homepage as Record<string, unknown>)
      : {};
  const o =
    root.operations && typeof root.operations === "object"
      ? (root.operations as Record<string, unknown>)
      : {};

  const rawRows = Array.isArray(o.sizeGuideRows) ? o.sizeGuideRows : null;
  const sizeGuideRows: SizeGuideRow[] = DEFAULT_SIZE_GUIDE_ROWS.map((defRow) => {
    const match = rawRows?.find(
      (r) =>
        r &&
        typeof r === "object" &&
        (r as Record<string, unknown>).size === defRow.size,
    ) as Record<string, unknown> | undefined;
    return {
      size: defRow.size,
      chestInches: cleanText(match?.chestInches, defRow.chestInches, 24),
      lengthInches: cleanText(match?.lengthInches, defRow.lengthInches, 24),
    };
  });

  return {
    branding: {
      logoUrl: cleanSafeImageUrl(b.logoUrl, DEFAULT_SITE_SETTINGS.branding.logoUrl),
      brandName: cleanText(b.brandName, DEFAULT_SITE_SETTINGS.branding.brandName, 48),
      tagline: cleanText(b.tagline, DEFAULT_SITE_SETTINGS.branding.tagline, 140),
      announcementEnabled: b.announcementEnabled === true,
      announcementText: cleanOptionalText(b.announcementText, 180),
    },
    theme: {
      accentColor: cleanHexColor(
        t.accentColor,
        DEFAULT_SITE_SETTINGS.theme.accentColor,
      ),
      surfaceColor: cleanHexColor(
        t.surfaceColor,
        DEFAULT_SITE_SETTINGS.theme.surfaceColor,
      ),
    },
    sections: {
      order: cleanSectionOrder(s.order),
      hidden: cleanHiddenSections(s.hidden),
    },
    homepage: {
      heroEyebrow: cleanText(h.heroEyebrow, DEFAULT_SITE_SETTINGS.homepage.heroEyebrow, 80),
      heroHeadlineLine1: cleanText(
        h.heroHeadlineLine1,
        DEFAULT_SITE_SETTINGS.homepage.heroHeadlineLine1,
        40,
      ),
      heroHeadlineLine2: cleanText(
        h.heroHeadlineLine2,
        DEFAULT_SITE_SETTINGS.homepage.heroHeadlineLine2,
        40,
      ),
      heroSubtitle: cleanText(
        h.heroSubtitle,
        DEFAULT_SITE_SETTINGS.homepage.heroSubtitle,
        240,
      ),
      heroPrimaryCta: cleanText(
        h.heroPrimaryCta,
        DEFAULT_SITE_SETTINGS.homepage.heroPrimaryCta,
        40,
      ),
      heroSecondaryCta: cleanText(
        h.heroSecondaryCta,
        DEFAULT_SITE_SETTINGS.homepage.heroSecondaryCta,
        40,
      ),
      heroImageUrl: cleanSafeImageUrl(
        h.heroImageUrl,
        DEFAULT_SITE_SETTINGS.homepage.heroImageUrl,
      ),
      featuredTitle: cleanText(
        h.featuredTitle,
        DEFAULT_SITE_SETTINGS.homepage.featuredTitle,
        64,
      ),
      featuredSubtitle: cleanText(
        h.featuredSubtitle,
        DEFAULT_SITE_SETTINGS.homepage.featuredSubtitle,
        180,
      ),
      newArrivalsTitle: cleanText(
        h.newArrivalsTitle,
        DEFAULT_SITE_SETTINGS.homepage.newArrivalsTitle,
        64,
      ),
      newArrivalsSubtitle: cleanText(
        h.newArrivalsSubtitle,
        DEFAULT_SITE_SETTINGS.homepage.newArrivalsSubtitle,
        180,
      ),
      collectionsTitle: cleanText(
        h.collectionsTitle,
        DEFAULT_SITE_SETTINGS.homepage.collectionsTitle,
        64,
      ),
      collectionsSubtitle: cleanText(
        h.collectionsSubtitle,
        DEFAULT_SITE_SETTINGS.homepage.collectionsSubtitle,
        200,
      ),
      whyTitle: cleanText(h.whyTitle, DEFAULT_SITE_SETTINGS.homepage.whyTitle, 64),
      whySubtitle: cleanText(
        h.whySubtitle,
        DEFAULT_SITE_SETTINGS.homepage.whySubtitle,
        200,
      ),
      retroEyebrow: cleanText(
        h.retroEyebrow,
        DEFAULT_SITE_SETTINGS.homepage.retroEyebrow,
        60,
      ),
      retroHeadlineLine1: cleanText(
        h.retroHeadlineLine1,
        DEFAULT_SITE_SETTINGS.homepage.retroHeadlineLine1,
        40,
      ),
      retroHeadlineLine2: cleanText(
        h.retroHeadlineLine2,
        DEFAULT_SITE_SETTINGS.homepage.retroHeadlineLine2,
        40,
      ),
      retroDescription: cleanText(
        h.retroDescription,
        DEFAULT_SITE_SETTINGS.homepage.retroDescription,
        240,
      ),
      retroCtaText: cleanText(
        h.retroCtaText,
        DEFAULT_SITE_SETTINGS.homepage.retroCtaText,
        50,
      ),
      retroImageUrl: cleanSafeImageUrl(
        h.retroImageUrl,
        DEFAULT_SITE_SETTINGS.homepage.retroImageUrl,
      ),
    },
    operations: {
      whatsappNumber: normalizeBangladeshWhatsAppNumber(o.whatsappNumber),
      insideSylhetChargeBDT: cleanCharge(
        o.insideSylhetChargeBDT,
        DEFAULT_SITE_SETTINGS.operations.insideSylhetChargeBDT,
      ),
      outsideSylhetChargeBDT: cleanCharge(
        o.outsideSylhetChargeBDT,
        DEFAULT_SITE_SETTINGS.operations.outsideSylhetChargeBDT,
      ),
      bkashNumber: cleanOptionalText(o.bkashNumber, 32),
      bkashAccountType: cleanAccountType(
        o.bkashAccountType,
        DEFAULT_SITE_SETTINGS.operations.bkashAccountType,
      ),
      nagadNumber: cleanOptionalText(o.nagadNumber, 32),
      nagadAccountType: cleanAccountType(
        o.nagadAccountType,
        DEFAULT_SITE_SETTINGS.operations.nagadAccountType,
      ),
      sizeGuideRows,
      sizeGuideFitNote: cleanText(
        o.sizeGuideFitNote,
        DEFAULT_SITE_SETTINGS.operations.sizeGuideFitNote,
        240,
      ),
      freeDeliveryMinQty: cleanCharge(
        o.freeDeliveryMinQty,
        DEFAULT_SITE_SETTINGS.operations.freeDeliveryMinQty,
      ),
      bundle2DiscountBdt: cleanCharge(
        o.bundle2DiscountBdt,
        DEFAULT_SITE_SETTINGS.operations.bundle2DiscountBdt,
      ),
      bundle3DiscountBdt: cleanCharge(
        o.bundle3DiscountBdt,
        DEFAULT_SITE_SETTINGS.operations.bundle3DiscountBdt,
      ),
      defaultPrintCostBdt: cleanCharge(
        o.defaultPrintCostBdt,
        DEFAULT_SITE_SETTINGS.operations.defaultPrintCostBdt,
      ),
      metaPixelId:
        typeof o.metaPixelId === "string"
          ? o.metaPixelId.replace(/\D/g, "").slice(0, 25)
          : "",
      metaTestEventCode: cleanOptionalText(o.metaTestEventCode, 64),
    },
  };
}
