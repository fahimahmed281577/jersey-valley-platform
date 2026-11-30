import { NextResponse, after } from "next/server";
import { sendOrderConfirmationEmail } from "@/lib/email-service";
import { extractCookieValue, sendMetaCapiEvent } from "@/lib/meta-capi";
import { processOrderSubmission } from "@/lib/server/order-service";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";
import { resolveCanonicalPublicOrigin } from "@/lib/site-url";

/**
 * Phase 8 — post-order marketing side effects.
 *
 * The customer receipt is returned FIRST. Meta CAPI Purchase + the branded Resend
 * confirmation email run inside `after()`, which executes once the response has
 * been flushed (backed by the platform's `waitUntil`). A slow or unreachable Meta
 * Graph / Resend endpoint therefore can never delay or fail a live checkout.
 */
export async function POST(request: Request) {
  try {
    const payload = await request.json();
    const result = await processOrderSubmission(payload);

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          fieldErrors: result.fieldErrors,
        },
        { status: result.status },
      );
    }

    const receipt = result.receipt;
    const purchaseEventId = receipt.orderNumber;

    if (receipt.mode === "live_supabase" && !receipt.isDemonstrationPreview) {
      // Capture request-scoped values now: raw request headers are not guaranteed
      // to be readable inside the post-response callback.
      const clientIp =
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        request.headers.get("x-real-ip")?.trim() ||
        undefined;
      const userAgent = request.headers.get("user-agent") || undefined;
      const cookieHeader = request.headers.get("cookie");
      const fbp = extractCookieValue(cookieHeader, "_fbp");
      const fbc = extractCookieValue(cookieHeader, "_fbc");
      const customerEmail =
        typeof (payload as { customer?: { email?: unknown } })?.customer
          ?.email === "string"
          ? (payload as { customer: { email: string } }).customer.email.trim()
          : undefined;

      const capiInput = {
        eventName: "Purchase" as const,
        eventId: purchaseEventId,
        eventSourceUrl: `${resolveCanonicalPublicOrigin()}/checkout`,
        valueBDT: receipt.totals.totalBDT ?? 0,
        contentIds: receipt.items.map((i) => i.productId),
        numItems: receipt.totals.itemCount,
        customer: {
          phone: receipt.customer.orderPhone,
          email: customerEmail,
          fullName: receipt.customer.customerName,
          city: receipt.customer.deliveryZoneLabel,
        },
        clientIpAddress: clientIp,
        clientUserAgent: userAgent,
        fbp,
        fbc,
      };

      const emailInput = customerEmail
        ? {
            toEmail: customerEmail,
            orderNumber: receipt.orderNumber,
            customerName: receipt.customer.customerName,
            orderPhone: receipt.customer.orderPhone,
            deliveryAddress: receipt.customer.deliveryAddress,
            deliveryZoneLabel: receipt.customer.deliveryZoneLabel,
            paymentMethodLabel: receipt.paymentMethod,
            paymentStatusLabel:
              receipt.paymentStatus === "pending_verification"
                ? "Pending Verification"
                : receipt.paymentStatus === "verified"
                  ? "Verified"
                  : "Cash on Delivery",
            subtotalBDT: receipt.totals.subtotalBDT ?? 0,
            bundleDiscountBDT: receipt.totals.bundleDiscountBDT,
            couponCode: receipt.totals.couponCode,
            couponDiscountBDT: receipt.totals.couponDiscountBDT,
            deliveryChargeBDT: receipt.totals.deliveryChargeBDT,
            totalBDT: receipt.totals.totalBDT ?? 0,
            items: receipt.items.map((item) => ({
              name: item.name,
              size: item.size,
              quantity: item.quantity,
              lineSubtotalBDT: item.lineSubtotalBDT ?? 0,
              customName: item.customPrint?.name,
              customNumber: item.customPrint?.number,
            })),
          }
        : null;

      after(async () => {
        try {
          // CMS overrides (pixel ID / CAPI test event code) are read here so the
          // settings lookup does not sit on the checkout hot path.
          const settings = await fetchSiteSettings().catch(() => null);

          await Promise.allSettled([
            sendMetaCapiEvent({
              ...capiInput,
              pixelIdOverride: settings?.operations.metaPixelId || undefined,
              testEventCode: settings?.operations.metaTestEventCode || undefined,
            }),
            emailInput ? sendOrderConfirmationEmail(emailInput) : Promise.resolve(),
          ]);
        } catch {
          // Marketing side effects must never surface to the customer.
        }
      });
    }

    return NextResponse.json(
      { receipt, purchaseEventId },
      { status: result.status },
    );
  } catch {
    return NextResponse.json(
      { error: "Malformed order request payload." },
      { status: 400 },
    );
  }
}
