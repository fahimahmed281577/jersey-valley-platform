import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  isSmoothScrollEligible,
  SMOOTH_SCROLL_OPTIONS,
} from "@/components/storefront/SmoothScrollProvider";

test("Lenis options match the exact required configuration", () => {
  assert.equal(SMOOTH_SCROLL_OPTIONS.duration, 1.2);
  assert.equal(SMOOTH_SCROLL_OPTIONS.smoothWheel, true);
  assert.equal(typeof SMOOTH_SCROLL_OPTIONS.easing, "function");
  assert.equal(
    SMOOTH_SCROLL_OPTIONS.easing(0),
    Math.min(1, 1.001 - Math.pow(2, 0)),
  );
  assert.equal(
    SMOOTH_SCROLL_OPTIONS.easing(0.5),
    Math.min(1, 1.001 - Math.pow(2, -5)),
  );
  assert.equal(SMOOTH_SCROLL_OPTIONS.easing(1), 1);
});

test("Device eligibility skips coarse pointer and reduced-motion devices", () => {
  assert.equal(
    isSmoothScrollEligible({
      isCoarsePointer: false,
      prefersReducedMotion: false,
    }),
    true,
  );
  assert.equal(
    isSmoothScrollEligible({
      isCoarsePointer: true,
      prefersReducedMotion: false,
    }),
    false,
  );
  assert.equal(
    isSmoothScrollEligible({
      isCoarsePointer: false,
      prefersReducedMotion: true,
    }),
    false,
  );
  assert.equal(
    isSmoothScrollEligible({
      isCoarsePointer: true,
      prefersReducedMotion: true,
    }),
    false,
  );
});

test("SmoothScrollProvider enforces single instance, dynamic media listeners, RAF cleanup, and no GSAP", () => {
  const src = readFileSync(
    path.join(
      process.cwd(),
      "src/components/storefront/SmoothScrollProvider.tsx",
    ),
    "utf8",
  );
  assert.ok(src.startsWith('"use client";'));
  assert.ok(src.includes('"(pointer: coarse)"'));
  assert.ok(src.includes('"(prefers-reduced-motion: reduce)"'));
  assert.ok(src.includes('coarseQuery.addEventListener("change"'));
  assert.ok(src.includes('reducedQuery.addEventListener("change"'));
  assert.ok(src.includes('coarseQuery.removeEventListener("change"'));
  assert.ok(src.includes('reducedQuery.removeEventListener("change"'));
  assert.ok(src.includes("window.cancelAnimationFrame"));
  assert.ok(src.includes("lenisRef.current.destroy()"));
  assert.ok(src.includes("if (lenisRef.current !== null) return;"));
  assert.equal(/gsap|ScrollTrigger/i.test(src), false);
});

test("SmoothScrollProvider is mounted only in storefront layout and isolated from Admin layout", () => {
  const storefrontLayout = readFileSync(
    path.join(process.cwd(), "src/app/(storefront)/layout.tsx"),
    "utf8",
  );
  const adminLayout = readFileSync(
    path.join(process.cwd(), "src/app/admin/layout.tsx"),
    "utf8",
  );
  assert.ok(storefrontLayout.includes("<SmoothScrollProvider>"));
  assert.equal(adminLayout.includes("SmoothScrollProvider"), false);
  assert.equal(adminLayout.includes("lenis"), false);

  const pkg = JSON.parse(
    readFileSync(path.join(process.cwd(), "package.json"), "utf8"),
  );
  assert.ok(pkg.dependencies.lenis);
  assert.equal(pkg.dependencies.gsap, undefined);
  assert.equal(pkg.devDependencies.gsap, undefined);
});
