export type PaymentMethodCode = "COD" | "BKASH" | "NAGAD";

export type PaymentStatus =
  | "unpaid"
  | "pending_verification"
  | "verified"
  | "rejected";

export type PaymentAccountType = "Personal" | "Merchant" | "Agent";

export type PaymentMethodConfig = {
  code: PaymentMethodCode;
  label: string;
  shortLabel: string;
  tagline: string;
  requiresManualProof: boolean;
  /** Only populated for BKASH / NAGAD. Never fabricated in live mode. */
  number?: string;
  accountType?: PaymentAccountType;
  isDemoPlaceholder?: boolean;
};

export const VALID_PAYMENT_METHODS: readonly PaymentMethodCode[] = [
  "COD",
  "BKASH",
  "NAGAD",
];

export const VALID_PAYMENT_STATUSES: readonly PaymentStatus[] = [
  "unpaid",
  "pending_verification",
  "verified",
  "rejected",
];

export const ALLOWED_PROOF_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const MAX_PAYMENT_PROOF_BYTES = 1024 * 1024; // 1 MB server hard ceiling
export const TARGET_COMPRESSED_PROOF_BYTES = 300 * 1024; // 300 KB client target

const TRX_ID_PATTERN = /^[A-Z0-9]{6,24}$/;

const DEMO_BKASH_NUMBER = "01700-000000 (Demo)";
const DEMO_NAGAD_NUMBER = "01800-000000 (Demo)";

function normalizeAccountType(raw?: string): PaymentAccountType {
  const cleaned = (raw ?? "").trim().toLowerCase();
  if (cleaned === "merchant") return "Merchant";
  if (cleaned === "agent") return "Agent";
  return "Personal";
}

export function isValidPaymentMethod(value: unknown): value is PaymentMethodCode {
  return (
    typeof value === "string" &&
    (VALID_PAYMENT_METHODS as readonly string[]).includes(value)
  );
}

export function isValidPaymentStatus(value: unknown): value is PaymentStatus {
  return (
    typeof value === "string" &&
    (VALID_PAYMENT_STATUSES as readonly string[]).includes(value)
  );
}

export function normalizeTrxId(raw: string): string {
  return raw.trim().replace(/\s+/g, "").toUpperCase();
}

export function isValidTrxId(raw: string): boolean {
  return TRX_ID_PATTERN.test(normalizeTrxId(raw));
}

export function isManualMfsMethod(method: PaymentMethodCode): boolean {
  return method === "BKASH" || method === "NAGAD";
}

export function formatPaymentMethodLabel(
  method: PaymentMethodCode | "Cash on Delivery" | string,
): string {
  const upper = String(method).trim().toUpperCase();
  if (upper === "BKASH") return "bKash";
  if (upper === "NAGAD") return "Nagad";
  return "Cash on Delivery";
}

export function formatPaymentStatusLabel(
  status: PaymentStatus | undefined,
  method: PaymentMethodCode | "Cash on Delivery" | string,
): string {
  if (method === "COD" || method === "Cash on Delivery") {
    return status === "verified" ? "Payment Verified" : "Pay on Delivery";
  }
  switch (status) {
    case "verified":
      return "Payment Verified";
    case "rejected":
      return "Payment Rejected";
    case "pending_verification":
      return "Payment Pending Verification";
    default:
      return "Payment Pending Verification";
  }
}

/**
 * Returns the available payment methods strictly driven by environment variables.
 * - `COD` is always available.
 * - In live mode (`isDemoMode = false`), `BKASH` and `NAGAD` are ONLY included
 *   when `NEXT_PUBLIC_BKASH_NUMBER` / `NEXT_PUBLIC_NAGAD_NUMBER` are configured.
 * - In Demo Mode (`isDemoMode = true`), clearly labeled demo placeholders allow
 *   full end-to-end UI and validation testing without fabricating real numbers.
 */
export type PaymentCmsOverrides = {
  bkashNumber?: string;
  bkashAccountType?: PaymentAccountType;
  nagadNumber?: string;
  nagadAccountType?: PaymentAccountType;
};

export function getAvailablePaymentMethods(
  isDemoMode: boolean,
  cmsOverrides?: PaymentCmsOverrides,
): PaymentMethodConfig[] {
  const methods: PaymentMethodConfig[] = [
    {
      code: "COD",
      label: "Cash on Delivery",
      shortLabel: "COD",
      tagline: "Pay cash at your doorstep when your jersey arrives",
      requiresManualProof: false,
    },
  ];

  const bkashNumber =
    cmsOverrides?.bkashNumber?.trim() ||
    process.env.NEXT_PUBLIC_BKASH_NUMBER?.trim() ||
    "";
  const bkashType = normalizeAccountType(
    cmsOverrides?.bkashAccountType ?? process.env.NEXT_PUBLIC_BKASH_ACCOUNT_TYPE,
  );
  if (bkashNumber) {
    methods.push({
      code: "BKASH",
      label: "bKash",
      shortLabel: "bKash",
      tagline: `Send Money (${bkashType}) & upload TrxID screenshot`,
      requiresManualProof: true,
      number: bkashNumber,
      accountType: bkashType,
      isDemoPlaceholder: false,
    });
  } else if (isDemoMode) {
    methods.push({
      code: "BKASH",
      label: "bKash",
      shortLabel: "bKash",
      tagline: "Demo placeholder — test manual bKash verification flow",
      requiresManualProof: true,
      number: DEMO_BKASH_NUMBER,
      accountType: bkashType,
      isDemoPlaceholder: true,
    });
  }

  const nagadNumber =
    cmsOverrides?.nagadNumber?.trim() ||
    process.env.NEXT_PUBLIC_NAGAD_NUMBER?.trim() ||
    "";
  const nagadType = normalizeAccountType(
    cmsOverrides?.nagadAccountType ?? process.env.NEXT_PUBLIC_NAGAD_ACCOUNT_TYPE,
  );
  if (nagadNumber) {
    methods.push({
      code: "NAGAD",
      label: "Nagad",
      shortLabel: "Nagad",
      tagline: `Send Money (${nagadType}) & upload TrxID screenshot`,
      requiresManualProof: true,
      number: nagadNumber,
      accountType: nagadType,
      isDemoPlaceholder: false,
    });
  } else if (isDemoMode) {
    methods.push({
      code: "NAGAD",
      label: "Nagad",
      shortLabel: "Nagad",
      tagline: "Demo placeholder — test manual Nagad verification flow",
      requiresManualProof: true,
      number: DEMO_NAGAD_NUMBER,
      accountType: nagadType,
      isDemoPlaceholder: true,
    });
  }

  return methods;
}
