import type { Metadata } from "next";
import { CheckoutClient } from "@/components/checkout/CheckoutClient";

export const metadata: Metadata = {
  title: "Guest Checkout",
  description:
    "Guest checkout with Cash on Delivery across Inside Sylhet (৳70) and Outside Sylhet (৳120) at Jersey Valley.",
  robots: { index: false, follow: false },
};

export default function CheckoutPage() {
  return <CheckoutClient />;
}
