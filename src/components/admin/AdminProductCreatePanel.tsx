"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export type AdminProductCreatePanelProps = {
  writesEnabled: boolean;
  initialOpen?: boolean;
};

function toSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export function AdminProductCreatePanel({
  writesEnabled,
  initialOpen = false,
}: AdminProductCreatePanelProps) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen && writesEnabled);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [club, setClub] = useState("");
  const [country, setCountry] = useState("");
  const [season, setSeason] = useState("");
  const [category, setCategory] = useState<"club" | "national" | "retro">("club");
  const [priceBdt, setPriceBdt] = useState("");
  const [badge, setBadge] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [description, setDescription] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [isFeatured, setIsFeatured] = useState(false);
  const [isNewArrival, setIsNewArrival] = useState(false);

  async function handleSubmit(event: FormEvent, publishAfterCreate: boolean) {
    event.preventDefault();
    if (!writesEnabled || submitting) return;

    setSubmitting(true);
    setError(null);
    setFieldErrors({});

    const parsedPrice = Number.parseInt(priceBdt.trim(), 10);
    if (!Number.isInteger(parsedPrice) || parsedPrice < 0) {
      setFieldErrors({ price_bdt: "Enter a valid non-negative BDT price." });
      setSubmitting(false);
      return;
    }

    try {
      const res = await fetch("/api/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          slug: slug || toSlug(name),
          club,
          country: country || null,
          season,
          category,
          price_bdt: parsedPrice,
          badge: badge || null,
          image_url: imageUrl.trim() || null,
          description: description || null,
          seo_title: seoTitle || null,
          seo_description: seoDescription || null,
          is_featured: isFeatured,
          is_new_arrival: isNewArrival,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.product?.id) {
        if (data?.fieldErrors && typeof data.fieldErrors === "object") {
          setFieldErrors(data.fieldErrors as Record<string, string>);
        }
        setError(
          typeof data?.error === "string"
            ? data.error
            : "Could not create product.",
        );
        setSubmitting(false);
        return;
      }

      const createdId = String(data.product.id);
      if (publishAfterCreate) {
        const pubRes = await fetch(`/api/admin/products/${createdId}/publish`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        if (!pubRes.ok) {
          const pubData = await pubRes.json().catch(() => ({}));
          setError(
            `Draft saved, but publish failed: ${
              typeof pubData?.error === "string"
                ? pubData.error
                : "Primary image required before publishing."
            }`,
          );
          router.push(`/admin/products/${createdId}`);
          router.refresh();
          return;
        }
      }

      router.push(`/admin/products/${createdId}`);
      router.refresh();
    } catch {
      setError("Network error while creating product.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="create-product-heading"
      className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="create-product-heading"
            className="font-display text-xl uppercase tracking-tight text-ink"
          >
            Create Product
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {writesEnabled
              ? "Add a new draft jersey record. Publishing requires a verified primary image."
              : "Admin writes are disabled (ADMIN_WRITES_ENABLED). Enable writes on the server to create products."}
          </p>
        </div>

        <button
          type="button"
          disabled={!writesEnabled}
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-4 text-xs font-bold uppercase tracking-[0.08em] text-white transition-colors hover:bg-ink-soft disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
        >
          {open ? "Close Form" : "+ New Product"}
        </button>
      </div>

      {open && writesEnabled ? (
        <form
          onSubmit={(e) => handleSubmit(e, false)}
          className="mt-5 grid grid-cols-1 gap-4 border-t border-line/35 pt-5 sm:grid-cols-2"
        >
          {error ? (
            <div
              role="alert"
              className="sm:col-span-2 rounded-md border border-danger bg-danger/10 px-4 py-3 text-xs font-semibold text-danger"
            >
              {error}
            </div>
          ) : null}

          <div>
            <label
              htmlFor="admin-create-name"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              Product Name *
            </label>
            <input
              id="admin-create-name"
              type="text"
              required
              value={name}
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                if (!slugTouched) setSlug(toSlug(next));
              }}
              placeholder="e.g. Arsenal Home Jersey"
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
            {fieldErrors.name ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.name}</p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="admin-create-slug"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              URL Slug *
            </label>
            <input
              id="admin-create-slug"
              type="text"
              required
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase());
              }}
              placeholder="arsenal-home-jersey-2025"
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 font-mono text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
            {fieldErrors.slug ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.slug}</p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="admin-create-club"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              Club / Team *
            </label>
            <input
              id="admin-create-club"
              type="text"
              required
              value={club}
              onChange={(e) => setClub(e.target.value)}
              placeholder="e.g. Arsenal"
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
            {fieldErrors.club ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.club}</p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="admin-create-season"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              Season *
            </label>
            <input
              id="admin-create-season"
              type="text"
              required
              value={season}
              onChange={(e) => setSeason(e.target.value)}
              placeholder="e.g. 2025/26"
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
            {fieldErrors.season ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.season}</p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="admin-create-category"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              Category *
            </label>
            <select
              id="admin-create-category"
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as "club" | "national" | "retro")
              }
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            >
              <option value="club">Club Jerseys</option>
              <option value="national">National Team Jerseys</option>
              <option value="retro">Retro Jerseys</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="admin-create-price"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              Price (BDT ৳) *
            </label>
            <input
              id="admin-create-price"
              type="number"
              min={0}
              step={1}
              required
              value={priceBdt}
              onChange={(e) => setPriceBdt(e.target.value)}
              placeholder="e.g. 1850"
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
            {fieldErrors.price_bdt ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.price_bdt}</p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="admin-create-country"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              Country (Optional)
            </label>
            <input
              id="admin-create-country"
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="e.g. England"
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
          </div>

          <div>
            <label
              htmlFor="admin-create-badge"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              Badge (Optional)
            </label>
            <input
              id="admin-create-badge"
              type="text"
              value={badge}
              onChange={(e) => setBadge(e.target.value)}
              placeholder="e.g. New Season"
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="admin-create-image"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              Initial Primary Image Path (Optional — or upload after creating)
            </label>
            <input
              id="admin-create-image"
              type="text"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="/images/products/arsenal-home-jersey.webp"
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 font-mono text-xs text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
            {fieldErrors.image_url ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.image_url}</p>
            ) : null}
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="admin-create-desc"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              Description
            </label>
            <textarea
              id="admin-create-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-md border border-line-strong bg-white p-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
          </div>

          <div>
            <label
              htmlFor="admin-create-seo-title"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              SEO Title (Optional)
            </label>
            <input
              id="admin-create-seo-title"
              type="text"
              maxLength={120}
              value={seoTitle}
              onChange={(e) => setSeoTitle(e.target.value)}
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
          </div>

          <div>
            <label
              htmlFor="admin-create-seo-desc"
              className="block text-xs font-semibold uppercase tracking-wide text-ink"
            >
              SEO Description (Optional)
            </label>
            <input
              id="admin-create-seo-desc"
              type="text"
              maxLength={320}
              value={seoDescription}
              onChange={(e) => setSeoDescription(e.target.value)}
              className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            />
          </div>

          <div className="sm:col-span-2 flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink">
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
                className="h-4 w-4 accent-storm"
              />
              Featured on Homepage
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink">
              <input
                type="checkbox"
                checked={isNewArrival}
                onChange={(e) => setIsNewArrival(e.target.checked)}
                className="h-4 w-4 accent-storm"
              />
              New Arrival
            </label>
          </div>

          <div className="sm:col-span-2 flex flex-wrap items-center gap-3 border-t border-line/35 pt-4">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-xs font-bold uppercase tracking-[0.08em] text-white hover:bg-ink-soft disabled:opacity-50"
            >
              {submitting ? "Saving…" : "Save Draft"}
            </button>
            <button
              type="button"
              disabled={submitting || !imageUrl.trim()}
              onClick={(e) => handleSubmit(e, true)}
              className="inline-flex h-10 items-center justify-center rounded-md bg-cyan px-5 text-xs font-bold uppercase tracking-[0.08em] text-storm hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Save &amp; Publish
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
