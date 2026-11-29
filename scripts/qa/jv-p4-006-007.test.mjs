/**
 * JV-P4-006 / JV-P4-007 — static source guards
 *
 * JV-P4-006: the Supabase server module must declare the official Next.js
 *   `server-only` guard and must never be imported from a Client Component.
 *   (The build-time rejection itself was verified separately by temporarily
 *   importing the module from a Client Component — see the audit report.)
 *
 * JV-P4-007: the Header must not expose an inactive Account control, Search must
 *   open the interactive SearchOverlay dialog, and the New Arrivals quick-cart
 *   must stay wired to the CartProvider.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createRunner } from "./harness.mjs";

const run = createRunner();
const root = process.cwd();

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}

function walk(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, acc);
    else if (/\.(ts|tsx)$/.test(entry)) acc.push(full);
  }
  return acc;
}

console.log("\nJV-P4-006 / JV-P4-007 — static source guards\n");

await run.test("supabase server module imports the official server-only guard", () => {
  const source = read("src/lib/supabase/server.ts");
  assert.match(source, /^import "server-only";$/m);
});

await run.test("no Client Component imports the Supabase server module", () => {
  const offenders = walk(path.join(root, "src"))
    .filter((file) => {
      const source = readFileSync(file, "utf8");
      const isClient = /^\s*["']use client["'];/.test(source);
      return (
        isClient &&
        (/from "@\/lib\/supabase\/server"/.test(source) ||
          /from "@\/lib\/server\//.test(source))
      );
    })
    .map((file) => path.relative(root, file));
  assert.deepEqual(offenders, []);
});

await run.test("Header has no Account / login control", () => {
  const source = read("src/components/Header.tsx");
  assert.ok(!/aria-label="Account"/.test(source));
  assert.ok(!/UserIcon/.test(source));
  assert.ok(!/>\s*Account\s*</.test(source));
});

await run.test("Header Search control opens the interactive SearchOverlay", () => {
  const source = read("src/components/Header.tsx");
  assert.match(
    source,
    /import\s*\{\s*SearchOverlay\s*\}\s*from\s*["']@\/components\/search\/SearchOverlay["']/,
    "Header must import SearchOverlay",
  );
  assert.match(
    source,
    /<button[\s\S]*?onClick=\{\(\)\s*=>\s*setSearchOpen\(true\)\}[\s\S]*?aria-label="Search jerseys"[\s\S]*?aria-haspopup="dialog"[\s\S]*?aria-expanded=\{searchOpen\}/,
    "Search must be an accessible dialog trigger button wired to setSearchOpen(true)",
  );
  assert.match(
    source,
    /<SearchOverlay\s+open=\{searchOpen\}\s+onClose=\{\(\)\s*=>\s*setSearchOpen\(false\)\}\s*\/>/,
    "Header must render SearchOverlay controlled by searchOpen state",
  );
});

await run.test("New Arrivals quick cart stays wired to the CartProvider", () => {
  const source = read("src/components/home/ProductTile.tsx");
  assert.match(source, /useCart\(\)/);
  assert.match(source, /addItem\(\{/);
  assert.match(source, /const \[size, setSize\] = useState/);
  assert.match(source, /onClick=\{handleAdd\}/);
  assert.match(source, /openCartDrawer: false/);
  // Quick variant must remain the variant used by Section 04.
  const section = read("src/components/home/NewArrivalsSection.tsx");
  assert.match(section, /variant="quick"/);
});

run.summary("JV-P4-006/007");
