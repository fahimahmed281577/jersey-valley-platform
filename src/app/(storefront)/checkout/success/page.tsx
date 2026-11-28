import { Suspense } from "react";
import type { Metadata } from "next";
import { OrderConfirmationClient } from "@/components/checkout/OrderConfirmationClient";
import { Container } from "@/components/ui/Container";

export const metadata: Metadata = {
  title: "Order Confirmation",
  description:
    "Review your Jersey Valley order summary, Order Reference ID, and order_phone tracking identifier.",
  robots: { index: false, follow: false },
};

export default function OrderConfirmationPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16">
          <Container>
            <p className="font-display text-2xl uppercase text-ink">
              Loading Order Summary...
            </p>
          </Container>
        </div>
      }
    >
      <OrderConfirmationClient />
    </Suspense>
  );
}
