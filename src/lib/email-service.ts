import "server-only";

import { resolveCanonicalPublicOrigin } from "@/lib/site-url";

/**
 * Jersey Valley — Branded Transactional Email Service (Resend)
 * ---------------------------------------------------------------------------
 * - Reads `RESEND_API_KEY` and optional `RESEND_FROM_EMAIL` strictly server-side.
 * - Escapes every user-supplied field against HTML/script injection.
 * - Safely no-ops when `RESEND_API_KEY` or recipient email is absent.
 */

const DEFAULT_FROM_EMAIL = "Jersey Valley <orders@jerseyvalley.shop>";

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function escapeEmailHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type OrderConfirmationEmailInput = {
  toEmail: string;
  orderNumber: string;
  customerName: string;
  orderPhone: string;
  deliveryAddress: string;
  deliveryZoneLabel: string;
  paymentMethodLabel: string;
  paymentStatusLabel: string;
  subtotalBDT: number;
  bundleDiscountBDT?: number;
  couponCode?: string;
  couponDiscountBDT?: number;
  deliveryChargeBDT: number;
  totalBDT: number;
  items: Array<{
    name: string;
    size: string;
    quantity: number;
    lineSubtotalBDT: number;
    customName?: string;
    customNumber?: string;
  }>;
};

export function buildOrderConfirmationEmailHtml(
  input: OrderConfirmationEmailInput,
): string {
  const siteUrl = resolveCanonicalPublicOrigin();
  const trackUrl = `${siteUrl}/track-order`;

  const itemsRows = input.items
    .map((item) => {
      const printText =
        item.customName || item.customNumber
          ? `<div style="margin-top:4px;font-size:11px;color:#0F282F;font-weight:700;">Custom Print: ${escapeEmailHtml(
              [
                item.customName ? item.customName.toUpperCase() : "",
                item.customNumber ? `#${item.customNumber}` : "",
              ]
                .filter(Boolean)
                .join(" "),
            )}</div>`
          : "";
      return `
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #e2e8f0;font-size:13px;color:#0f172a;">
            <strong>${escapeEmailHtml(item.name)}</strong>
            <div style="font-size:12px;color:#475569;">Size ${escapeEmailHtml(item.size)} · Qty ${item.quantity}</div>
            ${printText}
          </td>
          <td style="padding:10px 0;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:700;color:#0f172a;text-align:right;white-space:nowrap;">
            ৳${Math.max(0, Math.round(item.lineSubtotalBDT))}
          </td>
        </tr>`;
    })
    .join("");

  const bundleRow =
    input.bundleDiscountBDT && input.bundleDiscountBDT > 0
      ? `<tr><td style="padding:4px 0;font-size:13px;color:#047857;">Bundle Savings</td><td style="padding:4px 0;font-size:13px;font-weight:700;color:#047857;text-align:right;">-৳${Math.round(input.bundleDiscountBDT)}</td></tr>`
      : "";

  const couponRow =
    input.couponDiscountBDT && input.couponDiscountBDT > 0
      ? `<tr><td style="padding:4px 0;font-size:13px;color:#047857;">Promo (${escapeEmailHtml(input.couponCode ?? "")})</td><td style="padding:4px 0;font-size:13px;font-weight:700;color:#047857;text-align:right;">-৳${Math.round(input.couponDiscountBDT)}</td></tr>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#f4f4f1;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background:#0F282F;padding:24px 28px;border-bottom:4px solid #02EFF0;">
              <div style="font-size:22px;font-weight:900;letter-spacing:1px;color:#ffffff;text-transform:uppercase;">JERSEY VALLEY</div>
              <div style="margin-top:4px;font-size:12px;font-weight:700;color:#02EFF0;text-transform:uppercase;letter-spacing:1.2px;">Order Confirmation</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px;">
              <p style="margin:0 0 12px;font-size:15px;">Assalamu Alaikum <strong>${escapeEmailHtml(input.customerName)}</strong>,</p>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
                Thank you for ordering from Jersey Valley! Your order <strong>${escapeEmailHtml(input.orderNumber)}</strong> has been received and will be confirmed shortly.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0;background:#f8fafc;border-radius:8px;padding:12px 16px;">
                <tr>
                  <td style="font-size:12px;color:#64748b;text-transform:uppercase;font-weight:700;">Delivery Details</td>
                </tr>
                <tr>
                  <td style="padding-top:6px;font-size:13px;color:#0f172a;line-height:1.5;">
                    ${escapeEmailHtml(input.deliveryAddress)} (${escapeEmailHtml(input.deliveryZoneLabel)})<br/>
                    Phone: <strong>${escapeEmailHtml(input.orderPhone)}</strong><br/>
                    Payment: <strong>${escapeEmailHtml(input.paymentMethodLabel)}</strong> (${escapeEmailHtml(input.paymentStatusLabel)})
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;">
                ${itemsRows}
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:14px;">
                <tr><td style="padding:4px 0;font-size:13px;color:#475569;">Subtotal</td><td style="padding:4px 0;font-size:13px;font-weight:700;text-align:right;">৳${Math.round(input.subtotalBDT)}</td></tr>
                ${bundleRow}
                ${couponRow}
                <tr><td style="padding:4px 0;font-size:13px;color:#475569;">Delivery Charge</td><td style="padding:4px 0;font-size:13px;font-weight:700;text-align:right;">${input.deliveryChargeBDT === 0 ? "FREE" : `৳${Math.round(input.deliveryChargeBDT)}`}</td></tr>
                <tr><td style="padding:10px 0 0;border-top:2px solid #0F282F;font-size:15px;font-weight:900;color:#0F282F;">Final Total</td><td style="padding:10px 0 0;border-top:2px solid #0F282F;font-size:18px;font-weight:900;color:#0F282F;text-align:right;">৳${Math.round(input.totalBDT)}</td></tr>
              </table>

              <div style="margin-top:24px;text-align:center;">
                <a href="${escapeEmailHtml(trackUrl)}" style="display:inline-block;background:#02EFF0;color:#0F282F;font-weight:900;font-size:13px;text-transform:uppercase;letter-spacing:1px;padding:12px 24px;border-radius:8px;text-decoration:none;">Track Your Order</a>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export type OrderShippedEmailInput = {
  toEmail: string;
  orderNumber: string;
  customerName: string;
  courierName: string;
  trackingCode: string;
};

