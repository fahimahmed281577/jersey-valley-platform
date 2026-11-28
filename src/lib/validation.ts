import { PRODUCT_SIZES, type ProductSize } from "@/lib/brand";
import { isValidDeliveryZone, type DeliveryZone } from "@/lib/delivery";

export const MAX_QTY_PER_LINE = 10;
export const MAX_CUSTOM_NAME_LEN = 12;
export const MAX_CUSTOM_NUMBER_LEN = 2;

const CUSTOM_NAME_REGEX = /^[A-Za-z .'-]*$/;
const CUSTOM_NUMBER_REGEX = /^[0-9]*$/;
const BD_PHONE_CANONICAL_REGEX = /^01[3-9][0-9]{8}$/;
const ORDER_NUMBER_REGEX = /^JV-(?:DEMO-)?[0-9]{6}-[A-Z0-9]{4,6}$/i;

export function isValidProductSize(value: unknown): value is ProductSize {
  return (
    typeof value === "string" &&
    (PRODUCT_SIZES as readonly string[]).includes(value)
  );
}

/**
 * Normalizes a Bangladesh mobile phone number into canonical 11-digit
 * `01XXXXXXXXX` format used as `order_phone`.
 * Accepts `01712345678`, `+8801712345678`, `8801712345678`, and spaces/hyphens.
 */
export function normalizeBangladeshPhone(raw: string): string {
  const digitsAndPlus = raw.trim().replace(/[\s()-]/g, "");
  let cleaned = digitsAndPlus;
  if (cleaned.startsWith("+880")) {
    cleaned = "0" + cleaned.slice(4);
  } else if (cleaned.startsWith("880") && cleaned.length === 13) {
    cleaned = "0" + cleaned.slice(3);
  }
  return cleaned;
}

export function isValidBangladeshPhone(raw: string): boolean {
  const normalized = normalizeBangladeshPhone(raw);
  return BD_PHONE_CANONICAL_REGEX.test(normalized);
}

export function normalizeOrderNumber(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidOrderNumberFormat(raw: string): boolean {
  return ORDER_NUMBER_REGEX.test(normalizeOrderNumber(raw));
}

export function validateCustomPrint(
  name?: string,
  number?: string,
): { valid: boolean; cleanName: string; cleanNumber: string; error?: string } {
  const cleanName = (name ?? "").trim().toUpperCase();
  const cleanNumber = (number ?? "").trim();

  if (cleanName.length > MAX_CUSTOM_NAME_LEN) {
    return {
      valid: false,
      cleanName,
      cleanNumber,
      error: `Custom name cannot exceed ${MAX_CUSTOM_NAME_LEN} characters.`,
    };
  }
  if (!CUSTOM_NAME_REGEX.test(cleanName)) {
    return {
      valid: false,
      cleanName,
      cleanNumber,
      error: "Custom name may only contain letters (A–Z), spaces, periods, or hyphens.",
    };
  }
  if (cleanNumber.length > MAX_CUSTOM_NUMBER_LEN || !CUSTOM_NUMBER_REGEX.test(cleanNumber)) {
    return {
      valid: false,
      cleanName,
      cleanNumber,
      error: "Custom squad number must be 1 or 2 digits (0–99).",
    };
  }

  return { valid: true, cleanName, cleanNumber };
}

export type GuestCheckoutValidationResult = {
  valid: boolean;
  errors: Partial<
    Record<
      "customerName" | "orderPhone" | "deliveryZone" | "deliveryAddress" | "deliveryNotes",
      string
    >
  >;
  sanitized?: {
    customerName: string;
    orderPhone: string;
    deliveryZone: DeliveryZone;
    deliveryAddress: string;
    deliveryNotes: string;
  };
};

export function validateGuestCheckoutCustomer(input: {
  customerName?: unknown;
  orderPhone?: unknown;
  deliveryZone?: unknown;
  deliveryAddress?: unknown;
  deliveryNotes?: unknown;
}): GuestCheckoutValidationResult {
  const errors: GuestCheckoutValidationResult["errors"] = {};

  const rawName = typeof input.customerName === "string" ? input.customerName.trim() : "";
  const rawPhone = typeof input.orderPhone === "string" ? input.orderPhone.trim() : "";
  const rawAddress =
    typeof input.deliveryAddress === "string" ? input.deliveryAddress.trim() : "";
  const rawNotes =
    typeof input.deliveryNotes === "string" ? input.deliveryNotes.trim() : "";

  if (!rawName) {
    errors.customerName = "Customer name is required.";
  } else if (rawName.length < 2 || rawName.length > 80) {
    errors.customerName = "Customer name must be between 2 and 80 characters.";
  }

  const normalizedPhone = normalizeBangladeshPhone(rawPhone);
  if (!rawPhone) {
    errors.orderPhone = "Phone number is required for delivery and order tracking.";
  } else if (!BD_PHONE_CANONICAL_REGEX.test(normalizedPhone)) {
    errors.orderPhone =
      "Enter a valid 11-digit Bangladesh mobile number (e.g. 017XXXXXXXX).";
  }

  if (!isValidDeliveryZone(input.deliveryZone)) {
    errors.deliveryZone = "Select a delivery location (Inside Sylhet or Outside Sylhet).";
  }

  if (!rawAddress) {
    errors.deliveryAddress = "Full delivery address is required.";
  } else if (rawAddress.length < 10 || rawAddress.length > 300) {
    errors.deliveryAddress =
      "Please enter a complete address (10 to 300 characters, including area and district).";
  }

  if (rawNotes.length > 250) {
    errors.deliveryNotes = "Delivery notes cannot exceed 250 characters.";
  }

  if (Object.keys(errors).length > 0 || !isValidDeliveryZone(input.deliveryZone)) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      customerName: rawName.replace(/[\u0000-\u001F\u007F]/g, ""),
      orderPhone: normalizedPhone,
      deliveryZone: input.deliveryZone,
      deliveryAddress: rawAddress.replace(/[\u0000-\u001F\u007F]/g, ""),
      deliveryNotes: rawNotes.replace(/[\u0000-\u001F\u007F]/g, ""),
    },
  };
}
