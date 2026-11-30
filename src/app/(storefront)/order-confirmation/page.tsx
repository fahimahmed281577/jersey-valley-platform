import { Suspense } from "react";
import type { Metadata } from "next";
import { OrderTicketReceipt } from "@/components/checkout/OrderTicketReceipt";

export const metadata: Metadata = {
  title: "Order Confirmed",
  description:
    "Your Jersey Valley order receipt: order reference, jerseys, bundle savings, delivery and total payable.",
  robots: { index: false, follow: false },
};

export default function OrderConfirmationPage() {
  return (
    <Suspense
      fallback={
        <div
          className="pb-16 pt-24 sm:pt-28"
          style={{ backgroundColor: "#FBF9F5" }}
        >
          <div className="mx-auto w-full max-w-[460px] px-4 sm:px-0">
            <div className="jv-skeleton h-[560px] w-full rounded-[28px]" />
          </div>
        </div>
      }
    >
      <OrderTicketReceipt />
    </Suspense>
  );
}
