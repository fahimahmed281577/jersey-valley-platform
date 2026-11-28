"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { AdminProductDetail } from "@/types/admin";

export type AdminProductEditorPanelProps = {
  product: AdminProductDetail;
  writesEnabled: boolean;
  archivedAt?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
};

export function AdminProductEditorPanel({
  product,
  writesEnabled,
  archivedAt = null,
  seoTitle: initialSeoTitle = null,
  seoDescription: initialSeoDescription = null,
}: AdminProductEditorPanelProps) {
  const router = useRouter();
  const [name, setName] = useState(product.name);
  const [slug, setSlug] = useState(product.slug);
  const [club, setClub] = useState(product.club);
  const [country, setCountry] = useState(product.country ?? "");
  const [season, setSeason] = useState(product.season);
  const [category, setCategory] = useState(product.category);
  const [priceBdt, setPriceBdt] = useState(String(product.priceBDT));
  const [badge, setBadge] = useState(product.badge ?? "");
  const [description, setDescription] = useState(product.description ?? "");
  const [seoTitle, setSeoTitle] = useState(initialSeoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(
    initialSeoDescription ?? "",
  );
  const [isFeatured, setIsFeatured] = useState(product.isFeatured);
  const [isNewArrival, setIsNewArrival] = useState(product.isNewArrival);

  const [saving, setSaving] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    "publish" | "unpublish" | "archive" | "restore" | null
  >(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!writesEnabled || saving) return;

    setSaving(true);
    setError(null);
    setFeedback(null);

    const parsedPrice = Number.parseInt(priceBdt.trim(), 10);
    if (!Number.isInteger(parsedPrice) || parsedPrice < 0) {
      setError("Price must be a non-negative whole BDT amount.");
      setSaving(false);
      return;
    }

    try {
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          slug,
          club,
          country: country || null,
          season,
          category,
          price_bdt: parsedPrice,
          badge: badge || null,
          description: description || null,
          seo_title: seoTitle || null,
          seo_description: seoDescription || null,
          is_featured: isFeatured,
          is_new_arrival: isNewArrival,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "Failed to save product updates.",
        );
        return;
      }
      setFeedback("Product details saved.");
      router.refresh();
    } catch {
      setError("Network error while saving changes.");
    } finally {
      setSaving(false);
    }
  }

  async function runLifecycleAction(
    action: "publish" | "unpublish" | "archive" | "restore",
  ) {
    if (!writesEnabled || saving) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/products/${product.id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : `Could not ${action} product.`,
        );
        return;
      }
      setConfirmAction(null);
      setFeedback(`Product ${action} action completed.`);
      router.refresh();
    } catch {
      setError(`Network error during ${action}.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="edit-product-heading"
      className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/35 pb-4">
        <div>
          <h2
            id="edit-product-heading"
            className="font-display text-xl uppercase tracking-tight text-ink"
          >
            Edit Product &amp; Lifecycle
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {writesEnabled
              ? "Update catalogue fields, SEO metadata, publish visibility, or soft-archive status."
              : "Read-only mode: enable ADMIN_WRITES_ENABLED on the server to edit this product."}
          </p>
        </div>

        {writesEnabled ? (
          <div className="flex flex-wrap items-center gap-2">
            {!archivedAt ? (
              product.isActive ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmAction("unpublish")}
                  className="inline-flex h-9 items-center justify-center rounded-md border border-line-strong bg-white px-3.5 text-xs font-bold uppercase tracking-wide text-ink hover:bg-bone disabled:opacity-50"
                >
                  Unpublish
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmAction("publish")}
                  className="inline-flex h-9 items-center justify-center rounded-md bg-cyan px-3.5 text-xs font-bold uppercase tracking-wide text-storm hover:brightness-95 disabled:opacity-50"
                >
                  Publish
                </button>
              )
            ) : null}

            {archivedAt ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmAction("restore")}
                className="inline-flex h-9 items-center justify-center rounded-md bg-storm px-3.5 text-xs font-bold uppercase tracking-wide text-white hover:bg-ink-soft disabled:opacity-50"
              >
                Restore Product
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmAction("archive")}
                className="inline-flex h-9 items-center justify-center rounded-md border border-danger/50 bg-danger/5 px-3.5 text-xs font-bold uppercase tracking-wide text-danger hover:bg-danger/10 disabled:opacity-50"
              >
                Archive
              </button>
            )}
          </div>
        ) : null}
      </div>

      {confirmAction ? (
        <div
          role="alertdialog"
          aria-label={`Confirm ${confirmAction}`}
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/60 bg-warning/10 p-4"
        >
          <p className="text-xs font-medium text-ink">
            {confirmAction === "archive"
              ? "Soft-archive this product? It will be hidden from the storefront while preserving all historical order records."
              : confirmAction === "publish"
                ? "Publish this product to the live storefront? Publishing requires a primary image and does not create stock."
                : confirmAction === "unpublish"
                  ? "Unpublish this product so it is hidden from the public storefront?"
                  : "Restore this archived product as an unpublished draft?"}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => runLifecycleAction(confirmAction)}
              className="inline-flex h-9 items-center justify-center rounded-md bg-storm px-4 text-xs font-bold uppercase text-white hover:bg-ink-soft disabled:opacity-50"
            >
              {saving ? "Working…" : `Confirm ${confirmAction}`}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmAction(null)}
              className="inline-flex h-9 items-center justify-center rounded-md border border-line bg-white px-4 text-xs font-bold uppercase text-ink hover:bg-bone"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-md border border-danger bg-danger/10 px-4 py-2.5 text-xs font-semibold text-danger"
        >
          {error}
        </p>
      ) : null}

      {feedback ? (
        <p
          role="status"
          className="mt-4 rounded-md border border-storm/30 bg-bone px-4 py-2.5 text-xs font-semibold text-ink"
        >
          {feedback}
        </p>
      ) : null}

      <form
        onSubmit={handleSave}
        className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2"
      >
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            Product Name
          </label>
          <input
            type="text"
            disabled={!writesEnabled || saving}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink disabled:bg-bone/50"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            Slug
          </label>
          <input
            type="text"
            disabled={!writesEnabled || saving}
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 font-mono text-sm text-ink disabled:bg-bone/50"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            Club / Team
          </label>
          <input
            type="text"
            disabled={!writesEnabled || saving}
            value={club}
            onChange={(e) => setClub(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink disabled:bg-bone/50"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            Season
          </label>
          <input
            type="text"
            disabled={!writesEnabled || saving}
            value={season}
            onChange={(e) => setSeason(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink disabled:bg-bone/50"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            Category
          </label>
          <select
            disabled={!writesEnabled || saving}
            value={category}
            onChange={(e) =>
              setCategory(e.target.value as "club" | "national" | "retro")
            }
            className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink disabled:bg-bone/50"
          >
            <option value="club">Club Jerseys</option>
            <option value="national">National Team Jerseys</option>
            <option value="retro">Retro Jerseys</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            Price (BDT ৳)
          </label>
          <input
            type="number"
            min={0}
            step={1}
            disabled={!writesEnabled || saving}
            value={priceBdt}
            onChange={(e) => setPriceBdt(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink disabled:bg-bone/50"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            Country
          </label>
          <input
            type="text"
            disabled={!writesEnabled || saving}
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink disabled:bg-bone/50"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            Badge
          </label>
          <input
            type="text"
            disabled={!writesEnabled || saving}
            value={badge}
            onChange={(e) => setBadge(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink disabled:bg-bone/50"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            Description
          </label>
          <textarea
            rows={3}
            disabled={!writesEnabled || saving}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="mt-1 w-full rounded-md border border-line-strong bg-white p-3 text-sm text-ink disabled:bg-bone/50"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            SEO Title
          </label>
          <input
            type="text"
            maxLength={120}
            disabled={!writesEnabled || saving}
            value={seoTitle}
            onChange={(e) => setSeoTitle(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink disabled:bg-bone/50"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink">
            SEO Description
          </label>
          <input
            type="text"
            maxLength={320}
            disabled={!writesEnabled || saving}
            value={seoDescription}
            onChange={(e) => setSeoDescription(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink disabled:bg-bone/50"
          />
        </div>

        <div className="sm:col-span-2 flex flex-wrap items-center gap-6">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink">
            <input
              type="checkbox"
              disabled={!writesEnabled || saving}
              checked={isFeatured}
              onChange={(e) => setIsFeatured(e.target.checked)}
              className="h-4 w-4 accent-storm"
            />
            Featured on Homepage
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink">
            <input
              type="checkbox"
              disabled={!writesEnabled || saving}
              checked={isNewArrival}
              onChange={(e) => setIsNewArrival(e.target.checked)}
              className="h-4 w-4 accent-storm"
            />
            New Arrival
          </label>
        </div>

        {writesEnabled ? (
          <div className="sm:col-span-2 border-t border-line/35 pt-4">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-xs font-bold uppercase tracking-[0.08em] text-white hover:bg-ink-soft disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save Changes"}
            </button>
          </div>
        ) : null}
      </form>
    </section>
  );
}
