"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { useCart } from "@/components/cart/CartProvider";
import { STOREFRONT_PRODUCT_SIZES, type ProductSize } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { trackAddToCart, trackViewContent } from "@/lib/analytics";
import { formatBDT } from "@/lib/money";
import { buildProductImageAlt } from "@/lib/seo-metadata";
import {
  productAvailabilityLabel,
  productMetaLine,
  type CatalogueProduct,
} from "@/types/catalogue";
import { Container } from "@/components/ui/Container";
import { JerseyMock } from "@/components/home/JerseyMock";
import { ProductGrid } from "@/components/home/ProductTile";
import { SectionHeading } from "@/components/home/SectionHeading";
import { Reveal } from "@/components/motion/Reveal";
import { JerseyBackPreview } from "@/components/product/JerseyBackPreview";
import { SizeGuideModal } from "@/components/product/SizeGuideModal";
import { JV_FLAGSHIP_EASE, JV_FLAGSHIP_SPRING, JV_PILL_SPRING } from "@/lib/motion";
import { imageBlurProps } from "@/lib/image-blur";

type GalleryView = "front" | "back";

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
    >
      <path d="M12 20.4S4.3 15.7 4.3 10.6A4.3 4.3 0 0 1 12 7.9a4.3 4.3 0 0 1 7.7 2.7c0 5.1-7.7 9.8-7.7 9.8Z" />
    </svg>
  );
}

function RulerIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-4 w-4"}
    >
      <path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.4 2.4 0 0 1 0-3.4l2.6-2.6a2.4 2.4 0 0 1 3.4 0Z" />
      <path d="m14.5 12.5 2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-4 w-4"}
    >
      <path d="m5 12.5 4.5 4.5L19 7" />
    </svg>
  );
}

/* Micro-trust strip icons (Phase 2) */
function ShieldTrustIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 11.5 2 2 4-4" />
    </svg>
  );
}

function PrintTrustIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M9 3.5 5 5.5 3 9.5l3 1.5V20h12v-9l3-1.5-2-4-4-2-3 2-3-2Z" />
      <path d="m13.5 11.5 3 3-4.5 4.5H9v-3l4.5-4.5Z" />
    </svg>
  );
}

function TruckTrustIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M4 6.5h9.5v10H4z" />
      <path d="M13.5 9.5h4l3 3.5v3.5h-7" />
      <circle cx="7.5" cy="17.5" r="1.8" />
      <circle cx="17" cy="17.5" r="1.8" />
      <path d="M1.5 9.5h2.5M1 12.5h3" />
    </svg>
  );
}

export type ProductDetailsClientProps = {
  product: CatalogueProduct;
  relatedProducts: readonly CatalogueProduct[];
};

