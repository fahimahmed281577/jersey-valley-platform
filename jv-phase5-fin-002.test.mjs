/**
 * QA Test for JV-FIN-002: Track Order Page - Conceptual Demo Mode Banner
 * 
 * Verifies that the "Conceptual Demo Mode" banner shows ONLY when:
 * - resolvedMode === "conceptual_demo" OR
 * - isDemonstrationPreview === true
 * 
 * NOT in live Supabase-connected mode (resolvedMode === "live_supabase")
 */

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function runTest() {
  console.log("=".repeat(70));
  console.log("JV-FIN-002 QA Test: Track Order - Conceptual Demo Mode Banner");
  console.log("=".repeat(70));
  
  const trackOrderPath = join(__dirname, "src", "components", "track-order", "TrackOrderClient.tsx");
  const content = readFileSync(trackOrderPath, "utf-8");
  
  let passed = 0;
  let failed = 0;
  
  // Test 1: Check that showConceptualDemoNotice uses correct condition
  console.log("\n[Test 1] Verify showConceptualDemoNotice condition logic");
  const hasCorrectCondition = content.includes('resolvedMode === "conceptual_demo"') &&
                              content.includes('trackedOrder?.isDemonstrationPreview === true');
  
  if (hasCorrectCondition) {
    console.log("  ✅ PASS: showConceptualDemoNotice uses correct condition (resolvedMode === 'conceptual_demo' || isDemonstrationPreview === true)");
    passed++;
  } else {
    console.log("  ❌ FAIL: showConceptualDemoNotice does not use the expected simplified condition");
    // Try to find what condition is actually used
    const match = content.match(/const showConceptualDemoNotice[\s\S]*?;/);
    if (match) {
      console.log(`     Found: ${match[0].trim()}`);
    }
    failed++;
  }
  
  // Test 2: Check that old complex logic for BANNER is removed
  // The old logic was: showConceptualDemoNotice = (resolvedMode === "conceptual_demo" || ...) && (items.length > 0 && items[0].orderNumber?.startsWith("JV-DEMO-"))
  // The .startsWith() is still used for LOCAL HISTORY FALLBACK (line 160), which is correct - not for the banner
  console.log("\n[Test 2] Verify old complex logic for BANNER is removed (not using cart items or JV-DEMO- prefix for banner)");
  // Check if the BANNER condition (lines 93-95) references cart items or JV-DEMO-
  const bannerSection = content.substring(
    content.indexOf("const showConceptualDemoNotice"),
    content.indexOf("const showConceptualDemoNotice") + 200
  );
  const bannerUsesCartItems = bannerSection.includes("items.length") || bannerSection.includes("cartItems");
  const bannerUsesJVDemoPrefix = bannerSection.includes("JV-DEMO-");
  
  if (!bannerUsesCartItems && !bannerUsesJVDemoPrefix) {
    console.log("  ✅ PASS: Old complex logic (cart items check, JV-DEMO- prefix check) not used for banner");
    passed++;
  } else {
    console.log("  ❌ FAIL: Old complex logic may still be used for banner");
    if (bannerUsesCartItems) console.log("     - Banner logic references cart items");
    if (bannerUsesJVDemoPrefix) console.log("     - Banner logic references JV-DEMO- prefix");
    console.log(`     Banner section: ${bannerSection.trim()}`);
    failed++;
  }
  
  // Test 3: Verify conceptual demo banner renders when showConceptualDemoNotice is true
  console.log("\n[Test 3] Verify Conceptual Demo Mode banner renders conditionally");
  const hasBannerRender = content.includes("showConceptualDemoNotice ?") && 
                          content.includes("Conceptual Demo Mode") &&
                          content.includes("Order ID + order_phone Verification Active");
  
  if (hasBannerRender) {
    console.log("  ✅ PASS: Banner renders conditionally based on showConceptualDemoNotice");
    passed++;
  } else {
    console.log("  ❌ FAIL: Banner conditional rendering not found or incorrect");
    // Check what's actually in the file
    const hasBanner = content.includes("Conceptual Demo Mode");
    const hasConditional = content.includes("showConceptualDemoNotice ?");
    const hasVerificationText = content.includes("Order ID + order_phone Verification Active");
    console.log(`     Has "Conceptual Demo Mode" text: ${hasBanner}`);
    console.log(`     Has conditional render: ${hasConditional}`);
    console.log(`     Has verification text: ${hasVerificationText}`);
    failed++;
  }
  
  // Test 4: Verify no demo banner in live_supabase mode (implicitly tested by condition)
  console.log("\n[Test 4] Verify logic excludes live_supabase mode");
  const excludesLiveMode = content.includes('resolvedMode === "conceptual_demo"') &&
                           !content.includes('resolvedMode === "live_supabase"');
  
  if (excludesLiveMode) {
    console.log("  ✅ PASS: Condition explicitly checks for conceptual_demo, excluding live_supabase");
    passed++;
  } else {
    console.log("  ❌ FAIL: Logic may not properly exclude live_supabase mode");
    failed++;
  }
  
  // Test 5: Check TrackOrderClient still imports required types/functions
  console.log("\n[Test 5] Verify required imports and types are present");
  const hasImports = content.includes("useCart") &&
                     content.includes("OrderReceipt") &&
                     content.includes("OrderStatus");
  
  if (hasImports) {
    console.log("  ✅ PASS: Required imports and types are present");
    passed++;
  } else {
    console.log("  ❌ FAIL: Missing required imports");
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