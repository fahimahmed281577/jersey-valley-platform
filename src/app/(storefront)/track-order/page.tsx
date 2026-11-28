import { Suspense } from "react";
import type { Metadata } from "next";
import { TrackOrderClient } from "@/components/track-order/TrackOrderClient";
import { Container } from "@/components/ui/Container";

export const metadata: Metadata = {
  title: "Track Order",
  description:
    "Track your Jersey Valley order status using your Order ID and checkout phone number (order_phone).",
  robots: { index: false, follow: false },
};

export default function TrackOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16">
          <Container>
            <p className="font-display text-2xl uppercase text-ink">
              Loading Order Tracker...
            </p>
          </Container>
        </div>
      }
    >
      <TrackOrderClient />
    </Suspense>
  );
}
