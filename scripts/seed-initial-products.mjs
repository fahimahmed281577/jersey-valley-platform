#!/usr/bin/env node
/**
 * Safe, idempotent Node seed runner for the initial 8 Jersey Valley 2025/26 Club Jerseys.
 *
 * Usage:
 *   node scripts/seed-initial-products.mjs
 *
 * Reads `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from process.env
 * (falling back to `.env.local` if present). Performs non-destructive upserts only.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

loadEnvLocal();

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")
  .trim()
  .replace(/\/+$/, "");
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Configure .env.local or run supabase/seeds/20261129_initial_8_club_jerseys.sql directly in Supabase SQL Editor.",
  );
  process.exit(1);
}

const INITIAL_PRODUCTS = [
  {
    slug: "real-madrid-home-25-26",
    name: "Real Madrid Home Jersey 2025/26",
    club: "Real Madrid",
    country: "Spain",
    season: "2025/26 Season",
    category: "club",
    description:
      "Player-grade breathable 2025/26 Season home football jersey in crisp white with metallic gold accents. Lightweight moisture-wicking athletic knit with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "New Season",
    image_url: "/images/products/real-madrid-home-25-26.jpg",
    is_featured: true,
    is_new_arrival: false,
    is_active: true,
  },
  {
    slug: "fc-barcelona-home-25-26",
    name: "FC Barcelona Home Jersey 2025/26",
    club: "FC Barcelona",
    country: "Spain",
    season: "2025/26 Season",
    category: "club",
    description:
      "Player-grade breathable 2025/26 Season home football jersey featuring iconic deep blue and garnet vertical stripes. Moisture-wicking matchday fabric with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "Bestseller",
    image_url: "/images/products/fc-barcelona-home-25-26.jpg",
    is_featured: true,
    is_new_arrival: false,
    is_active: true,
  },
  {
    slug: "liverpool-home-25-26",
    name: "Liverpool Home Jersey 2025/26",
    club: "Liverpool",
    country: "England",
    season: "2025/26 Season",
    category: "club",
    description:
      "Player-grade breathable 2025/26 Season home football jersey in classic crimson red with clean white shoulder trim. Engineered for all-day comfort with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "Popular",
    image_url: "/images/products/liverpool-home-25-26.jpg",
    is_featured: true,
    is_new_arrival: false,
    is_active: true,
  },
  {
    slug: "manchester-city-home-25-26",
    name: "Manchester City Home Jersey 2025/26",
    club: "Manchester City",
    country: "England",
    season: "2025/26 Season",
    category: "club",
    description:
      "Player-grade breathable 2025/26 Season home football jersey in signature sky blue with tonal diagonal sash detailing. Lightweight ventilated mesh with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "Trending",
    image_url: "/images/products/manchester-city-home-25-26.jpg",
    is_featured: true,
    is_new_arrival: false,
    is_active: true,
  },
  {
    slug: "arsenal-home-25-26",
    name: "Arsenal Home Jersey 2025/26",
    club: "Arsenal",
    country: "England",
    season: "2025/26 Season",
    category: "club",
    description:
      "Player-grade breathable 2025/26 Season home football jersey in bold red with contrast white sleeves and geometric jacquard knit. Supports optional custom name and number back printing.",
    price_bdt: 499,
    badge: "New Arrival",
    image_url: "/images/products/arsenal-home-25-26.jpg",
    is_featured: false,
    is_new_arrival: true,
    is_active: true,
  },
  {
    slug: "inter-milan-home-25-26",
    name: "Inter Milan Home Jersey 2025/26",
    club: "Inter Milan",
    country: "Italy",
    season: "2025/26 Season",
    category: "club",
    description:
      "Player-grade breathable 2025/26 Season home football jersey in classic Nerazzurri blue and black stripes. Lightweight moisture-wicking fabric with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "New Arrival",
    image_url: "/images/products/inter-milan-home-25-26.jpg",
    is_featured: false,
    is_new_arrival: true,
    is_active: true,
  },
  {
    slug: "bayern-munich-home-25-26",
    name: "Bayern Munich Home Jersey 2025/26",
    club: "Bayern Munich",
    country: "Germany",
    season: "2025/26 Season",
    category: "club",
    description:
      "Player-grade breathable 2025/26 Season club jersey in crisp white with red athletic graphic detailing and trim. Moisture-wicking performance fabric with optional custom name and number back printing.",
    price_bdt: 499,
    badge: "New Arrival",
    image_url: "/images/products/bayern-munich-home-25-26.jpg",
    is_featured: false,
    is_new_arrival: true,
    is_active: true,
  },
  {
    slug: "chelsea-home-25-26",
    name: "Chelsea Home Jersey 2025/26",
    club: "Chelsea",
    country: "England",
    season: "2025/26 Season",
    category: "club",
    description:
      "Player-grade breathable 2025/26 Season home football jersey in royal blue with dynamic tonal wave pattern. Lightweight matchday comfort with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "New Arrival",
    image_url: "/images/products/chelsea-home-25-26.jpg",
    is_featured: false,
    is_new_arrival: true,
    is_active: true,
  },
];

const INITIAL_SIZES = [
  { size: "S", stock_quantity: 20 },
  { size: "M", stock_quantity: 25 },
  { size: "L", stock_quantity: 25 },
  { size: "XL", stock_quantity: 20 },
  { size: "XXL", stock_quantity: 15 },
];

async function restUpsert(endpoint, rows) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${endpoint}`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation",
    },
    body: JSON.stringify(rows),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase upsert failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return JSON.parse(text);
}

async function main() {
  console.log(`Upserting ${INITIAL_PRODUCTS.length} initial 2025/26 Club Jerseys...`);
  const upsertedProducts = await restUpsert(
    "products?on_conflict=slug&select=id,slug,name",
    INITIAL_PRODUCTS,
  );

  const variantRows = [];
  for (const prod of upsertedProducts) {
    for (const s of INITIAL_SIZES) {
      variantRows.push({
        product_id: prod.id,
        size: s.size,
        stock_quantity: s.stock_quantity,
        is_available: true,
      });
    }
  }

  await restUpsert(
    "product_variants?on_conflict=product_id,size&select=id",
    variantRows,
  );

  console.log(
    `Done: ${upsertedProducts.length} products and ${variantRows.length} size variants upserted at BDT 499.`,
  );
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
