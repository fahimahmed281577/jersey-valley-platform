"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";
import type { SiteSettingsConfig } from "@/lib/site-settings-defaults";

type InspectorState = {
  element: HTMLElement;
  key: string;
  type: "text" | "image";
  value: string;
  label: string;
};

type SpsLiveEditorOverlayProps = {
  canEditCms?: boolean;
};

function setNestedConfigValue(
  prev: SiteSettingsConfig,
  dottedKey: string,
  value: string,
): SiteSettingsConfig {
  const [group, field] = dottedKey.split(".");
  if (group === "branding" && field) {
    return {
      ...prev,
      branding: {
        ...prev.branding,
        [field]: value,
      },
    };
  }
  if (group === "homepage" && field) {
    return {
      ...prev,
      homepage: {
        ...prev.homepage,
        [field]: value,
      },
    };
  }
  return prev;
}

/**
 * SPS-CMS Engine A — In-Context Visual Live Editor Overlay.
 * ---------------------------------------------------------------------------
 * Rendered ONLY when the server verifies an active Admin session holding
 * `cms:manage`. Never renders for public visitors.
 * - Floating bottom dock (zero navbar overlap)
 * - Click any `[data-sps-key]` text or image to edit inline without navigating
 * - Direct image upload via `/api/admin/site-assets` (Supabase Storage)
 * - Instant publish via `PUT /api/admin/site-settings` (Supabase PostgreSQL)
 */
