"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";

type GalleryImage = {
  id: string;
  product_id: string;
  image_url: string;
  preview_url?: string;
  storage_bucket?: "product-images-private" | "product-images" | null;
  alt_text: string;
  sort_order: number;
  is_primary: boolean;
  created_at: string;
};

export type AdminProductGalleryManagerProps = {
  productId: string;
  productName: string;
  writesEnabled: boolean;
};

export function AdminProductGalleryManager({
  productId,
  productName,
  writesEnabled,
}: AdminProductGalleryManagerProps) {
  const router = useRouter();
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [altText, setAltText] = useState("");
  const [setPrimaryOnUpload, setSetPrimaryOnUpload] = useState(false);
  const [localImageUrl, setLocalImageUrl] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [altDrafts, setAltDrafts] = useState<Record<string, string>>({});

  const loadImages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/products/${productId}/images`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data?.images)) {
        const list = data.images as GalleryImage[];
        setImages(list);
        const drafts: Record<string, string> = {};
        for (const img of list) drafts[img.id] = img.alt_text;
        setAltDrafts(drafts);
      }
    } catch {
      // Non-fatal if migration not yet applied
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    loadImages();
  }, [loadImages]);

  async function handleFileUpload(event: FormEvent) {
    event.preventDefault();
    if (!writesEnabled || busy || !selectedFile) return;

    setBusy(true);
    setError(null);
    setStatusMessage("Uploading image…");

    try {
      const formData = new FormData();
      formData.set("file", selectedFile);
      formData.set("alt_text", altText.trim() || `${productName} football jersey`);
      formData.set("is_primary", String(setPrimaryOnUpload));

      const res = await fetch(`/api/admin/products/${productId}/images`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "Image upload failed.",
        );
        setStatusMessage(null);
        return;
      }

      setSelectedFile(null);
      setAltText("");
      setSetPrimaryOnUpload(false);
      setStatusMessage("Image uploaded and added to gallery.");
      await loadImages();
      router.refresh();
    } catch {
      setError("Network error while uploading image.");
      setStatusMessage(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleAttachLocalUrl(event: FormEvent) {
    event.preventDefault();
    if (!writesEnabled || busy || !localImageUrl.trim()) return;

    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/admin/products/${productId}/images`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image_url: localImageUrl.trim(),
          alt_text: altText.trim() || `${productName} football jersey`,
          is_primary: images.length === 0 || setPrimaryOnUpload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "Could not attach image path.",
        );
        return;
      }
      setLocalImageUrl("");
      setStatusMessage("Verified image attached to gallery.");
      await loadImages();
      router.refresh();
    } catch {
      setError("Network error while attaching image.");
    } finally {
      setBusy(false);
    }
  }

  async function patchImage(
    imageId: string,
    payload: { alt_text?: string; sort_order?: number; is_primary?: boolean },
  ) {
    if (!writesEnabled || busy) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch(
        `/api/admin/products/${productId}/images/${imageId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data?.error === "string" ? data.error : "Update failed.",
        );
        return;
      }
      setStatusMessage("Gallery updated.");
      await loadImages();
      router.refresh();
    } catch {
      setError("Network error while updating image.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteImage(imageId: string) {
    if (!writesEnabled || busy) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch(
        `/api/admin/products/${productId}/images/${imageId}`,
        { method: "DELETE" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data?.error === "string" ? data.error : "Delete failed.",
        );
        return;
      }
      setConfirmDeleteId(null);
      setStatusMessage("Image removed from gallery.");
      await loadImages();
      router.refresh();
    } catch {
      setError("Network error while removing image.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="product-gallery-heading"
      className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
    >
      <div className="border-b border-line/35 pb-4">
        <h2
          id="product-gallery-heading"
          className="font-display text-xl uppercase tracking-tight text-ink"
        >
          Product Image Gallery
        </h2>
        <p className="mt-0.5 text-xs text-muted">
          Upload JPEG, PNG, WebP, or AVIF images (max 5 MB) to Supabase Storage or attach a verified local asset.
        </p>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-md border border-danger bg-danger/10 px-4 py-2.5 text-xs font-semibold text-danger"
        >
          {error}
        </p>
      ) : null}

      {statusMessage ? (
        <p
          role="status"
          className="mt-4 rounded-md border border-storm/30 bg-bone px-4 py-2.5 text-xs font-semibold text-ink"
        >
          {statusMessage}
        </p>
      ) : null}

      {writesEnabled ? (
        <div className="mt-4 grid grid-cols-1 gap-4 rounded-lg border border-line/40 bg-bone/30 p-4 lg:grid-cols-2">
          <form onSubmit={handleFileUpload} className="flex flex-col gap-3">
            <p className="text-xs font-bold uppercase tracking-wide text-ink">
              Upload New Image File
            </p>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              disabled={busy}
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              className="text-xs text-ink"
            />
            <input
              type="text"
              placeholder="Alt text (e.g. Red Arsenal home football jersey)"
              value={altText}
              onChange={(e) => setAltText(e.target.value)}
              className="h-9 rounded-md border border-line-strong bg-white px-3 text-xs text-ink"
            />
            <label className="inline-flex items-center gap-2 text-xs text-ink">
              <input
                type="checkbox"
                checked={setPrimaryOnUpload}
                onChange={(e) => setSetPrimaryOnUpload(e.target.checked)}
                className="h-4 w-4 accent-storm"
              />
              Set as primary image
            </label>
            <button
              type="submit"
              disabled={busy || !selectedFile}
              className="inline-flex h-9 w-fit items-center justify-center rounded-md bg-storm px-4 text-xs font-bold uppercase text-white hover:bg-ink-soft disabled:opacity-50"
            >
              {busy ? "Uploading…" : "Upload to Gallery"}
            </button>
          </form>

          <form onSubmit={handleAttachLocalUrl} className="flex flex-col gap-3">
            <p className="text-xs font-bold uppercase tracking-wide text-ink">
              Attach Verified Local Asset
            </p>
            <input
              type="text"
              placeholder="/images/products/arsenal-home-jersey.webp"
              value={localImageUrl}
              onChange={(e) => setLocalImageUrl(e.target.value)}
              className="h-9 rounded-md border border-line-strong bg-white px-3 font-mono text-xs text-ink"
            />
            <button
              type="submit"
              disabled={busy || !localImageUrl.trim()}
              className="inline-flex h-9 w-fit items-center justify-center rounded-md border border-storm bg-white px-4 text-xs font-bold uppercase text-storm hover:bg-bone disabled:opacity-50"
            >
              Attach Asset
            </button>
          </form>
        </div>
      ) : null}

      <div className="mt-5">
        {loading ? (
          <p className="text-xs text-muted">Loading gallery images…</p>
        ) : images.length === 0 ? (
          <p className="text-xs text-muted">
            No gallery images recorded in <code>product_images</code> yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {images.map((img, idx) => (
              <div
                key={img.id}
                className="flex flex-col gap-3 rounded-lg border border-line/50 bg-white p-3"
              >
                <div className="relative aspect-[4/4] w-full overflow-hidden rounded-md bg-bone">
                  <Image
                    src={img.preview_url || img.image_url}
                    alt={img.alt_text || productName}
                    fill
                    unoptimized={img.storage_bucket === "product-images-private"}
                    sizes="(max-width: 768px) 100vw, 240px"
                    className="object-contain p-2"
                  />
                  {img.is_primary ? (
                    <span className="absolute left-2 top-2 rounded bg-storm px-2 py-0.5 text-[10px] font-bold uppercase text-cyan">
                      Primary
                    </span>
                  ) : null}
                  {img.storage_bucket === "product-images-private" ? (
                    <span className="absolute right-2 top-2 rounded bg-ink/80 px-2 py-0.5 text-[10px] font-semibold uppercase text-white">
                      Private Draft
                    </span>
                  ) : null}
                </div>

                {writesEnabled ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        aria-label="Image alt text"
                        value={altDrafts[img.id] ?? ""}
                        onChange={(e) =>
                          setAltDrafts((prev) => ({
                            ...prev,
                            [img.id]: e.target.value,
                          }))
                        }
                        className="h-8 min-w-0 flex-1 rounded border border-line-strong px-2 text-xs text-ink"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          patchImage(img.id, {
                            alt_text: altDrafts[img.id] ?? "",
                          })
                        }
                        className="h-8 rounded border border-line-strong px-2.5 text-[11px] font-bold uppercase text-ink hover:bg-bone"
                      >
                        Save Alt
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!img.is_primary ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            patchImage(img.id, { is_primary: true })
                          }
                          className="h-8 rounded bg-cyan px-2.5 text-[11px] font-bold uppercase text-storm"
                        >
                          Set Primary
                        </button>
                      ) : null}
                      {idx > 0 ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            patchImage(img.id, {
                              sort_order: Math.max(0, img.sort_order - 1),
                            })
                          }
                          className="h-8 rounded border border-line px-2 text-[11px] font-semibold text-ink"
                        >
                          ↑
                        </button>
                      ) : null}
                      {idx < images.length - 1 ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            patchImage(img.id, {
                              sort_order: img.sort_order + 1,
                            })
                          }
                          className="h-8 rounded border border-line px-2 text-[11px] font-semibold text-ink"
                        >
                          ↓
                        </button>
                      ) : null}

                      {confirmDeleteId === img.id ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => deleteImage(img.id)}
                            className="h-8 rounded bg-danger px-2.5 text-[11px] font-bold uppercase text-white"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 rounded border border-line px-2 text-[11px] font-semibold text-ink"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(img.id)}
                          className="ml-auto h-8 rounded border border-danger/40 px-2.5 text-[11px] font-bold uppercase text-danger hover:bg-danger/10"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted">{img.alt_text || "—"}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
