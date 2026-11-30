import { NextResponse } from "next/server";
import { sendOrderConfirmationEmail } from "@/lib/email-service";
import { extractCookieValue, sendMetaCapiEvent } from "@/lib/meta-capi";
import { processOrderSubmission } from "@/lib/server/order-service";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";
import { resolveCanonicalPublicOrigin } from "@/lib/site-url";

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

    // Non-blocking Server-Side Meta CAPI Purchase event + Branded Resend Confirmation Email
    if (receipt.mode === "live_supabase" && !receipt.isDemonstrationPreview) {
      const settings = await fetchSiteSettings().catch(() => null);
      const clientIp =
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        request.headers.get("x-real-ip")?.trim() ||
        undefined;
      const userAgent = request.headers.get("user-agent") || undefined;
      const cookieHeader = request.headers.get("cookie");
      const fbp = extractCookieValue(cookieHeader, "_fbp");
      const fbc = extractCookieValue(cookieHeader, "_fbc");
      const customerEmail =
        typeof (payload as { customer?: { email?: unknown } })?.customer?.email ===
        "string"
          ? (payload as { customer: { email: string } }).customer.email.trim()
          : undefined;

      await sendMetaCapiEvent({
        eventName: "Purchase",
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
        pixelIdOverride: settings?.operations.metaPixelId || undefined,
        testEventCode: settings?.operations.metaTestEventCode || undefined,
      }).catch(() => {});

      if (customerEmail) {
        await sendOrderConfirmationEmail({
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
        }).catch(() => {});
      }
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