const NAME_REGEX = /^[A-Za-z .'-]*$/;
const NUMBER_REGEX = /^[0-9]*$/;
const MAX_NAME_LENGTH = 12;
const MAX_NUMBER_LENGTH = 2;

export function ProductDetailsClient({
  product,
  relatedProducts,
}: ProductDetailsClientProps) {
  const router = useRouter();
  const { addItem } = useCart();
  const [activeView, setActiveView] = useState<GalleryView>("front");
  const [selectedSize, setSelectedSize] = useState<ProductSize | null>(
    () => product.sizes[0] ?? null,
  );

  const [customName, setCustomName] = useState("");
  const [customNumber, setCustomNumber] = useState("");
  const [nameError, setNameError] = useState("");
  const [numberError, setNumberError] = useState("");

  const [wished, setWished] = useState(false);
  const [actionFeedback, setActionFeedback] = useState("");
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [stickyBarVisible, setStickyBarVisible] = useState(false);
  const ctaGroupRef = useRef<HTMLDivElement>(null);
  const addLockTimerRef = useRef<number | null>(null);
  const addedResetTimerRef = useRef<number | null>(null);

  // Sticky mobile action bar: the compact frosted bar appears (< md screens)
  // only when the primary CTA has scrolled out of view, and reports its
  // visibility on <html data-jv-pdp-bar> so the floating WhatsApp trigger can
  // lift itself above the bar (zero-overlap rule).
  useEffect(() => {
    const node = ctaGroupRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        setStickyBarVisible(!visible);
        document.documentElement.dataset.jvPdpBar = visible ? "0" : "1";
      },
      { threshold: 0 },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      delete document.documentElement.dataset.jvPdpBar;
    };
  }, []);

  useEffect(() => {
    trackViewContent({
      contentId: product.id,
      contentName: product.name,
      contentCategory: product.categoryLabel,
      value: product.priceBDT,
      isDemoMode: product.isDemoLocal === true,
    });
  }, [product.id, product.name, product.categoryLabel, product.priceBDT, product.isDemoLocal]);

  useEffect(() => {
    return () => {
      if (addLockTimerRef.current !== null) {
        window.clearTimeout(addLockTimerRef.current);
      }
      if (addedResetTimerRef.current !== null) {
        window.clearTimeout(addedResetTimerRef.current);
      }
    };
  }, []);

  // Sizes that exist but are temporarily out of stock are shown disabled.
  const isSoldOut = product.sizes.length === 0;
  const hasPhoto = product.imageUrl !== null;
  const showPhoto = hasPhoto && activeView === "front";

  function handleNameChange(raw: string) {
    const upper = raw.toUpperCase();
    if (!NAME_REGEX.test(upper)) {
      setNameError("Use letters (A–Z), spaces, periods or hyphens only.");
      return;
    }
    if (upper.length > MAX_NAME_LENGTH) {
      setNameError(`Maximum ${MAX_NAME_LENGTH} characters allowed.`);
      return;
    }
    setNameError("");
    setCustomName(upper);
    if (upper.trim().length > 0 && activeView !== "back") {
      setActiveView("back");
    }
  }

  function handleNumberChange(raw: string) {
    if (!NUMBER_REGEX.test(raw)) {
      setNumberError("Use digits (0–9) only.");
      return;
    }
    if (raw.length > MAX_NUMBER_LENGTH) {
      setNumberError("Squad numbers must be 1 or 2 digits (0–99).");
      return;
    }
    setNumberError("");
    setCustomNumber(raw);
    if (raw.trim().length > 0 && activeView !== "back") {
      setActiveView("back");
    }
  }

  function handleAddToCart() {
    if (isAdding) return;
    if (isSoldOut) {
      setActionFeedback("This jersey is currently sold out.");
      return;
    }
    if (!selectedSize) {
      setActionFeedback("Please select a jersey size before adding to cart.");
      return;
    }
    const cleanName = customName.trim();
    const cleanNumber = customNumber.trim();
    const customPrint =
      cleanName || cleanNumber
        ? { name: cleanName, number: cleanNumber }
        : undefined;

    setIsAdding(true);
    addItem({
      product,
      size: selectedSize,
      quantity: 1,
      unitPriceBDT: product.priceBDT,
      customPrint,
      openCartDrawer: true,
    });
    trackAddToCart({
      contentId: product.id,
      contentName: product.name,
      value: product.priceBDT,
      numItems: 1,
      isDemoMode: product.isDemoLocal === true,
    });

    setJustAdded(true);
    if (addLockTimerRef.current !== null) {
      window.clearTimeout(addLockTimerRef.current);
    }
    if (addedResetTimerRef.current !== null) {
      window.clearTimeout(addedResetTimerRef.current);
    }
    addLockTimerRef.current = window.setTimeout(() => {
      setIsAdding(false);
    }, 350);
    addedResetTimerRef.current = window.setTimeout(() => {
      setJustAdded(false);
    }, 1800);

    const customSummary = customPrint
      ? ` with custom print "${cleanName || "—"} #${cleanNumber || "—"}"`
      : "";
    setActionFeedback(
      `Added "${product.name}" (Size ${selectedSize}${customSummary}) to your persistent 7-day guest cart.`,
    );
  }

  function handleBuyNow() {
    if (isSoldOut) {
      setActionFeedback("This jersey is currently sold out.");
      return;
    }
    if (!selectedSize) {
      setActionFeedback("Please select a jersey size first.");
      return;
    }
    const cleanName = customName.trim();
    const cleanNumber = customNumber.trim();
    const customPrint =
      cleanName || cleanNumber
        ? { name: cleanName, number: cleanNumber }
        : undefined;

    addItem({
      product,
      size: selectedSize,
      quantity: 1,
      unitPriceBDT: product.priceBDT,
      customPrint,
      openCartDrawer: false,
    });
    router.push("/checkout");
  }

  return (
    <div className="bg-white pb-12">
      {/* Top Breadcrumb bar */}
      <div className="border-b border-line/40 bg-bone/45 py-3">
        <Container>
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted">
            <Link
              href="/"
              className="hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
            >
              Home
            </Link>
            <span aria-hidden="true">/</span>
            <Link
              href="/shop"
              className="hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
            >
              Shop
            </Link>
            <span aria-hidden="true">/</span>
            <Link
              href={`/shop?category=${product.category}`}
              className="hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
            >
              {product.categoryLabel}
            </Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="font-bold text-ink">
              {product.name}
            </span>
          </nav>
        </Container>
      </div>

      {/* Main Product Details Grid */}
      <section aria-labelledby="pdp-product-title" className="pt-8 sm:pt-10 lg:pt-12">
        <Container>
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start lg:gap-10">
            {/* LEFT COLUMN: Product Gallery (Front View + Back View + Live Preview) */}
            <div className="lg:col-span-6">
              <div className="relative aspect-[4/4.2] w-full overflow-hidden rounded-2xl border border-line/50 bg-ink-deep shadow-md">
                {/* Stadium cyan lighting background */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0"
                  style={{
                    backgroundImage:
                      "radial-gradient(85% 80% at 50% 25%, rgba(2,239,240,0.25), rgba(8,32,38,0) 70%), linear-gradient(135deg, rgba(15,40,47,0.96) 0%, rgba(8,32,38,1) 65%, rgba(2,239,240,0.22) 100%)",
                  }}
                />

                {/* Top-left badges */}
                <div className="absolute left-3.5 top-3.5 z-10 flex flex-wrap items-center gap-2 sm:left-4 sm:top-4">
                  <span className="rounded-md bg-cyan px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-storm shadow-xs sm:px-3 sm:text-xs">
                    {product.badge}
                  </span>
                  <span className="hidden rounded-md border border-white/25 bg-ink-deep/80 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-white sm:inline-block">
                    {activeView === "front" ? "Front View" : "Back View (Live Preview)"}
                  </span>
                </div>

                {/* Top-right Front/Back quick switch pill */}
                <div className="absolute right-4 top-4 z-10 flex rounded-lg border border-white/20 bg-ink-deep/80 p-1">
                  <button
                    type="button"
                    onClick={() => setActiveView("front")}
                    aria-pressed={activeView === "front"}
                    className={cn(
                      "jv-press rounded-md px-2.5 py-1 text-xs font-bold uppercase tracking-[0.06em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                      activeView === "front"
                        ? "bg-cyan text-storm"
                        : "text-white hover:text-cyan",
                    )}
                  >
                    Front
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView("back")}
                    aria-pressed={activeView === "back"}
                    className={cn(
                      "jv-press rounded-md px-2.5 py-1 text-xs font-bold uppercase tracking-[0.06em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                      activeView === "back"
                        ? "bg-cyan text-storm"
                        : "text-white hover:text-cyan",
                    )}
                  >
                    Back
                  </button>
                </div>

                {/* Main Product Visual: stacked front & back layers for smooth crossfade + scale */}
                <div className="absolute inset-0">
                  <div
                    className="jv-gallery-layer p-[10%] sm:p-[11%]"
                    data-active={activeView === "front"}
                    aria-hidden={activeView !== "front"}
                  >
                    {hasPhoto && product.imageUrl ? (
                      <div className="relative h-full w-full">
                        <Image
                          src={product.imageUrl}
                          alt={buildProductImageAlt(product)}
                          fill
                          priority
                          sizes="(max-width: 1024px) 100vw, 45vw"
                          className="jv-img-reveal object-contain drop-shadow-[0_22px_36px_rgba(0,0,0,0.6)]"
                          {...imageBlurProps(product.imageUrl, "dark")}
                        />
                      </div>
                    ) : (
                      <JerseyMock
                        uid={`pdp-main-front-${product.id}`}
                        colourway={product.colourway}
                        view="front"
                        className="drop-shadow-[0_22px_36px_rgba(0,0,0,0.6)]"
                      />
                    )}
                  </div>

                  <div
                    className="jv-gallery-layer p-[10%] sm:p-[11%]"
                    data-active={activeView === "back"}
                    aria-hidden={activeView !== "back"}
                  >
                    <JerseyMock
                      uid={`pdp-main-back-${product.id}`}
                      colourway={product.colourway}
                      view="back"
                      customName={customName}
                      customNumber={customNumber}
                      className="drop-shadow-[0_22px_36px_rgba(0,0,0,0.6)]"
                    />
                  </div>
                </div>

                {/* Bottom live customization status bar on image stage */}
                <div className="absolute inset-x-0 bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t border-white/15 bg-ink-deep/85 px-4 py-2.5 text-xs text-white/85 backdrop-blur-xs">
                  <span className="transition-opacity duration-200">
                    {showPhoto
                      ? "Product photograph"
                      : "Placeholder illustration — back print preview"}
                  </span>
                  <motion.span
                    key={`${customName}-${customNumber}`}
                    initial={{ scale: 0.92, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={JV_FLAGSHIP_SPRING}
                    className="jv-print-text inline-block origin-left font-semibold text-cyan"
                  >
                    {customName.trim() || customNumber.trim()
                      ? `Live Back Print: ${customName.trim() || "—"} #${customNumber.trim() || "—"}`
                      : "Enter Name / Number to preview on Back View"}
                  </motion.span>
                </div>
              </div>

              {/* Thumbnail Navigation (Front View & Back View) */}
              <div
                role="group"
                aria-label="Product gallery thumbnails"
                className="mt-4 grid grid-cols-2 gap-3 sm:gap-4"
              >
                {(
                  [
                    {
                      id: "front",
                      title: "Front View",
                      subtitle: hasPhoto
                        ? "Product Photograph"
                        : "Primary Kit Silhouette",
                    },
                    {
                      id: "back",
                      title: "Back View",
                      subtitle: "Live Name & Number Print",
                    },
                  ] as const
                ).map((thumb) => {
                  const selected = activeView === thumb.id;
                  return (
                    <button
                      key={thumb.id}
                      type="button"
                      onClick={() => setActiveView(thumb.id)}
                      aria-pressed={selected}
                      className={cn(
                        "jv-press flex items-center gap-3 rounded-xl border p-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
                        selected
                          ? "border-storm bg-bone/80 ring-2 ring-storm"
                          : "border-line/50 bg-white hover:border-storm",
                      )}
                    >
                      <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-lg bg-ink-deep p-1.5">
                        {thumb.id === "front" && hasPhoto && product.imageUrl ? (
                          <Image
                            src={product.imageUrl}
                            alt={`${product.name} front thumbnail`}
                            fill
                            sizes="56px"
                            className="object-contain p-1"
                            {...imageBlurProps(product.imageUrl, "dark")}
                          />
                        ) : (
                          <JerseyMock
                            uid={`pdp-thumb-${product.id}-${thumb.id}`}
                            colourway={product.colourway}
                            view={thumb.id}
                            customName={customName}
                            customNumber={customNumber}
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-sans text-xs font-bold uppercase tracking-[0.06em] text-ink sm:text-sm">
                          {thumb.title}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-snug text-muted sm:text-xs">
                          {thumb.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* RIGHT COLUMN: Product Information, Size Selection, Customizer, Purchase Actions */}
            <div className="flex flex-col lg:col-span-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-storm px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-cyan">
                  {product.categoryLabel}
                </span>
                <span className="rounded-md border border-line/50 bg-bone px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-soft">
                  {productAvailabilityLabel(product)}
                </span>
              </div>

              <h1
                id="pdp-product-title"
                className="mt-3 font-display text-[clamp(2rem,4vw,3.25rem)] uppercase leading-[0.94] tracking-tight text-ink -skew-x-6"
              >
                {product.name}
              </h1>

              <p className="mt-2 text-sm font-semibold text-muted sm:text-base">
                {productMetaLine(product)}
              </p>

              {/* Price & live availability */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line/50 bg-bone/50 p-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.08em] text-muted">
                    Price
                  </p>
                  <p className="mt-0.5 font-sans text-2xl font-extrabold tracking-tight text-ink tabular-nums sm:text-3xl">
                    {formatBDT(product.priceBDT)}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs font-bold uppercase tracking-[0.08em] text-muted">
                    Inventory Status
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-ink">
                    {productAvailabilityLabel(product)}
                  </p>
                </div>
              </div>

              {/* Product Description */}
              <div className="mt-5">
                <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft">
                  Product Overview
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted sm:text-base">
                  {product.description ||
                    "Match-day jersey in breathable, quick-dry fabric with a regular fit. Full description coming soon."}
                </p>
              </div>

              {/* Size Selection + Size Guide Entry Point */}
              <div className="mt-6 border-t border-line/40 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-[0.08em] text-ink">
                      Select Size:
                    </span>
                    <span
                      id="pdp-selected-size-label"
                      className="text-xs font-extrabold text-accent-text"
                    >
                      {selectedSize ?? "None selected"}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSizeGuideOpen(true)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 py-1 text-xs font-bold uppercase tracking-[0.06em] text-accent-text underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                  >
                    <RulerIcon className="h-4 w-4" />
                    <span>Size Guide</span>
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="Available jersey sizes"
                  className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5"
                >
                  {STOREFRONT_PRODUCT_SIZES.map((sz) => {
                    const isDisabled = !product.sizes.includes(sz);
                    const isSelected = selectedSize === sz && !isDisabled;
                    return (
                      <button
                        key={sz}
                        type="button"
                        disabled={isDisabled}
                        aria-disabled={isDisabled}
                        aria-pressed={isSelected}
                        onClick={() => {
                          if (!isDisabled) {
                            setSelectedSize(sz);
                            setActionFeedback("");
                          }
                        }}
                        className={cn(
                          "jv-press relative inline-flex h-11 items-center justify-center overflow-hidden rounded-lg border text-sm font-bold tracking-wide focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
                          isDisabled
                            ? "cursor-not-allowed border-line/40 bg-bone/60 text-muted/60 opacity-75"
                            : isSelected
                              ? "border-storm text-white shadow-sm"
                              : "border-line-strong/70 bg-white text-ink hover:border-storm hover:bg-bone/60",
                        )}
                      >
                        {/* Shared-layout spring highlight glides to the chosen size. */}
                        {isSelected ? (
                          <motion.span
                            layoutId="pdp-active-size"
                            aria-hidden="true"
                            className="absolute inset-0 bg-storm ring-2 ring-inset ring-cyan/45"
                            transition={JV_PILL_SPRING}
                          />
                        ) : null}
                        <span className="relative z-10">{sz}</span>
                        {/* Out-of-stock variants get a crisp diagonal strike. */}
                        {isDisabled ? (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 z-20"
                            style={{
                              backgroundImage:
                                "linear-gradient(to top right, transparent calc(50% - 0.75px), rgba(120,132,140,0.85) calc(50% - 0.75px), rgba(120,132,140,0.85) calc(50% + 0.75px), transparent calc(50% + 0.75px))",
                            }}
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Live stock note */}
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] text-muted">
                    Sizes shown reflect live stock. Out-of-stock sizes appear disabled.
                  </p>
                </div>
              </div>

              {/* Custom Name & Number Live Customizer */}
              <div className="mt-6 rounded-2xl border border-line/50 bg-bone/40 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="jv-heading-card text-base text-ink">
                      CUSTOM NAME &amp; NUMBER (LIVE PREVIEW)
                    </h2>
                    <p className="mt-0.5 text-xs text-muted">
                      Type below to preview your custom print live on the Back View jersey illustration.
                    </p>
                  </div>
                  {(customName || customNumber) ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomName("");
                        setCustomNumber("");
                        setNameError("");
                        setNumberError("");
                      }}
                      className="text-xs font-bold uppercase tracking-[0.06em] text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                    >
                      Clear Print
                    </button>
                  ) : null}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12">
                  {/* Custom Name Input */}
                  <div className="sm:col-span-8">
                    <label
                      htmlFor="custom-jersey-name"
                      className="flex items-center justify-between text-xs font-bold uppercase tracking-[0.06em] text-ink"
                    >
                      <span>Custom Name (A–Z)</span>
                      <span className="text-[11px] font-medium text-muted">
                        {customName.length}/{MAX_NAME_LENGTH}
                      </span>
                    </label>
                    <input
                      id="custom-jersey-name"
                      name="customName"
                      type="text"
                      value={customName}
                      onChange={(e) => handleNameChange(e.target.value)}
                      placeholder="YOUR NAME"
                      aria-invalid={nameError ? true : undefined}
                      aria-describedby={nameError ? "custom-name-error" : "custom-name-hint"}
                      className="mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-white px-3.5 text-sm font-bold uppercase tracking-wider text-ink placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-placeholder/75 focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
                    />
                    {nameError ? (
                      <p
                        id="custom-name-error"
                        role="alert"
                        className="mt-1 text-xs font-semibold text-danger"
                      >
                        {nameError}
                      </p>
                    ) : (
                      <p id="custom-name-hint" className="mt-1 text-[11px] text-muted">
                        Up to {MAX_NAME_LENGTH} letters. Updates the Back View live.
                      </p>
                    )}
                  </div>

                  {/* Custom Number Input */}
                  <div className="sm:col-span-4">
                    <label
                      htmlFor="custom-jersey-number"
                      className="flex items-center justify-between text-xs font-bold uppercase tracking-[0.06em] text-ink"
                    >
                      <span>Number (0–99)</span>
                      <span className="text-[11px] font-medium text-muted">
                        {customNumber.length}/{MAX_NUMBER_LENGTH}
                      </span>
                    </label>
                    <input
                      id="custom-jersey-number"
                      name="customNumber"
                      type="text"
                      inputMode="numeric"
                      value={customNumber}
                      onChange={(e) => handleNumberChange(e.target.value)}
                      placeholder="00"
                      aria-invalid={numberError ? true : undefined}
                      aria-describedby={numberError ? "custom-number-error" : "custom-number-hint"}
                      className="mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-white px-3.5 text-sm font-bold tracking-wider text-ink placeholder:font-normal placeholder:tracking-normal placeholder:text-placeholder/75 focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
                    />
                    {numberError ? (
                      <p
                        id="custom-number-error"
                        role="alert"
                        className="mt-1 text-xs font-semibold text-danger"
                      >
                        {numberError}
                      </p>
                    ) : (
                      <p id="custom-number-hint" className="mt-1 text-[11px] text-muted">
                        1–2 digits only.
                      </p>
                    )}
                  </div>
                </div>

                {/* Live Jersey-Back SVG Preview (zero CLS across 375px & desktop) */}
                <JerseyBackPreview
                  customName={customName}
                  customNumber={customNumber}
                  clubLabel={product.club}
                  className="mt-4"
                />
              </div>

              {/* Purchase Actions: Add to Cart, Buy Now, Wishlist */}
              <div ref={ctaGroupRef} className="mt-6 flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={handleAddToCart}
                  disabled={isSoldOut || isAdding}
                  aria-busy={isAdding || undefined}
                  className={cn(
                    "jv-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg px-6 text-sm font-bold uppercase tracking-[0.08em] shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2 sm:w-auto sm:flex-1",
                    isSoldOut
                      ? "cursor-not-allowed bg-bone text-muted"
                      : justAdded
                        ? "bg-storm text-white ring-2 ring-cyan/50"
                        : "bg-cyan text-storm hover:brightness-95",
                  )}
                >
                  {justAdded && !isSoldOut ? (
                    <CheckIcon className="h-4 w-4 shrink-0 text-cyan" />
                  ) : null}
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={
                        isSoldOut
                          ? "sold-out"
                          : justAdded
                            ? "added"
                            : "add"
                      }
                      initial={{ y: 8, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      exit={{ y: -8, opacity: 0 }}
                      transition={{ duration: 0.22, ease: JV_FLAGSHIP_EASE }}
                      className="inline-block"
                    >
                      {isSoldOut
                        ? "SOLD OUT"
                        : justAdded
                          ? "ADDED TO BAG"
                          : "ADD TO CART"}
                    </motion.span>
                  </AnimatePresence>
                </button>

                <button
                  type="button"
                  onClick={handleBuyNow}
                  disabled={isSoldOut}
                  className={cn(
                    "jv-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg px-6 text-sm font-bold uppercase tracking-[0.08em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2 sm:w-auto sm:flex-1",
                    isSoldOut
                      ? "cursor-not-allowed border border-line/50 bg-bone text-muted"
                      : "bg-storm text-white hover:bg-ink-soft",
                  )}
                >
                  {isSoldOut ? "UNAVAILABLE" : "BUY NOW"}
                </button>

                <button
                  type="button"
                  onClick={() => setWished((prev) => !prev)}
                  aria-pressed={wished}
                  aria-label={wished ? "Remove from Wishlist" : "Add to Wishlist"}
                  className={cn(
                    "jv-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg border px-4 text-xs font-bold uppercase tracking-[0.06em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text sm:w-auto",
                    wished
                      ? "border-storm bg-cyan text-storm"
                      : "border-line-strong bg-white text-ink hover:bg-bone",
                  )}
                >
                  <HeartIcon filled={wished} />
                  <span>
                    {wished ? "Wishlisted" : "Wishlist"}
                  </span>
                </button>
              </div>

              {/* Compact micro-trust strip (Phase 2): brand's actual policies */}
              <div
                role="list"
                aria-label="Purchase assurances"
                className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-line/50 bg-bone/40 px-2.5 py-3 sm:px-4"
              >
                <div role="listitem" className="flex flex-col items-center gap-1.5 text-center">
                  <ShieldTrustIcon className="h-5 w-5 shrink-0 text-accent-text" />
                  <span className="text-[10px] font-bold uppercase leading-tight tracking-[0.04em] text-ink sm:text-[11px]">
                    Player-Grade Quality
                  </span>
                </div>
                <div
                  role="listitem"
                  className="flex flex-col items-center gap-1.5 border-x border-line/40 text-center"
                >
                  <PrintTrustIcon className="h-5 w-5 shrink-0 text-accent-text" />
                  <span className="text-[10px] font-bold uppercase leading-tight tracking-[0.04em] text-ink sm:text-[11px]">
                    Custom Name &amp; Number
                  </span>
                </div>
                <div role="listitem" className="flex flex-col items-center gap-1.5 text-center">
                  <TruckTrustIcon className="h-5 w-5 shrink-0 text-accent-text" />
                  <span className="text-[10px] font-bold uppercase leading-tight tracking-[0.04em] text-ink sm:text-[11px]">
                    Nationwide Delivery &amp; COD
                  </span>
                </div>
              </div>

              {/* Frontend Interaction Feedback Alert */}
              {actionFeedback ? (
                <div
                  key={actionFeedback}
                  role="status"
                  aria-live="polite"
                  className="jv-feedback-enter mt-4 rounded-xl border border-storm/30 bg-ink-deep px-4 py-3 text-xs leading-relaxed text-white"
                >
                  <span className="font-bold uppercase tracking-[0.06em] text-cyan">
                    Cart{" "}
                  </span>
                  {actionFeedback}
                </div>
              ) : null}

              {/* Live catalogue note */}
              <div className="mt-5 rounded-lg border border-line/40 bg-bone/60 px-4 py-3">
                <p className="border-l-2 border-cyan pl-3 text-xs font-medium leading-relaxed text-ink-soft">
                  Price, sizes and stock are read live from the Jersey Valley
                  catalogue. Delivery is ৳70 inside Sylhet and ৳120 outside
                  Sylhet, confirmed at checkout.
                </p>
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* Related Products Section: YOU MAY ALSO LIKE */}
      <section
        aria-labelledby="related-products-heading"
        className="mt-16 border-t border-line/40 pt-14 sm:mt-20 sm:pt-16"
      >
        <Container>
          <Reveal>
            <SectionHeading
              headingId="related-products-heading"
              align="left"
              eyebrow="RELATED JERSEYS"
              title="YOU MAY"
              accentTitle="ALSO LIKE"
              description="More jerseys from the same category."
            />
          </Reveal>

          <ProductGrid
            products={relatedProducts}
            variant="shop"
            staggerReveal
            className="mt-8 xl:grid-cols-4"
          />
        </Container>
      </section>

      {/* Size Guide Modal */}
      <SizeGuideModal
        open={sizeGuideOpen}
        onClose={() => setSizeGuideOpen(false)}
      />

      {/* Sticky Mobile Action Bar (< md only): appears when the primary CTA
          scrolls out of view; uses the exact same validation & cart handler. */}
      <motion.div
        aria-hidden={!stickyBarVisible}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/15 bg-ink-deep/90 text-white backdrop-blur-md md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        initial={false}
        animate={{ y: stickyBarVisible ? "0%" : "110%" }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mx-auto flex max-w-[var(--layout-max)] items-center gap-3 px-4 py-2.5">
          <span className="relative flex h-12 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/15 bg-white/5 p-1">
            {product.imageUrl ? (
              <Image
                src={product.imageUrl}
                alt={buildProductImageAlt(product)}
                fill
                sizes="40px"
                className="object-contain p-1"
                {...imageBlurProps(product.imageUrl, "dark")}
              />
            ) : (
              <JerseyMock
                uid={`pdp-sticky-${product.id}`}
                colourway={product.colourway}
                className="h-full w-full"
              />
            )}
          </span>

          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-bold text-white">
              {product.name}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5">
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-cyan">
                Size: {selectedSize ?? "—"}
              </span>
              <span className="text-xs font-extrabold tabular-nums text-white">
                {formatBDT(product.priceBDT)}
              </span>
            </span>
          </span>

          <button
            type="button"
            onClick={handleAddToCart}
            disabled={isSoldOut || isAdding}
            className={cn(
              "jv-press inline-flex h-11 shrink-0 items-center justify-center rounded-lg px-4 text-xs font-bold uppercase tracking-[0.06em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
              isSoldOut
                ? "cursor-not-allowed bg-white/10 text-white/50"
                : justAdded
                  ? "bg-white text-storm"
                  : "bg-cyan text-storm hover:brightness-95",
            )}
          >
            {isSoldOut ? "SOLD OUT" : justAdded ? "ADDED ✓" : "ADD TO CART"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

export default ProductDetailsClient;
