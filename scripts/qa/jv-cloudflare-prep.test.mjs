import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { resolveSafeLocalImageUrl } from "@/lib/server/admin/image-path";
import { VERIFIED_LOCAL_IMAGE_PATHS } from "@/lib/server/admin/local-images-manifest";

test("Cloudflare Local Image Manifest: accepts verified assets, rejects missing, traversal, and remote URLs", () => {
  assert.ok(VERIFIED_LOCAL_IMAGE_PATHS.size >= 18);

  // Valid verified assets
  assert.equal(resolveSafeLocalImageUrl("/images/cat-club.jpg"), "/images/cat-club.jpg");
  assert.equal(
    resolveSafeLocalImageUrl("/images/products/arsenal-home-jersey.webp"),
    "/images/products/arsenal-home-jersey.webp",
  );

  // Missing assets not in manifest
  assert.equal(resolveSafeLocalImageUrl("/images/does-not-exist.jpg"), null);
  assert.equal(resolveSafeLocalImageUrl("/images/products/missing-kit.webp"), null);

  // Traversal, backslash, query, fragment, and remote URL attempts
  for (const bad of [
    "",
    null,
    undefined,
    "../public/images/cat-club.jpg",
    "/images/../cat-club.jpg",
    "/images/./cat-club.jpg",
    "/images\\cat-club.jpg",
    "/images/cat-club.jpg?v=1",
    "/images/cat-club.jpg#hash",
    "https://evil.com/images/cat-club.jpg",
    "//evil.com/images/cat-club.jpg",
    "javascript:alert(1)",
  ]) {
    assert.equal(resolveSafeLocalImageUrl(bad), null, `should reject ${String(bad)}`);
  }

  // Zero runtime fs or process.cwd usage in image-path.ts
  const src = readFileSync(
    path.join(process.cwd(), "src/lib/server/admin/image-path.ts"),
    "utf8",
  );
  assert.equal(src.includes("node:fs"), false);
  assert.equal(src.includes("existsSync"), false);
  assert.equal(src.includes("process.cwd"), false);
});

test("Cloudflare Config Integrity: open-next.config.ts, wrangler.jsonc, next.config.ts, and .gitignore", () => {
  assert.ok(existsSync(path.join(process.cwd(), "open-next.config.ts")));
  assert.ok(existsSync(path.join(process.cwd(), "wrangler.jsonc")));

  const wrangler = readFileSync(path.join(process.cwd(), "wrangler.jsonc"), "utf8");
  assert.ok(wrangler.includes('"name": "jersey-valley"'));
  assert.ok(wrangler.includes('"main": ".open-next/worker.js"'));
  assert.ok(wrangler.includes('"nodejs_compat"'));
  assert.ok(wrangler.includes('"binding": "ASSETS"'));
  assert.ok(wrangler.includes('"ADMIN_WRITES_ENABLED": "false"'));

  // Zero secret values in wrangler.jsonc
  assert.equal(wrangler.includes("sb_secret"), false);
  assert.equal(wrangler.includes("scrypt$"), false);

  // next.config.ts preserves security headers, remotePatterns, and either
  // Cloudflare unoptimized mode or Vercel AVIF/WebP image optimization.
  const nextConfig = readFileSync(path.join(process.cwd(), "next.config.ts"), "utf8");
  assert.ok(
    nextConfig.includes("unoptimized: true") ||
      nextConfig.includes('formats: ["image/webp", "image/avif"]'),
  );
  assert.ok(nextConfig.includes("Content-Security-Policy"));
  assert.ok(nextConfig.includes("/storage/v1/object/public/product-images/**"));
  assert.equal(nextConfig.includes('hostname: "*"'), false);

  // .gitignore excludes .open-next/, .wrangler/, and .dev.vars
  const gitignore = readFileSync(path.join(process.cwd(), ".gitignore"), "utf8");
  assert.ok(gitignore.includes(".open-next/"));
  assert.ok(gitignore.includes(".wrangler/"));
  assert.ok(gitignore.includes(".dev.vars"));
});
