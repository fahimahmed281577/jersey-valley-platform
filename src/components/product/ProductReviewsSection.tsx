"use client";

import { useState, type FormEvent } from "react";
import { Container } from "@/components/ui/Container";
import type { PublicProductReview } from "@/types/sales-pack";

type Props = {
  productId: string;
  productName: string;
  initialReviews: PublicProductReview[];
};

function StarRating({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-0.5 text-amber-500" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <span key={star} aria-hidden="true">
          {star <= rating ? "★" : "☆"}
        </span>
      ))}
    </span>
  );
}

export function ProductReviewsSection({
  productId,
  productName,
  initialReviews,
}: Props) {
  const [customerName, setCustomerName] = useState("");
  const [rating, setRating] = useState(5);
  const [orderReference, setOrderReference] = useState("");
  const [comment, setComment] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const avgRating =
    initialReviews.length > 0
      ? (
          initialReviews.reduce((sum, r) => sum + r.rating, 0) /
          initialReviews.length
        ).toFixed(1)
      : null;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);

    try {
      const fd = new FormData();
      fd.set("productId", productId);
      fd.set("customerName", customerName.trim());
      fd.set("rating", String(rating));
      fd.set("comment", comment.trim());
      if (orderReference.trim()) {
        fd.set("orderReference", orderReference.trim());
      }
      if (photoFile) {
        fd.set("photo", photoFile);
      }

      const res = await fetch("/api/reviews", {
        method: "POST",
        body: fd,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setFeedback({
          tone: "error",
          text: data.error || "Could not submit your review.",
        });
        return;
      }

      setCustomerName("");
      setRating(5);
      setOrderReference("");
      setComment("");
      setPhotoFile(null);
      setFeedback({
        tone: "ok",
        text:
          data.message ||
          "Thanks! Your review is submitted and will go live after quick verification.",
      });
    } catch {
      setFeedback({
        tone: "error",
        text: "Network error while submitting your review.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="customer-reviews-heading"
      className="border-t border-line/40 bg-bone/35 py-12 sm:py-16"
    >
      <Container>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-accent-text">
              Verified Fan Feedback
            </p>
            <h2
              id="customer-reviews-heading"
              className="mt-1 font-display text-3xl uppercase tracking-tight text-ink -skew-x-6 sm:text-4xl"
            >
              CUSTOMER REVIEWS
            </h2>
          </div>

          {avgRating ? (
            <div className="inline-flex items-center gap-2.5 rounded-xl border border-line/50 bg-white px-4 py-2.5">
              <span className="font-display text-2xl text-ink tabular-nums">
                {avgRating}
              </span>
              <div>
                <StarRating rating={Math.round(Number(avgRating))} />
                <p className="text-[11px] font-medium text-muted">
                  Based on {initialReviews.length}{" "}
                  {initialReviews.length === 1 ? "review" : "reviews"}
                </p>
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Reviews List */}
          <div className="space-y-4 lg:col-span-7">
            {initialReviews.length === 0 ? (
              <div className="rounded-2xl border border-line/45 bg-white p-6 text-center sm:p-8">
                <p className="font-display text-xl uppercase text-ink">
                  Be the first to review {productName}
                </p>
                <p className="mt-1.5 text-sm text-muted">
                  Share your fit experience or upload a photo wearing your
                  jersey!
                </p>
              </div>
            ) : (
              initialReviews.map((review) => (
                <article
                  key={review.id}
                  className="rounded-2xl border border-line/45 bg-white p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-ink">{review.customerName}</p>
                      {review.isVerifiedBuyer ? (
                        <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-900">
                          ✓ Verified Buyer
                        </span>
                      ) : null}
                    </div>
                    <StarRating rating={review.rating} />
                  </div>

                  <p className="mt-2.5 text-sm leading-relaxed text-ink/90">
                    {review.comment}
                  </p>

                  {review.photoUrl ? (
                    <button
                      type="button"
                      onClick={() => setLightboxUrl(review.photoUrl)}
                      className="mt-3 block overflow-hidden rounded-xl border border-line/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={review.photoUrl}
                        alt={`Customer photo review by ${review.customerName}`}
                        loading="lazy"
                        className="h-28 w-28 object-cover transition-transform hover:scale-105"
                      />
                    </button>
                  ) : null}
                </article>
              ))
            )}
          </div>

          {/* Write a Review Form */}
          <form
            onSubmit={handleSubmit}
            className="h-fit rounded-2xl border border-line/50 bg-white p-5 shadow-xs sm:p-6 lg:col-span-5"
          >
            <h3 className="font-display text-xl uppercase tracking-tight text-ink -skew-x-6">
              WRITE A REVIEW
            </h3>
            <p className="mt-1 text-xs text-muted">
              Reviews go live after quick verification. Add your Order Ref to
              receive a Verified Buyer badge.
            </p>

            <div className="mt-4 space-y-3.5">
              <div>
                <span className="block text-xs font-bold uppercase tracking-wider text-ink">
                  Your Rating
                </span>
                <div className="mt-1.5 flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      aria-label={`Rate ${star} stars`}
                      className={`h-9 w-9 rounded-md border text-lg transition-colors ${
                        star <= rating
                          ? "border-amber-400 bg-amber-50 text-amber-500"
                          : "border-line/50 bg-bone/50 text-muted"
                      }`}
                    >
                      ★
                    </button>
                  ))}
                </div>
              </div>

              <label className="block text-xs font-bold uppercase tracking-wider text-ink">
                <span>Your Name *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Fahim Ahmed"
                  className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                />
              </label>

              <label className="block text-xs font-bold uppercase tracking-wider text-ink">
                <span>Order Reference (Optional — for Verified Badge)</span>
                <input
                  type="text"
                  value={orderReference}
                  onChange={(e) => setOrderReference(e.target.value)}
                  placeholder="e.g. JV-261129-7926"
                  className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 font-mono text-sm font-normal uppercase text-ink focus:border-storm focus:outline-none"
                />
              </label>

              <label className="block text-xs font-bold uppercase tracking-wider text-ink">
                <span>Your Review *</span>
                <textarea
                  required
                  minLength={5}
                  maxLength={800}
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="How was the fabric quality, sizing, and delivery?"
                  className="mt-1 w-full rounded-md border border-line-strong bg-white p-3 text-sm font-normal text-ink focus:border-storm focus:outline-none"
                />
              </label>

              <label className="block text-xs font-bold uppercase tracking-wider text-ink">
                <span>Jersey Photo (Optional, JPEG/PNG/WebP up to 3MB)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block w-full text-xs text-muted file:mr-3 file:rounded-md file:border-0 file:bg-storm file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-ink-soft"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-storm px-5 text-xs font-bold uppercase tracking-[0.08em] text-white transition-colors hover:bg-ink-soft disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Submit Review"}
              </button>

              {feedback ? (
                <p
                  role="status"
                  className={`rounded-md px-3 py-2 text-xs font-medium ${
                    feedback.tone === "ok"
                      ? "border border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border border-red-200 bg-red-50 text-red-800"
                  }`}
                >
                  {feedback.text}
                </p>
              ) : null}
            </div>
          </form>
        </div>
      </Container>

      {/* Lightbox Preview */}
      {lightboxUrl ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Customer review photo preview"
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <div
            className="relative max-h-[85vh] max-w-2xl overflow-hidden rounded-2xl bg-white p-2"
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxUrl}
              alt="Customer review photo enlarged"
              className="max-h-[80vh] w-auto rounded-xl object-contain"
            />
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              className="absolute right-3 top-3 rounded-full bg-storm px-3 py-1 text-xs font-bold text-white"
            >
              Close
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
