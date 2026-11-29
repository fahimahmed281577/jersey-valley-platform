import "server-only";

import {
  DEFAULT_SITE_SETTINGS,
  mergeSiteSettingsConfig,
  type SiteSettingsConfig,
} from "@/lib/site-settings-defaults";
import {
  isSupabaseConfigured,
  logSupabaseDiagnostic,
  supabaseRestRequest,
} from "@/lib/supabase/server";

type RawSiteSettingsRow = {
  id: unknown;
  config: unknown;
  updated_at?: unknown;
  updated_by?: unknown;
};

/**
 * Fetches live storefront CMS settings from `public.site_settings` (`id = 'default'`).
 * Gracefully falls back to `DEFAULT_SITE_SETTINGS` whenever Supabase is
 * unconfigured, offline, or the table/row is not yet created — guaranteeing
 * zero regressions in Demo Mode, local dev, and all QA suites.
 */
export async function fetchSiteSettings(): Promise<SiteSettingsConfig> {
  if (!isSupabaseConfigured()) {
    return DEFAULT_SITE_SETTINGS;
  }

  try {
    const res = await supabaseRestRequest<RawSiteSettingsRow[]>(
      "site_settings?id=eq.default&select=id,config,updated_at,updated_by&limit=1",
      { quietMissingTable: true },
    );

    if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
      return DEFAULT_SITE_SETTINGS;
    }

    return mergeSiteSettingsConfig(res.data[0].config);
  } catch {
    return DEFAULT_SITE_SETTINGS;
  }
}

/**
 * Upserts sanitized storefront CMS settings into `public.site_settings`.
 */
export async function saveSiteSettings(
  rawConfig: unknown,
  updatedBy: string,
): Promise<
  | { ok: true; config: SiteSettingsConfig }
  | { ok: false; error: string; status: number }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED", status: 503 };
  }

  const sanitized = mergeSiteSettingsConfig(rawConfig);

  const res = await supabaseRestRequest<RawSiteSettingsRow[]>(
    "site_settings?on_conflict=id&select=id,config,updated_at,updated_by",
    {
      method: "POST",
      headers: {
        Prefer: "resolution=merge-duplicates,return=representation",
      },
      body: JSON.stringify([
        {
          id: "default",
          config: sanitized,
          updated_at: new Date().toISOString(),
          updated_by: updatedBy.slice(0, 120),
        },
      ]),
    },
  );

  if (res.error) {
    logSupabaseDiagnostic("admin-site-settings-save", {
      status: res.status,
      postgrestCode: res.postgrestCode,
      message: res.error,
    });
    if (res.postgrestCode === "PGRST205") {
      return {
        ok: false,
        error:
          "Database table public.site_settings is missing. Run the Phase 5 SQL migration in Supabase SQL Editor and click Save again.",
        status: 503,
      };
    }
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE", status: 502 };
  }

  return { ok: true, config: sanitized };
}
