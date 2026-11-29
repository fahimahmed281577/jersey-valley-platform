"use client";

import { createContext, useContext } from "react";
import {
  DEFAULT_SITE_SETTINGS,
  type SiteSettingsConfig,
} from "@/lib/site-settings-defaults";

const SiteSettingsContext = createContext<SiteSettingsConfig>(
  DEFAULT_SITE_SETTINGS,
);

export function SiteSettingsProvider({
  settings,
  children,
}: {
  settings: SiteSettingsConfig;
  children: React.ReactNode;
}) {
  return (
    <SiteSettingsContext.Provider value={settings}>
      {children}
    </SiteSettingsContext.Provider>
  );
}

/**
 * Returns live storefront CMS settings provided by `SiteSettingsProvider`,
 * gracefully falling back to `DEFAULT_SITE_SETTINGS` if rendered standalone.
 */
export function useSiteSettings(): SiteSettingsConfig {
  return useContext(SiteSettingsContext);
}