export function buildOrderShippedEmailHtml(input: OrderShippedEmailInput): string {
  const siteUrl = resolveCanonicalPublicOrigin();
  const trackUrl = `${siteUrl}/track-order`;

  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#f4f4f1;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background:#0F282F;padding:24px 28px;border-bottom:4px solid #02EFF0;">
              <div style="font-size:22px;font-weight:900;letter-spacing:1px;color:#ffffff;text-transform:uppercase;">JERSEY VALLEY</div>
              <div style="margin-top:4px;font-size:12px;font-weight:700;color:#02EFF0;text-transform:uppercase;letter-spacing:1.2px;">Your Order Has Shipped</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px;">
              <p style="margin:0 0 12px;font-size:15px;">Great news, <strong>${escapeEmailHtml(input.customerName)}</strong>!</p>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
                Your Jersey Valley order <strong>${escapeEmailHtml(input.orderNumber)}</strong> has been handed over to our courier partner.
              </p>

              <div style="background:#0F282F;color:#ffffff;border-radius:8px;padding:16px 20px;margin:16px 0;">
                <div style="font-size:11px;font-weight:700;color:#02EFF0;text-transform:uppercase;letter-spacing:1px;">${escapeEmailHtml(input.courierName)} Tracking Code</div>
                <div style="margin-top:4px;font-family:monospace;font-size:20px;font-weight:900;color:#ffffff;">${escapeEmailHtml(input.trackingCode)}</div>
              </div>

              <div style="margin-top:24px;text-align:center;">
                <a href="${escapeEmailHtml(trackUrl)}" style="display:inline-block;background:#02EFF0;color:#0F282F;font-weight:900;font-size:13px;text-transform:uppercase;letter-spacing:1px;padding:12px 24px;border-radius:8px;text-decoration:none;">Track Your Order</a>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ sent: boolean }> {
  const apiKey = process.env.RESEND_API_KEY?.trim() ?? "";
  const to = params.to.trim();
  if (!apiKey || !to || !to.includes("@")) {
    return { sent: false };
  }

  const from = process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM_EMAIL;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: params.subject,
        html: params.html,
      }),
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    return { sent: res.ok };
  } catch {
    return { sent: false };
  }
}

export async function sendOrderConfirmationEmail(
  input: OrderConfirmationEmailInput,
): Promise<{ sent: boolean }> {
  return sendResendEmail({
    to: input.toEmail,
    subject: `Order Confirmed: ${input.orderNumber} — Jersey Valley`,
    html: buildOrderConfirmationEmailHtml(input),
  });
}

export async function sendOrderShippedEmail(
  input: OrderShippedEmailInput,
): Promise<{ sent: boolean }> {
  return sendResendEmail({
    to: input.toEmail,
    subject: `Shipped: ${input.orderNumber} (${input.courierName}) — Jersey Valley`,
    html: buildOrderShippedEmailHtml(input),
  });
}
