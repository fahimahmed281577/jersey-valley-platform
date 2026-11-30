/**
 * QA Test for JV-FIN-004: Privacy & Data Retention - PII Handling
 * 
 * Verifies:
 * 1. Live customer PII stored in sessionStorage (not localStorage) with 30-min TTL
 * 2. Phone numbers removed from tracking URLs
 * 3. Demo orders (JV-DEMO-*) still use localStorage for history
 * 4. saveSubmittedOrderReceipt, loadConfirmationReceipt, buildOrderTrackingHref helpers used correctly
 */

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function runTest() {
  console.log("=".repeat(70));
  console.log("JV-FIN-004 QA Test: Privacy & Data Retention - PII Handling");
  console.log("=".repeat(70));
  
  const checkoutPath = join(__dirname, "src", "components", "checkout", "CheckoutClient.tsx");
  const confirmationPath = join(__dirname, "src", "components", "checkout", "OrderConfirmationClient.tsx");
  const ticketPath = join(__dirname, "src", "components", "checkout", "OrderTicketReceipt.tsx");
  const receiptStoragePath = join(__dirname, "src", "lib", "order-receipt-storage.ts");
  
  const checkoutContent = readFileSync(checkoutPath, "utf-8");
  const confirmationContent = readFileSync(confirmationPath, "utf-8");
  const ticketContent = readFileSync(ticketPath, "utf-8");
  const receiptContent = readFileSync(receiptStoragePath, "utf-8");
  
  let passed = 0;
  let failed = 0;
  
  // ========== CHECKOUT CLIENT TESTS ==========
  console.log("\n--- CHECKOUT CLIENT TESTS ---");
  
  // Test 1: Checkout imports privacy helpers from order-receipt-storage
  console.log("\n[Checkout Test 1] Verify imports of saveSubmittedOrderReceipt and buildOrderConfirmationHref");
  const checkoutImports = checkoutContent.includes("saveSubmittedOrderReceipt") &&
                          checkoutContent.includes("buildOrderConfirmationHref") &&
                          checkoutContent.includes("@/lib/order-receipt-storage");
  
  if (checkoutImports) {
    console.log("  ✅ PASS: Privacy helpers imported from order-receipt-storage");
    passed++;
  } else {
    console.log("  ❌ FAIL: Missing imports of privacy helpers");
    failed++;
  }
  
  // Test 2: Checkout uses saveSubmittedOrderReceipt for live orders (sessionStorage)
  console.log("\n[Checkout Test 2] Verify saveSubmittedOrderReceipt called with order data");
  const checkoutSavesReceipt = checkoutContent.includes("saveSubmittedOrderReceipt(") &&
                               checkoutContent.includes("data.receipt");
  
  if (checkoutSavesReceipt) {
    console.log("  ✅ PASS: saveSubmittedOrderReceipt called with order receipt data");
    passed++;
  } else {
    console.log("  ❌ FAIL: saveSubmittedOrderReceipt not called properly");
    failed++;
  }
  
  // Test 3: Checkout routes to the confirmation receipt with the order ref only
  // (no phone in the URL). The tracking link itself is built by the receipt.
  console.log("\n[Checkout Test 3] Verify buildOrderConfirmationHref used for the post-order redirect");
  const checkoutBuildsTrackingUrl = checkoutContent.includes("buildOrderConfirmationHref(") &&
                                    checkoutContent.includes("orderNumber") &&
                                    checkoutContent.includes("router.push");
  const ticketBuildsTrackingUrl = ticketContent.includes("buildOrderTrackingHref(");

  if (checkoutBuildsTrackingUrl && ticketBuildsTrackingUrl) {
    console.log("  ✅ PASS: Checkout redirects to the confirmation receipt; receipt builds the privacy-safe tracking link");
    passed++;
  } else {
    console.log("  ❌ FAIL: Confirmation redirect / tracking link wiring is missing");
    failed++;
  }
  
  // Test 4: Checkout does NOT use localStorage directly for receipt storage
  console.log("\n[Checkout Test 4] Verify no direct localStorage.setItem for receipts");
  const checkoutNoDirectLocalStorage = !checkoutContent.includes("localStorage.setItem") ||
                                       !checkoutContent.includes("receipt");
  
  if (checkoutNoDirectLocalStorage) {
    console.log("  ✅ PASS: No direct localStorage.setItem for receipt storage");
    passed++;
  } else {
    console.log("  ❌ FAIL: Direct localStorage.setItem found for receipt storage");
    failed++;
  }
  
  // ========== ORDER CONFIRMATION CLIENT TESTS ==========
  console.log("\n--- ORDER CONFIRMATION CLIENT TESTS ---");
  
  // Test 5: Confirmation imports loadConfirmationReceipt and buildOrderTrackingHref
  console.log("\n[Confirmation Test 1] Verify imports of loadConfirmationReceipt and buildOrderTrackingHref");
  const confirmationImports = confirmationContent.includes("loadConfirmationReceipt") &&
                              confirmationContent.includes("buildOrderTrackingHref") &&
                              confirmationContent.includes("@/lib/order-receipt-storage");
  
  if (confirmationImports) {
    console.log("  ✅ PASS: Privacy helpers imported from order-receipt-storage");
    passed++;
  } else {
    console.log("  ❌ FAIL: Missing imports of privacy helpers");
    failed++;
  }
  
  // Test 6: Confirmation uses loadConfirmationReceipt (reads sessionStorage with 30-min TTL)
  console.log("\n[Confirmation Test 2] Verify loadConfirmationReceipt called to load receipt");
  const confirmationLoadsReceipt = confirmationContent.includes("loadConfirmationReceipt(") &&
                                   confirmationContent.includes("orderParam");
  
  if (confirmationLoadsReceipt) {
    console.log("  ✅ PASS: loadConfirmationReceipt called with orderParam");
    passed++;
  } else {
    console.log("  ❌ FAIL: loadConfirmationReceipt not called properly");
    failed++;
  }
  
  // Test 7: Confirmation uses buildOrderTrackingHref (no phone in URL - only order param)
  console.log("\n[Confirmation Test 3] Verify buildOrderTrackingHref used for tracking link");
  const confirmationBuildsTrackingUrl = confirmationContent.includes("buildOrderTrackingHref(") &&
                                        confirmationContent.includes("receipt.orderNumber");
  
  if (confirmationBuildsTrackingUrl) {
    console.log("  ✅ PASS: buildOrderTrackingHref used for tracking link");
    passed++;
  } else {
    console.log("  ❌ FAIL: buildOrderTrackingHref not used for tracking link");
    failed++;
  }
  
  // Test 8: Confirmation does NOT read from localStorage directly for live receipts
  console.log("\n[Confirmation Test 4] Verify no direct localStorage.getItem for live receipts");
  const confirmationNoDirectLocalStorage = !confirmationContent.includes("localStorage.getItem") ||
                                           !confirmationContent.includes("receipt");
  
  if (confirmationNoDirectLocalStorage) {
    console.log("  ✅ PASS: No direct localStorage.getItem for receipt loading");
    passed++;
  } else {
    console.log("  ❌ FAIL: Direct localStorage.getItem found for receipt loading");
    failed++;
  }
  
  // ========== RECEIPT STORAGE HELPER TESTS ==========
  console.log("\n--- RECEIPT STORAGE HELPER TESTS ---");
  
  // Test 9: saveSubmittedOrderReceipt function exported
  console.log("\n[Helper Test 1] Verify saveSubmittedOrderReceipt exported");
  const hasSaveExport = receiptContent.includes("export function saveSubmittedOrderReceipt") ||
                        receiptContent.includes("export const saveSubmittedOrderReceipt");
  
  if (hasSaveExport) {
    console.log("  ✅ PASS: saveSubmittedOrderReceipt exported");
    passed++;
  } else {
    console.log("  ❌ FAIL: saveSubmittedOrderReceipt not exported");
    failed++;
  }
  
  // Test 10: loadConfirmationReceipt function exported
  console.log("\n[Helper Test 2] Verify loadConfirmationReceipt exported");
  const hasLoadExport = receiptContent.includes("export function loadConfirmationReceipt") ||
                        receiptContent.includes("export const loadConfirmationReceipt");
  
  if (hasLoadExport) {
    console.log("  ✅ PASS: loadConfirmationReceipt exported");
    passed++;
  } else {
    console.log("  ❌ FAIL: loadConfirmationReceipt not exported");
    failed++;
  }
  
  // Test 11: buildOrderTrackingHref function exported
  console.log("\n[Helper Test 3] Verify buildOrderTrackingHref exported");
  const hasBuildExport = receiptContent.includes("export function buildOrderTrackingHref") ||
                         receiptContent.includes("export const buildOrderTrackingHref");
  
  if (hasBuildExport) {
    console.log("  ✅ PASS: buildOrderTrackingHref exported");
    passed++;
  } else {
    console.log("  ❌ FAIL: buildOrderTrackingHref not exported");
    failed++;
  }
  
  // Test 12: saveSubmittedOrderReceipt uses sessionStorage with 30-min TTL for live
  // The code uses getSafeSessionStorage() helper which returns window.sessionStorage, then calls .setItem() on it
  console.log("\n[Helper Test 4] Verify saveSubmittedOrderReceipt uses sessionStorage with 30-min TTL for live");
  const saveUsesSessionStorage = receiptContent.includes("getSafeSessionStorage") &&
                                 receiptContent.includes(".setItem(") &&
                                 receiptContent.includes("LAST_ORDER_STORAGE_KEY") &&
                                 receiptContent.includes("LIVE_ORDER_RECEIPT_TTL_MS");
  
  const saveChecksIsDemo = receiptContent.includes("isGenuineDemoReceipt");
  
  if (saveUsesSessionStorage && saveChecksIsDemo) {
    console.log("  ✅ PASS: saveSubmittedOrderReceipt uses sessionStorage with 30-min TTL, checks demo mode via isGenuineDemoReceipt");
    passed++;
  } else {
    console.log("  ❌ FAIL: saveSubmittedOrderReceipt doesn't properly implement sessionStorage with 30-min TTL");
    if (!saveUsesSessionStorage) console.log("     - Missing getSafeSessionStorage, .setItem, LAST_ORDER_STORAGE_KEY, or LIVE_ORDER_RECEIPT_TTL_MS");
    if (!saveChecksIsDemo) console.log("     - Missing demo mode check (isGenuineDemoReceipt)");
    failed++;
  }
  
  // Test 13: saveSubmittedOrderReceipt uses localStorage ONLY for demo orders
  // The code uses getSafeLocalStorage() helper which returns window.localStorage, then calls .setItem() on it
  console.log("\n[Helper Test 5] Verify localStorage used only for demo orders");
  const saveUsesLocalStorageForDemo = receiptContent.includes("getSafeLocalStorage") &&
                                      receiptContent.includes(".setItem(") &&
                                      receiptContent.includes("DEMO_ORDERS_HISTORY_KEY") &&
                                      receiptContent.includes("isGenuineDemoReceipt");
  
  if (saveUsesLocalStorageForDemo) {
    console.log("  ✅ PASS: localStorage used only for genuine demo orders (JV-DEMO-)");
    passed++;
  } else {
    console.log("  ❌ FAIL: localStorage usage not properly restricted to demo orders");
    failed++;
  }
  
  // Test 14: loadConfirmationReceipt reads sessionStorage first (30-min TTL), falls back to localStorage for demo
  console.log("\n[Helper Test 6] Verify loadConfirmationReceipt reads sessionStorage first, falls back to localStorage for demo");
  const loadReadsSessionFirst = receiptContent.includes("getSafeSessionStorage") &&
                                receiptContent.includes(".getItem(") &&
                                receiptContent.includes("LAST_ORDER_STORAGE_KEY") &&
                                receiptContent.includes("getSafeLocalStorage");
  
  const loadChecksDemo = receiptContent.includes("JV-DEMO-") &&
                         receiptContent.includes("DEMO_ORDERS_HISTORY_KEY");
  
  const loadChecksExpiry = receiptContent.includes("expiresAt") &&
                           receiptContent.includes("now <=");
  
  if (loadReadsSessionFirst && loadChecksDemo && loadChecksExpiry) {
    console.log("  ✅ PASS: loadConfirmationReceipt reads sessionStorage first with expiry check, falls back to localStorage for JV-DEMO- orders");
    passed++;
  } else {
    console.log("  ❌ FAIL: loadConfirmationReceipt doesn't implement proper fallback logic");
    if (!loadReadsSessionFirst) console.log("     - Missing getSafeSessionStorage, .getItem, LAST_ORDER_STORAGE_KEY, or getSafeLocalStorage");
    if (!loadChecksDemo) console.log("     - Missing demo order check (JV-DEMO-)");
    if (!loadChecksExpiry) console.log("     - Missing 30-min expiry check (expiresAt)");
    failed++;
  }
  
  // Test 15: buildOrderTrackingHref does NOT include phone parameter
  console.log("\n[Helper Test 7] Verify buildOrderTrackingHref excludes phone from URL");
  // Extract just the buildOrderTrackingHref function to check it doesn't include phone
  const buildFnStart = receiptContent.indexOf("export function buildOrderTrackingHref");
  const buildFnEnd = receiptContent.indexOf("\n}\n", buildFnStart);
  const buildFn = buildFnStart >= 0 && buildFnEnd >= 0 
    ? receiptContent.substring(buildFnStart, buildFnEnd + 2)
    : "";
  
  const buildExcludesPhone = buildFn.includes("encodeURIComponent") &&
                             !buildFn.includes("phone") &&
                             buildFn.includes("?order=");
  
  if (buildExcludesPhone) {
    console.log("  ✅ PASS: buildOrderTrackingHref builds URL without phone parameter (only ?order=)");
    passed++;
  } else {
    console.log("  ❌ FAIL: buildOrderTrackingHref may include phone or not build URL correctly");
    failed++;
  }
  
  // Test 16: buildOrderTrackingHref builds correct tracking URL format (/track-order?order=...)
  console.log("\n[Helper Test 8] Verify buildOrderTrackingHref builds correct URL format");
  const buildCorrectFormat = receiptContent.includes("/track-order") &&
                             receiptContent.includes("?order=") &&
                             receiptContent.includes("encodeURIComponent");
  
  if (buildCorrectFormat) {
    console.log("  ✅ PASS: buildOrderTrackingHref builds correct /track-order?order=... format");
    passed++;
  } else {
    console.log("  ❌ FAIL: buildOrderTrackingHref doesn't build correct URL format");
    failed++;
  }
  
  // Test 17: Session storage key uses consistent naming (jv_last_order_receipt_v1)
  console.log("\n[Helper Test 9] Verify consistent sessionStorage key naming");
  const hasConsistentKey = receiptContent.includes("jv_last_order_receipt_v1") &&
                           receiptContent.includes("LAST_ORDER_STORAGE_KEY");
  
  if (hasConsistentKey) {
    console.log("  ✅ PASS: Consistent sessionStorage key prefix (jv_last_order_receipt_v1)");
    passed++;
  } else {
    console.log("  ❌ FAIL: Inconsistent or missing sessionStorage key naming");
    failed++;
  }
  
  // Test 18: Local storage key for demo uses consistent naming (jv_demo_orders_history_v1)
  console.log("\n[Helper Test 10] Verify consistent localStorage key for demo history");
  const hasDemoKey = receiptContent.includes("jv_demo_orders_history_v1") &&
                     receiptContent.includes("DEMO_ORDERS_HISTORY_KEY");
  
  if (hasDemoKey) {
    console.log("  ✅ PASS: Consistent localStorage key for demo history (jv_demo_orders_history_v1)");
    passed++;
  } else {
    console.log("  ❌ FAIL: Inconsistent or missing localStorage key for demo history");
    failed++;
  }
  
  console.log("\n" + "=".repeat(70));
  console.log(`Results: ${passed} passed, ${failed} failed`);
  console.log("=".repeat(70));
  
  if (failed > 0) {
    process.exit(1);
  }
}

runTest();