export function SpsLiveEditorOverlay({
  canEditCms: initialCanEditCms,
}: SpsLiveEditorOverlayProps) {
  const router = useRouter();
  const initialSettings = useSiteSettings();
  const [canEditCms, setCanEditCms] = useState(Boolean(initialCanEditCms));
  const [draft, setDraft] = useState<SiteSettingsConfig>(initialSettings);
  const [isEditing, setIsEditing] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [inspector, setInspector] = useState<InspectorState | null>(null);

  // Resolve CMS edit capability asynchronously on the client when not provided
  // by SSR, keeping the storefront RootLayout free of `cookies()` dynamic opt-out.
  useEffect(() => {
    if (typeof initialCanEditCms === "boolean") {
      setCanEditCms(initialCanEditCms);
      return;
    }
    let cancelled = false;
    fetch("/api/cms/session", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { canEditCms?: boolean } | null) => {
        if (!cancelled && data?.canEditCms === true) {
          setCanEditCms(true);
        }
      })
      .catch(() => {
        // Silent: public visitors never see the CMS overlay
      });
    return () => {
      cancelled = true;
    };
  }, [initialCanEditCms]);

  useEffect(() => {
    setDraft(initialSettings);
  }, [initialSettings]);

  // Auto-engage Edit Mode when opened via `/admin/settings` -> `/?cms=edit`
  useEffect(() => {
    if (!canEditCms || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("cms") === "edit") {
      setIsEditing(true);
    }
  }, [canEditCms]);

  // Highlight editable `[data-sps-key]` surfaces when Edit Mode is active
  useEffect(() => {
    if (!canEditCms) return;
    const nodes = document.querySelectorAll<HTMLElement>("[data-sps-key]");
    nodes.forEach((el) => {
      if (isEditing) {
        el.setAttribute("data-sps-active", "1");
        el.style.outline = "2px dashed rgba(2, 239, 240, 0.85)";
        el.style.outlineOffset = "3px";
        el.style.cursor = "pointer";
      } else {
        el.removeAttribute("data-sps-active");
        el.style.outline = "";
        el.style.outlineOffset = "";
        el.style.cursor = "";
      }
    });

    if (!isEditing) return;

    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest("#sps-cms-floating-dock") ||
        target.closest("#sps-cms-inspector")
      ) {
        return;
      }
      const editable = target.closest<HTMLElement>("[data-sps-key]");
      if (!editable) {
        setInspector(null);
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      const key = editable.getAttribute("data-sps-key") ?? "";
      const typeAttr = editable.getAttribute("data-sps-type");
      const type: "text" | "image" = typeAttr === "image" ? "image" : "text";
      const label = editable.getAttribute("data-sps-label") || key;

      let currentValue = "";
      if (type === "image") {
        const img =
          editable.tagName === "IMG"
            ? (editable as HTMLImageElement)
            : editable.querySelector("img");
        currentValue =
          editable.getAttribute("data-sps-image") || img?.getAttribute("src") || "";
      } else {
        currentValue = (editable.innerText || "").trim();
      }

      setInspector({
        element: editable,
        key,
        type,
        value: currentValue,
        label,
      });
    };

    document.addEventListener("click", handleClick, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
    };
  }, [canEditCms, isEditing]);

  if (!canEditCms) return null;

  async function handleImageUpload(file: File | null) {
    if (!file || !inspector) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append(
        "slot",
        inspector.key.includes("retro")
          ? "retro"
          : inspector.key.includes("hero")
            ? "hero"
            : "asset",
      );
      const res = await fetch("/api/admin/site-assets", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        url?: string;
        error?: string;
      };
      if (res.ok && json.ok && json.url) {
        setInspector((prev) => (prev ? { ...prev, value: json.url! } : null));
      } else {
        setToast(json.error ?? "Upload failed.");
      }
    } finally {
      setUploading(false);
    }
  }

  function handleApply() {
    if (!inspector) return;
    const { element, key, type, value } = inspector;
    if (type === "image") {
      const img =
        element.tagName === "IMG"
          ? (element as HTMLImageElement)
          : element.querySelector("img");
      if (img && value) img.src = value;
      element.setAttribute("data-sps-image", value);
    } else {
      element.innerText = value;
    }
    setDraft((prev) => setNestedConfigValue(prev, key, value));
    setDirty(true);
    setInspector(null);
  }

  async function handlePublish() {
    setSaving(true);
    setToast(null);
    try {
      const res = await fetch("/api/admin/site-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: draft }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setToast(json.error ?? "Failed to publish changes.");
        return;
      }
      setDirty(false);
      setToast("Published live to Supabase!");
      router.refresh();
      window.setTimeout(() => setToast(null), 3500);
    } catch {
      setToast("Network error while publishing.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {/* Floating Bottom Dock (zero top navbar overlap) */}
      <div
        id="sps-cms-floating-dock"
        className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2"
      >
        {isMinimized ? (
          <button
            type="button"
            onClick={() => setIsMinimized(false)}
            aria-label="Expand SPS-CMS Visual Editor Dock"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-cyan/60 bg-ink-deep/95 text-xs font-bold text-cyan shadow-2xl backdrop-blur-md transition-transform hover:scale-105"
          >
            CMS
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2 rounded-full border border-cyan/40 bg-ink-deep/95 px-3.5 py-2 text-xs text-white shadow-2xl backdrop-blur-md">
            <span className="hidden items-center gap-1.5 border-r border-white/15 pr-2.5 font-bold uppercase tracking-wider text-cyan sm:inline-flex">
              <span className="h-2 w-2 rounded-full bg-cyan" />
              SPS-CMS Live
            </span>

            <button
              type="button"
              onClick={() => {
                setIsEditing((prev) => !prev);
                setInspector(null);
              }}
              className={`rounded-full px-3 py-1 font-bold uppercase tracking-wide transition-colors ${
                isEditing
                  ? "bg-cyan text-storm"
                  : "border border-white/20 bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              {isEditing ? "Edit Mode: ON" : "Edit Mode: OFF"}
            </button>

            {dirty ? (
              <button
                type="button"
                onClick={handlePublish}
                disabled={saving}
                className="rounded-full bg-cyan px-3.5 py-1 font-bold uppercase tracking-wide text-storm transition-opacity hover:brightness-95 disabled:opacity-60"
              >
                {saving ? "Publishing..." : "Publish Changes"}
              </button>
            ) : null}

            {toast ? (
              <span className="rounded-full bg-cyan/20 px-2.5 py-1 text-[11px] font-semibold text-cyan">
                {toast}
              </span>
            ) : null}

            <a
              href="/admin/settings"
              className="hidden rounded-full border border-white/20 px-3 py-1 font-medium text-white/90 hover:bg-white/10 sm:inline-block"
            >
              CMS Studio ↗
            </a>

            <button
              type="button"
              onClick={() => setIsMinimized(true)}
              aria-label="Minimize SPS-CMS Dock"
              className="px-1.5 text-white/70 hover:text-white"
            >
              ▾
            </button>
          </div>
        )}
      </div>

      {/* Inline Popover Inspector */}
      {inspector ? (
        <div
          id="sps-cms-inspector"
          role="dialog"
          aria-label={`Edit ${inspector.label}`}
          className="fixed bottom-20 left-1/2 z-50 w-[min(92vw,360px)] -translate-x-1/2 rounded-xl border border-cyan/50 bg-ink-deep p-4 text-xs text-white shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-white/15 pb-2.5">
            <span className="font-bold uppercase tracking-wider text-cyan">
              {inspector.type === "image" ? "Swap Image" : "Edit Copy"} ·{" "}
              {inspector.label}
            </span>
            <button
              type="button"
              onClick={() => setInspector(null)}
              className="text-white/70 hover:text-white"
              aria-label="Close inspector"
            >
              ✕
            </button>
          </div>

          <div className="mt-3 flex flex-col gap-3">
            {inspector.type === "image" ? (
              <>
                <input
                  type="text"
                  value={inspector.value}
                  onChange={(e) =>
                    setInspector({ ...inspector, value: e.target.value })
                  }
                  placeholder="https://... or /images/..."
                  className="h-9 w-full rounded-md border border-white/20 bg-storm px-2.5 font-mono text-xs text-white focus:border-cyan focus:outline-none"
                />
                <label className="flex cursor-pointer items-center justify-center rounded-md border border-dashed border-cyan/50 bg-storm/70 px-3 py-2.5 text-center font-semibold text-cyan hover:bg-storm">
                  <span>
                    {uploading ? "Uploading to Supabase..." : "Upload New Image (JPG/PNG/WebP)"}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploading}
                    onChange={(e) => {
                      void handleImageUpload(e.target.files?.[0] ?? null);
                      e.target.value = "";
                    }}
                    className="sr-only"
                  />
                </label>
              </>
            ) : (
              <textarea
                rows={3}
                value={inspector.value}
                onChange={(e) =>
                  setInspector({ ...inspector, value: e.target.value })
                }
                className="w-full rounded-md border border-white/20 bg-storm p-2.5 text-sm text-white focus:border-cyan focus:outline-none"
              />
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setInspector(null)}
                className="rounded-md border border-white/20 px-3 py-1.5 font-semibold text-white/80 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="rounded-md bg-cyan px-3.5 py-1.5 font-bold text-storm hover:brightness-95"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
