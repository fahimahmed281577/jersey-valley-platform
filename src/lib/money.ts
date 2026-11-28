const numberFormatter = new Intl.NumberFormat("en-US");

/**
 * Format a Bangladeshi Taka amount using the ৳ (U+09F3) currency sign.
 * Example: 399 -> "৳399", 1250 -> "৳1,250".
 */
export function formatBDT(amount: number): string {
  return `৳${numberFormatter.format(amount)}`;
}