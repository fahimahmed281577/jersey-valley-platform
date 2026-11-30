"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import {
  DEFAULT_SITE_SETTINGS,
  HOMEPAGE_SECTION_LABELS,
  type HomepageSectionId,
  type SiteSettingsConfig,
  type SizeGuideRow,
} from "@/lib/site-settings-defaults";

type StatusRow = {
  label: string;
  description: string;
  value: string;
  tone: "success" | "danger" | "neutral" | "warning" | "storm" | "cyan";
};

type MediaAsset = {
  path: string;
  folder: string;
  name: string;
  url: string;
  createdAt: string | null;
  sizeBytes: number | null;
};

type AdminSiteSettingsEditorProps = {
  initialConfig: SiteSettingsConfig;
  writesEnabled: boolean;
  systemStatusRows: StatusRow[];
  updatedAt: string | null;
};

type EditorTab = "branding" | "homepage" | "media" | "operations" | "system";

const ACCOUNT_TYPES = ["Personal", "Merchant", "Agent"] as const;

export function AdminSiteSettingsEditor({
  initialConfig,
  writesEnabled,
  systemStatusRows,
  updatedAt,
}: AdminSiteSettingsEditorProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<EditorTab>("branding");
  const [config, setConfig] = useState<SiteSettingsConfig>(initialConfig);
  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isRefreshing, startTransition] = useTransition();

  // Media Library state (Supabase Storage `site-assets`)
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaLoaded, setMediaLoaded] = useState(false);

  const loadMediaLibrary = useCallback(async () => {
    setMediaLoading(true);
    try {
      const res = await fetch("/api/admin/site-assets", {
        method: "GET",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        assets?: MediaAsset[];
      };
      if (res.ok && json.ok && Array.isArray(json.assets)) {
        setMediaAssets(json.assets);
      }
    } finally {
      setMediaLoading(false);
      setMediaLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "media" && !mediaLoaded) {
      void loadMediaLibrary();
    }
  }, [activeTab, mediaLoaded, loadMediaLibrary]);

  async function handleAssetUpload(
    slot: "logo" | "hero" | "retro" | "asset",
    file: File | null,
  ) {
    if (!file || !writesEnabled) return;
    setError(null);
    setSuccess(null);
    setUploadingSlot(slot);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("slot", slot);

      const res = await fetch("/api/admin/site-assets", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        url?: string;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.url) {
        setError(
          json.error ??
            "Asset upload failed. Ensure the site-assets bucket is migrated.",
        );
        return;
      }

      if (slot === "logo") {
        setConfig((prev) => ({
          ...prev,
          branding: { ...prev.branding, logoUrl: json.url! },
        }));
      } else if (slot === "hero") {
        setConfig((prev) => ({
          ...prev,
          homepage: { ...prev.homepage, heroImageUrl: json.url! },
        }));
      } else if (slot === "retro") {
        setConfig((prev) => ({
          ...prev,
          homepage: { ...prev.homepage, retroImageUrl: json.url! },
        }));
      }

      if (mediaLoaded) {
        void loadMediaLibrary();
      }

      setSuccess(
        slot === "asset"
          ? "Image uploaded to Supabase Storage Media Library."
          : "Image uploaded to Supabase Storage. Click Save & Publish Changes to apply live.",
      );
    } catch {
      setError("Network error while uploading image.");
    } finally {
      setUploadingSlot(null);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!writesEnabled) return;
    setError(null);
    setSuccess(null);
    setSaving(true);

    try {
      const res = await fetch("/api/admin/site-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: SiteSettingsConfig;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        setError(json.error ?? "Failed to save storefront settings.");
        return;
      }

      if (json.config) {
        setConfig(json.config);
      }
      setSuccess("Storefront settings saved and published live.");
      startTransition(() => {
        router.refresh();
      });
    } catch {
      setError("Network error while saving storefront settings.");
    } finally {
      setSaving(false);
    }
  }

  function handleResetToDefaults() {
    setConfig(DEFAULT_SITE_SETTINGS);
    setError(null);
    setSuccess(
      "Loaded built-in Jersey Valley defaults. Click Save & Publish Changes to apply.",
    );
  }

  function moveSection(index: number, direction: -1 | 1) {
    setConfig((prev) => {
      const next = [...prev.sections.order];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return {
        ...prev,
        sections: { ...prev.sections, order: next },
      };
    });
  }

  function toggleSectionVisibility(id: HomepageSectionId) {
    setConfig((prev) => {
      const isHidden = prev.sections.hidden.includes(id);
      const nextHidden = isHidden
        ? prev.sections.hidden.filter((item) => item !== id)
        : [...prev.sections.hidden, id];
      return {
        ...prev,
        sections: { ...prev.sections, hidden: nextHidden },
      };
    });
  }

  function updateSizeRow(
    size: SizeGuideRow["size"],
    field: "chestInches" | "lengthInches",
    value: string,
  ) {
    setConfig((prev) => ({
      ...prev,
      operations: {
        ...prev.operations,
        sizeGuideRows: prev.operations.sizeGuideRows.map((row) =>
          row.size === size ? { ...row, [field]: value } : row,
        ),
      },
    }));
  }

  const tabs: { id: EditorTab; label: string }[] = [
    { id: "branding", label: "Branding & Theme" },
    { id: "homepage", label: "Homepage & Sections" },
    { id: "media", label: "Media Library" },
    { id: "operations", label: "Operations & Payments" },
    { id: "system", label: "System Status" },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 rounded-lg border border-line/50 bg-paper p-6 sm:flex-row sm:items-start sm:p-7">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text">
            SPS-CMS Visual Studio · Supabase Backed
          </p>
          <h1 className="mt-1.5 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
            Storefront Settings
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            WordPress-style visual CMS for Jersey Valley: customize brand logo,
            theme colors, homepage sections &amp; ordering, Media Library
            assets, WhatsApp support, bKash/Nagad payments, and size guide
            measurements — published live with instant revalidation.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <a
              href="/?cms=edit"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-storm px-3.5 text-xs font-bold uppercase tracking-[0.06em] text-cyan transition-colors hover:bg-ink-soft"
            >
              <span>Open Live Visual Editor</span>
              <span aria-hidden="true">↗</span>
            </a>
            <a
              href="/api/admin/cms/backup"
              download="jersey-valley-cms-backup.json"
              className="inline-flex h-9 items-center justify-center rounded-md border border-line-strong bg-white px-3.5 text-xs font-semibold uppercase tracking-[0.05em] text-ink transition-colors hover:border-storm"
            >
              Export JSON Backup
            </a>
            <button
              type="button"
              onClick={handleResetToDefaults}
              disabled={!writesEnabled}
              className="inline-flex h-9 items-center justify-center rounded-md border border-line/60 bg-bone px-3.5 text-xs font-semibold uppercase tracking-[0.05em] text-muted transition-colors hover:text-ink disabled:opacity-50"
            >
              Reset to Defaults
            </button>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
          <AdminStatusBadge
            label={writesEnabled ? "CMS Writes Enabled" : "Read-Only Mode"}
            tone={writesEnabled ? "cyan" : "storm"}
          />
          {updatedAt ? (
            <span className="text-2xs text-muted">
              Last published: {new Date(updatedAt).toLocaleString()}
            </span>
          ) : null}
        </div>
      </header>

      {/* Tab Bar */}
      <div
        role="tablist"
        aria-label="Storefront settings sections"
        className="flex flex-wrap gap-2 border-b border-line/50 pb-3"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveTab(tab.id);
                setError(null);
              }}
              className={`rounded-md px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text ${
                active
                  ? "bg-storm text-cyan"
                  : "border border-line/60 bg-paper text-ink-soft hover:border-storm hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Feedback Banners */}
      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm font-medium text-danger"
        >
          {error}
        </div>
      ) : null}
      {success ? (
        <div
          role="status"
          className="rounded-lg border border-success/40 bg-success/10 px-4 py-3 text-sm font-medium text-success"
        >
          {success}
        </div>
      ) : null}

      {/* CMS Form Tabs */}
      {activeTab !== "system" ? (
        <form onSubmit={handleSave} className="flex flex-col gap-6">
          {activeTab === "branding" ? (
            <section className="flex flex-col gap-5 rounded-lg border border-line/50 bg-paper p-6">
              <div>
                <h2 className="font-display text-xl uppercase tracking-tight text-ink">
                  Branding, Header &amp; Theme Tokens
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Upload a custom logo (PNG, WebP, or JPG up to 3 MB), toggle
                  the announcement banner, or customize storefront accent &amp;
                  surface colors.
                </p>
              </div>

              {/* Logo Upload & Preview */}
              <div className="flex flex-col gap-4 rounded-md border border-line/50 bg-bone/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line/50 bg-storm px-2">
                    {config.branding.logoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={config.branding.logoUrl}
                        alt="Custom storefront logo preview"
                        className="max-h-10 max-w-full object-contain"
                      />
                    ) : (
                      <span className="font-display text-xs uppercase tracking-wider text-cyan">
                        DEFAULT JV
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">
                      Storefront Logo
                    </p>
                    <p className="text-xs text-muted">
                      {config.branding.logoUrl
                        ? "Custom uploaded logo active"
                        : "Using built-in Jersey Valley vector emblem"}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label
                    className={`inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-line-strong bg-white px-3.5 text-xs font-semibold uppercase tracking-wide text-ink transition-colors hover:border-storm ${
                      !writesEnabled || uploadingSlot === "logo"
                        ? "pointer-events-none opacity-50"
                        : ""
                    }`}
                  >
                    <span>
                      {uploadingSlot === "logo" ? "Uploading..." : "Upload Logo"}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={!writesEnabled || uploadingSlot !== null}
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        void handleAssetUpload("logo", file);
                        e.target.value = "";
                      }}
                      className="sr-only"
                    />
                  </label>

                  {config.branding.logoUrl ? (
                    <button
                      type="button"
                      disabled={!writesEnabled}
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          branding: { ...prev.branding, logoUrl: null },
                        }))
                      }
                      className="inline-flex h-9 items-center justify-center rounded-md border border-line/60 bg-bone px-3 text-xs font-semibold text-muted transition-colors hover:text-ink disabled:opacity-50"
                    >
                      Reset to Default
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Brand Name
                  <input
                    type="text"
                    maxLength={48}
                    value={config.branding.brandName}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        branding: { ...prev.branding, brandName: e.target.value },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Brand Tagline
                  <input
                    type="text"
                    maxLength={140}
                    value={config.branding.tagline}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        branding: { ...prev.branding, tagline: e.target.value },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>
              </div>

              {/* Theme Color Tokens */}
              <div className="grid grid-cols-1 gap-4 rounded-md border border-line/50 bg-bone/30 p-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Primary Accent Color (Default #02EFF0)
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={config.theme.accentColor}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          theme: {
                            ...prev.theme,
                            accentColor: e.target.value.toUpperCase(),
                          },
                        }))
                      }
                      className="h-10 w-12 cursor-pointer rounded border border-line-strong bg-white p-1"
                    />
                    <input
                      type="text"
                      maxLength={7}
                      value={config.theme.accentColor}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          theme: { ...prev.theme, accentColor: e.target.value },
                        }))
                      }
                      className="h-10 flex-1 rounded-md border border-line-strong bg-white px-3 font-mono text-sm text-ink focus:border-storm focus:outline-none"
                    />
                  </div>
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Primary Dark Surface (Default #0F282F)
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={config.theme.surfaceColor}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          theme: {
                            ...prev.theme,
                            surfaceColor: e.target.value.toUpperCase(),
                          },
                        }))
                      }
                      className="h-10 w-12 cursor-pointer rounded border border-line-strong bg-white p-1"
                    />
                    <input
                      type="text"
                      maxLength={7}
                      value={config.theme.surfaceColor}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          theme: { ...prev.theme, surfaceColor: e.target.value },
                        }))
                      }
                      className="h-10 flex-1 rounded-md border border-line-strong bg-white px-3 font-mono text-sm text-ink focus:border-storm focus:outline-none"
                    />
                  </div>
                </label>
              </div>

              {/* Announcement Bar */}
              <div className="rounded-md border border-line/50 bg-bone/30 p-4">
                <label className="flex items-center gap-2.5 text-sm font-semibold text-ink">
                  <input
                    type="checkbox"
                    checked={config.branding.announcementEnabled}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        branding: {
                          ...prev.branding,
                          announcementEnabled: e.target.checked,
                        },
                      }))
                    }
                    className="h-4 w-4 rounded border-line-strong accent-storm"
                  />
                  Show Top Announcement Banner above Header
                </label>
                <div className="mt-3">
                  <input
                    type="text"
                    maxLength={180}
                    placeholder="e.g. 2025/26 Matchday Drop Live — Cash on Delivery Nationwide!"
                    value={config.branding.announcementText}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        branding: {
                          ...prev.branding,
                          announcementText: e.target.value,
                        },
                      }))
                    }
                    className="h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
                  />
                </div>
              </div>
            </section>
          ) : null}

          {activeTab === "homepage" ? (
            <section className="flex flex-col gap-6 rounded-lg border border-line/50 bg-paper p-6">
              {/* WordPress-style Homepage Section Builder */}
              <div className="rounded-md border border-line/50 bg-bone/35 p-4">
                <h2 className="font-display text-lg uppercase tracking-tight text-ink">
                  Homepage Section Builder (Order &amp; Visibility)
                </h2>
                <p className="mt-0.5 text-xs text-muted">
                  Reorder homepage sections or toggle visibility on/off without
                  touching code.
                </p>
                <ul className="mt-3 divide-y divide-line/35 rounded-md border border-line/50 bg-white">
                  {config.sections.order.map((sectionId, idx) => {
                    const isHidden = config.sections.hidden.includes(sectionId);
                    return (
                      <li
                        key={sectionId}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                      >
                        <div className="flex items-center gap-3">
                          <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-bone text-xs font-bold text-ink">
                            {idx + 1}
                          </span>
                          <span
                            className={`text-sm font-semibold ${
                              isHidden ? "text-muted line-through" : "text-ink"
                            }`}
                          >
                            {HOMEPAGE_SECTION_LABELS[sectionId]}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveSection(idx, -1)}
                            aria-label={`Move ${HOMEPAGE_SECTION_LABELS[sectionId]} up`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded border border-line-strong bg-white text-xs font-bold text-ink hover:border-storm disabled:opacity-40"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={idx === config.sections.order.length - 1}
                            onClick={() => moveSection(idx, 1)}
                            aria-label={`Move ${HOMEPAGE_SECTION_LABELS[sectionId]} down`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded border border-line-strong bg-white text-xs font-bold text-ink hover:border-storm disabled:opacity-40"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleSectionVisibility(sectionId)}
                            className={`inline-flex h-8 items-center justify-center rounded px-3 text-xs font-semibold uppercase tracking-wide ${
                              isHidden
                                ? "border border-line/60 bg-bone text-muted"
                                : "bg-storm text-cyan"
                            }`}
                          >
                            {isHidden ? "Hidden" : "Visible"}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div>
                <h2 className="font-display text-xl uppercase tracking-tight text-ink">
                  Hero &amp; Retro Spotlight Copy &amp; Visuals
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Edit headlines, descriptions, CTAs, and upload custom hero or
                  retro showcase banners.
                </p>
              </div>

              {/* Hero Fields */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Hero Eyebrow
                  <input
                    type="text"
                    maxLength={80}
                    value={config.homepage.heroEyebrow}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: { ...prev.homepage, heroEyebrow: e.target.value },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <div className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  <span>Hero Banner Override (Optional)</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      className={`inline-flex h-10 cursor-pointer items-center justify-center rounded-md border border-line-strong bg-white px-3.5 text-xs font-semibold uppercase tracking-wide text-ink hover:border-storm ${
                        !writesEnabled || uploadingSlot === "hero"
                          ? "pointer-events-none opacity-50"
                          : ""
                      }`}
                    >
                      <span>
                        {uploadingSlot === "hero"
                          ? "Uploading..."
                          : "Upload Hero Image"}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={!writesEnabled || uploadingSlot !== null}
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          void handleAssetUpload("hero", file);
                          e.target.value = "";
                        }}
                        className="sr-only"
                      />
                    </label>
                    {config.homepage.heroImageUrl ? (
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            homepage: { ...prev.homepage, heroImageUrl: null },
                          }))
                        }
                        className="h-10 rounded-md border border-line/60 bg-bone px-3 text-xs font-semibold text-muted hover:text-ink"
                      >
                        Reset Default
                      </button>
                    ) : null}
                  </div>
                </div>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Hero Headline Line 1
                  <input
                    type="text"
                    maxLength={40}
                    value={config.homepage.heroHeadlineLine1}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: {
                          ...prev.homepage,
                          heroHeadlineLine1: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Hero Headline Line 2 (Accent)
                  <input
                    type="text"
                    maxLength={40}
                    value={config.homepage.heroHeadlineLine2}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: {
                          ...prev.homepage,
                          heroHeadlineLine2: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft sm:col-span-2">
                  Hero Subtitle
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={config.homepage.heroSubtitle}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: { ...prev.homepage, heroSubtitle: e.target.value },
                      }))
                    }
                    className="rounded-md border border-line-strong bg-white p-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Hero Primary CTA
                  <input
                    type="text"
                    maxLength={40}
                    value={config.homepage.heroPrimaryCta}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: {
                          ...prev.homepage,
                          heroPrimaryCta: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Hero Secondary CTA
                  <input
                    type="text"
                    maxLength={40}
                    value={config.homepage.heroSecondaryCta}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: {
                          ...prev.homepage,
                          heroSecondaryCta: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>
              </div>

              <hr className="border-line/40" />

              {/* Retro Spotlight Fields */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Retro Eyebrow
                  <input
                    type="text"
                    maxLength={60}
                    value={config.homepage.retroEyebrow}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: {
                          ...prev.homepage,
                          retroEyebrow: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <div className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  <span>Retro Spotlight Image</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      className={`inline-flex h-10 cursor-pointer items-center justify-center rounded-md border border-line-strong bg-white px-3.5 text-xs font-semibold uppercase tracking-wide text-ink hover:border-storm ${
                        !writesEnabled || uploadingSlot === "retro"
                          ? "pointer-events-none opacity-50"
                          : ""
                      }`}
                    >
                      <span>
                        {uploadingSlot === "retro"
                          ? "Uploading..."
                          : "Upload Retro Image"}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={!writesEnabled || uploadingSlot !== null}
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          void handleAssetUpload("retro", file);
                          e.target.value = "";
                        }}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          homepage: {
                            ...prev.homepage,
                            retroImageUrl: "/images/retro-showcase.jpg",
                          },
                        }))
                      }
                      className="h-10 rounded-md border border-line/60 bg-bone px-3 text-xs font-semibold text-muted hover:text-ink"
                    >
                      Reset Default
                    </button>
                  </div>
                </div>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Retro Headline Line 1
                  <input
                    type="text"
                    maxLength={40}
                    value={config.homepage.retroHeadlineLine1}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: {
                          ...prev.homepage,
                          retroHeadlineLine1: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Retro Headline Line 2
                  <input
                    type="text"
                    maxLength={40}
                    value={config.homepage.retroHeadlineLine2}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: {
                          ...prev.homepage,
                          retroHeadlineLine2: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft sm:col-span-2">
                  Retro Description
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={config.homepage.retroDescription}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: {
                          ...prev.homepage,
                          retroDescription: e.target.value,
                        },
                      }))
                    }
                    className="rounded-md border border-line-strong bg-white p-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Retro CTA Label
                  <input
                    type="text"
                    maxLength={50}
                    value={config.homepage.retroCtaText}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        homepage: {
                          ...prev.homepage,
                          retroCtaText: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>
              </div>
            </section>
          ) : null}

          {activeTab === "media" ? (
            <section className="flex flex-col gap-5 rounded-lg border border-line/50 bg-paper p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl uppercase tracking-tight text-ink">
                    Supabase Storage Media Library (`site-assets`)
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    Upload JPG, PNG, or WebP images (up to 3 MB, SVG disallowed)
                    and apply them to your Logo, Hero Banner, or Retro Spotlight
                    in one click.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label
                    className={`inline-flex h-9 cursor-pointer items-center justify-center rounded-md bg-cyan px-4 text-xs font-bold uppercase tracking-wide text-storm hover:brightness-95 ${
                      !writesEnabled || uploadingSlot === "asset"
                        ? "pointer-events-none opacity-50"
                        : ""
                    }`}
                  >
                    <span>
                      {uploadingSlot === "asset"
                        ? "Uploading..."
                        : "+ Upload Image"}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={!writesEnabled || uploadingSlot !== null}
                      onChange={(e) => {
                        void handleAssetUpload("asset", e.target.files?.[0] ?? null);
                        e.target.value = "";
                      }}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void loadMediaLibrary()}
                    disabled={mediaLoading}
                    className="inline-flex h-9 items-center justify-center rounded-md border border-line-strong bg-white px-3 text-xs font-semibold text-ink hover:border-storm"
                  >
                    {mediaLoading ? "Loading..." : "Refresh"}
                  </button>
                </div>
              </div>

              {mediaLoading && !mediaLoaded ? (
                <p className="py-8 text-center text-sm text-muted">
                  Loading uploaded assets from Supabase Storage...
                </p>
              ) : mediaAssets.length === 0 ? (
                <div className="rounded-md border border-dashed border-line-strong bg-bone/35 p-8 text-center">
                  <p className="text-sm font-semibold text-ink">
                    No uploaded CMS images yet
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Click &ldquo;+ Upload Image&rdquo; above to add banners or
                    logos to Supabase Storage.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {mediaAssets.map((asset) => (
                    <div
                      key={asset.path}
                      className="flex flex-col overflow-hidden rounded-lg border border-line/50 bg-white"
                    >
                      <div className="relative h-36 w-full bg-storm">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={asset.url}
                          alt={asset.name}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="flex flex-col gap-2 p-3">
                        <p className="truncate text-xs font-semibold text-ink">
                          {asset.folder}/{asset.name}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setConfig((prev) => ({
                                ...prev,
                                branding: { ...prev.branding, logoUrl: asset.url },
                              }));
                              setSuccess("Applied as Logo. Click Save & Publish Changes.");
                            }}
                            className="rounded border border-line-strong px-2 py-1 text-[11px] font-semibold text-ink hover:border-storm"
                          >
                            Use as Logo
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfig((prev) => ({
                                ...prev,
                                homepage: {
                                  ...prev.homepage,
                                  heroImageUrl: asset.url,
                                },
                              }));
                              setSuccess("Applied as Hero Banner. Click Save & Publish Changes.");
                            }}
                            className="rounded border border-line-strong px-2 py-1 text-[11px] font-semibold text-ink hover:border-storm"
                          >
                            Use as Hero
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfig((prev) => ({
                                ...prev,
                                homepage: {
                                  ...prev.homepage,
                                  retroImageUrl: asset.url,
                                },
                              }));
                              setSuccess("Applied as Retro Image. Click Save & Publish Changes.");
                            }}
                            className="rounded border border-line-strong px-2 py-1 text-[11px] font-semibold text-ink hover:border-storm"
                          >
                            Use as Retro
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {activeTab === "operations" ? (
            <section className="flex flex-col gap-6 rounded-lg border border-line/50 bg-paper p-6">
              <div>
                <h2 className="font-display text-xl uppercase tracking-tight text-ink">
                  Support, Payments &amp; Size Guide
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Leave WhatsApp or bKash/Nagad blank to inherit your deployment
                  environment defaults.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  WhatsApp Number (017... or 880...)
                  <input
                    type="text"
                    maxLength={24}
                    placeholder="01701454828"
                    value={config.operations.whatsappNumber}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        operations: {
                          ...prev.operations,
                          whatsappNumber: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Inside Sylhet Charge (BDT)
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    value={config.operations.insideSylhetChargeBDT}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        operations: {
                          ...prev.operations,
                          insideSylhetChargeBDT: Number(e.target.value) || 0,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Outside Sylhet Charge (BDT)
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    value={config.operations.outsideSylhetChargeBDT}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        operations: {
                          ...prev.operations,
                          outsideSylhetChargeBDT: Number(e.target.value) || 0,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-3 rounded-md border border-line/50 bg-bone/30 p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-ink">
                    bKash Manual MFS
                  </p>
                  <input
                    type="text"
                    maxLength={32}
                    placeholder="01XXXXXXXXX"
                    value={config.operations.bkashNumber}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        operations: {
                          ...prev.operations,
                          bkashNumber: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
                  />
                  <select
                    value={config.operations.bkashAccountType}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        operations: {
                          ...prev.operations,
                          bkashAccountType: e.target.value as
                            | "Personal"
                            | "Merchant"
                            | "Agent",
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
                  >
                    {ACCOUNT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-3 rounded-md border border-line/50 bg-bone/30 p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-ink">
                    Nagad Manual MFS
                  </p>
                  <input
                    type="text"
                    maxLength={32}
                    placeholder="01XXXXXXXXX"
                    value={config.operations.nagadNumber}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        operations: {
                          ...prev.operations,
                          nagadNumber: e.target.value,
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
                  />
                  <select
                    value={config.operations.nagadAccountType}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        operations: {
                          ...prev.operations,
                          nagadAccountType: e.target.value as
                            | "Personal"
                            | "Merchant"
                            | "Agent",
                        },
                      }))
                    }
                    className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
                  >
                    {ACCOUNT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Promotions & Profit Defaults */}
              <div className="rounded-md border border-line/50 bg-bone/35 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-ink">
                  Promotions &amp; Profit Defaults
                </p>
                <p className="mt-1 text-xs text-muted">
                  Configure cart bundle discounts, free delivery threshold (set 0 to disable), and custom back-print cost for Net Profit analytics.
                </p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
                    <span>Free Delivery Min Qty</span>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={config.operations.freeDeliveryMinQty}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          operations: {
                            ...prev.operations,
                            freeDeliveryMinQty: Math.max(0, Number(e.target.value) || 0),
                          },
                        }))
                      }
                      className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
                    <span>2+ Jerseys Bundle Off (৳)</span>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      value={config.operations.bundle2DiscountBdt}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          operations: {
                            ...prev.operations,
                            bundle2DiscountBdt: Math.max(0, Number(e.target.value) || 0),
                          },
                        }))
                      }
                      className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
                    <span>3+ Jerseys Bundle Off (৳)</span>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      value={config.operations.bundle3DiscountBdt}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          operations: {
                            ...prev.operations,
                            bundle3DiscountBdt: Math.max(0, Number(e.target.value) || 0),
                          },
                        }))
                      }
                      className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
                    <span>Default Print Cost (৳)</span>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      value={config.operations.defaultPrintCostBdt}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          operations: {
                            ...prev.operations,
                            defaultPrintCostBdt: Math.max(0, Number(e.target.value) || 0),
                          },
                        }))
                      }
                      className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
                    />
                  </label>
                </div>

                {/* Meta Pixel & CAPI Marketing Tracking */}
                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-line/35 pt-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
                    <span>Meta Pixel ID (Digits only, optional)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={config.operations.metaPixelId}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          operations: {
                            ...prev.operations,
                            metaPixelId: e.target.value.replace(/\D/g, "").slice(0, 25),
                          },
                        }))
                      }
                      placeholder="e.g. 123456789012345"
                      className="h-10 rounded-md border border-line-strong bg-white px-3 font-mono text-sm text-ink focus:border-storm focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
                    <span>Meta CAPI Test Event Code (Optional)</span>
                    <input
                      type="text"
                      value={config.operations.metaTestEventCode}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          operations: {
                            ...prev.operations,
                            metaTestEventCode: e.target.value.trim().slice(0, 64),
                          },
                        }))
                      }
                      placeholder="e.g. TEST12345 (leave blank in prod)"
                      className="h-10 rounded-md border border-line-strong bg-white px-3 font-mono text-sm text-ink focus:border-storm focus:outline-none"
                    />
                  </label>
                </div>
                <p className="mt-1.5 text-[11px] text-muted">
                  Server-side CAPI requires <code>META_CAPI_ACCESS_TOKEN</code> in Vercel Environment Variables (never stored in database).
                </p>
              </div>

              {/* Size Guide Editor */}
              <div className="flex flex-col gap-3">
                <p className="text-xs font-bold uppercase tracking-wide text-ink">
                  Size Guide Measurements (Inches)
                </p>
                <div className="overflow-x-auto rounded-md border border-line/50">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-bone/60 text-2xs uppercase tracking-wider text-muted">
                      <tr>
                        <th className="px-4 py-2.5">Size</th>
                        <th className="px-4 py-2.5">Chest (in)</th>
                        <th className="px-4 py-2.5">Length (in)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/35">
                      {config.operations.sizeGuideRows.map((row) => (
                        <tr key={row.size}>
                          <td className="px-4 py-2 font-semibold text-ink">
                            {row.size}
                          </td>
                          <td className="px-4 py-2">
                            <input
                              type="text"
                              maxLength={24}
                              aria-label={`${row.size} chest inches`}
                              value={row.chestInches}
                              onChange={(e) =>
                                updateSizeRow(
                                  row.size,
                                  "chestInches",
                                  e.target.value,
                                )
                              }
                              className="h-9 w-24 rounded border border-line-strong bg-white px-2.5 text-sm text-ink focus:border-storm focus:outline-none"
                            />
                          </td>
                          <td className="px-4 py-2">
                            <input
                              type="text"
                              maxLength={24}
                              aria-label={`${row.size} length inches`}
                              value={row.lengthInches}
                              onChange={(e) =>
                                updateSizeRow(
                                  row.size,
                                  "lengthInches",
                                  e.target.value,
                                )
                              }
                              className="h-9 w-24 rounded border border-line-strong bg-white px-2.5 text-sm text-ink focus:border-storm focus:outline-none"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <label className="mt-2 flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Size Guide Fit Note
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={config.operations.sizeGuideFitNote}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        operations: {
                          ...prev.operations,
                          sizeGuideFitNote: e.target.value,
                        },
                      }))
                    }
                    className="rounded-md border border-line-strong bg-white p-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                  />
                </label>
              </div>
            </section>
          ) : null}

          {/* Sticky Save Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line/50 bg-paper px-6 py-4">
            <p className="text-xs text-muted">
              {writesEnabled
                ? "Changes are validated server-side and immediately revalidated across the live storefront."
                : "Enable ADMIN_WRITES_ENABLED=true to publish storefront CMS updates."}
            </p>
            <button
              type="submit"
              disabled={!writesEnabled || saving || isRefreshing}
              className="inline-flex h-10 items-center justify-center rounded-md bg-cyan px-5 text-xs font-bold uppercase tracking-[0.06em] text-storm transition-all hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "Publishing..." : "Save & Publish Changes"}
            </button>
          </div>
        </form>
      ) : (
        <section
          aria-label="Operational configuration status"
          className="overflow-hidden rounded-lg border border-line/50 bg-paper"
        >
          <dl className="divide-y divide-line/35">
            {systemStatusRows.map((row) => (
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
      )}
    </div>
  );
}
