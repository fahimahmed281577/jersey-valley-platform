import type { Metadata } from "next";
import { CartPageClient } from "@/components/cart/CartPageClient";

export const metadata: Metadata = {
  title: "Your Cart",
  description:
    "Review your selected football jerseys, sizes, custom name & number prints, and Sylhet / Nationwide Cash on Delivery charges.",
  robots: { index: false, follow: false },
};

export default function CartPage() {
  return <CartPageClient />;
}
