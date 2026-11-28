import Link from "next/link";
import { Container } from "@/components/ui/Container";
import { BRAND } from "@/lib/brand";
import { getDeliveryChargeBDT } from "@/lib/delivery";
import { formatBDT } from "@/lib/money";

function FooterLogoMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 44 36"
      fill="none"
      className={className}
    >
      <path
        d="M5 4H18L13.5 24.5C12.8 27.8 10.2 30 6.5 30H2L3.5 23.5H6.2C7.6 23.5 8.5 22.8 8.8 21.4L11.5 9.5H3.8L5 4Z"
        fill="#02EFF0"
      />
      <path
        d="M19.5 4H26.2L27.8 20.5L36.5 4H43.2L29.5 30H22.2L19.5 4Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

/**
 * Storefront Footer — Jersey Valley.
 * Contains strictly verified brand, navigation, and delivery information
 * (zero invented contact details, addresses, social URLs, or claims).
 */
export function Footer() {
  const insideSylhet = formatBDT(getDeliveryChargeBDT("inside_sylhet"));
  const outsideSylhet = formatBDT(getDeliveryChargeBDT("outside_sylhet"));

  return (
    <footer
      aria-label="Storefront footer"
      className="border-t border-white/10 bg-ink-deep text-white"
    >
      <Container className="py-10 sm:py-12">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {/* Brand Identity */}
          <div className="min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
              aria-label="Jersey Valley — home"
            >
              <FooterLogoMark className="h-7 w-9 shrink-0" />
              <span className="flex flex-col font-display text-base uppercase leading-[0.88] tracking-normal text-white -skew-x-6">
                <span>JERSEY</span>
                <span>VALLEY</span>
              </span>
            </Link>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-white/75">
              {BRAND.tagline}
            </p>
          </div>

          {/* Navigation */}
          <nav aria-label="Footer navigation" className="min-w-0">
            <h2 className="font-display text-base uppercase tracking-wide text-cyan -skew-x-6">
              Storefront
            </h2>
            <ul className="mt-3 flex flex-col gap-2.5 text-sm">
              <li>
                <Link
                  href="/shop"
                  className="text-white/85 transition-colors hover:text-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
                >
                  Shop
                </Link>
              </li>
              <li>
                <Link
                  href="/track-order"
                  className="text-white/85 transition-colors hover:text-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
                >
                  Track Order
                </Link>
              </li>
            </ul>
          </nav>

          {/* Delivery & Payment */}
          <div className="min-w-0">
            <h2 className="font-display text-base uppercase tracking-wide text-cyan -skew-x-6">
              Delivery &amp; Payment
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-white/80">
              <li>Cash on Delivery (COD) nationwide across Bangladesh</li>
              <li>
                Inside Sylhet:{" "}
                <span className="font-semibold text-white">{insideSylhet}</span>
              </li>
              <li>
                Outside Sylhet:{" "}
                <span className="font-semibold text-white">{outsideSylhet}</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 border-t border-white/10 pt-5 text-xs text-white/60">
          <p>&copy; 2026 {BRAND.name}. All rights reserved.</p>
        </div>
      </Container>
    </footer>
  );
}

export default Footer;
