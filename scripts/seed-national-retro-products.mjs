#!/usr/bin/env node
/**
 * Safe, idempotent Node seed runner for 8 Jersey Valley National Team & Retro Jerseys.
 *
 * Usage:
 *   node --env-file=.env.local scripts/seed-national-retro-products.mjs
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
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Configure .env.local or run supabase/seeds/20261129_national_and_retro_jerseys.sql directly in Supabase SQL Editor.",
  );
  process.exit(1);
}

const NATIONAL_AND_RETRO_PRODUCTS = [
  // National Team Jerseys (4)
  {
    slug: "argentina-home-2026",
    name: "Argentina Home Jersey 2026",
    club: "Argentina",
    country: "Argentina",
    season: "2026 Edition",
    category: "national",
    description:
      "Player-grade breathable 2026 Edition Argentina home national team jersey in classic sky blue and white vertical stripes with metallic gold trim. Moisture-wicking matchday fabric with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "Bestseller",
    image_url: "/images/products/argentina-home-2026.jpg",
    is_featured: false,
    is_new_arrival: false,
    is_active: true,
  },
  {
    slug: "brazil-home-2026",
    name: "Brazil Home Jersey 2026",
    club: "Brazil",
    country: "Brazil",
    season: "2026 Edition",
    category: "national",
    description:
      "Player-grade breathable 2026 Edition Brazil home national team jersey in vibrant canary yellow with emerald green collar and cuff accents. Lightweight ventilated knit with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "Popular",
    image_url: "/images/products/brazil-home-2026.jpg",
    is_featured: false,
    is_new_arrival: false,
    is_active: true,
  },
  {
    slug: "portugal-home-2026",
    name: "Portugal Home Jersey 2026",
    club: "Portugal",
    country: "Portugal",
    season: "2026 Edition",
    category: "national",
    description:
      "Player-grade breathable 2026 Edition Portugal home national team jersey in rich crimson red with deep green and gold athletic trim. Engineered for all-day comfort with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "Trending",
    image_url: "/images/products/portugal-home-2026.jpg",
    is_featured: false,
    is_new_arrival: false,
    is_active: true,
  },
  {
    slug: "france-home-2026",
    name: "France Home Jersey 2026",
    club: "France",
    country: "France",
    season: "2026 Edition",
    category: "national",
    description:
      "Player-grade breathable 2026 Edition France home national team jersey in deep royal blue with crisp tricolor collar detailing. Lightweight performance knit with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "New Season",
    image_url: "/images/products/france-home-2026.jpg",
    is_featured: false,
    is_new_arrival: false,
    is_active: true,
  },

  // Retro Jerseys (4)
  {
    slug: "brazil-2002-retro",
    name: "Brazil 2002 World Cup Retro",
    club: "Brazil",
    country: "Brazil",
    season: "2002 Retro",
    category: "retro",
    description:
      "Player-grade breathable 2002 Retro Brazil heritage jersey in iconic canary yellow with sweeping emerald green side panels and classic V-neck trim. Lightweight matchday comfort with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "Iconic",
    image_url: "/images/products/brazil-2002-retro.jpg",
    is_featured: false,
    is_new_arrival: false,
    is_active: true,
  },
  {
    slug: "manchester-united-07-08-retro",
    name: "Manchester United 2007/08 Retro",
    club: "Manchester United",
    country: "England",
    season: "2007/08 Retro",
    category: "retro",
    description:
      "Player-grade breathable 2007/08 Retro crimson red heritage football jersey with signature white collar piping and classic European title-era styling. Supports optional custom name and number back printing.",
    price_bdt: 499,
    badge: "Legend",
    image_url: "/images/products/manchester-united-07-08-retro.jpg",
    is_featured: false,
    is_new_arrival: false,
    is_active: true,
  },
  {
    slug: "fc-barcelona-14-15-retro",
    name: "FC Barcelona 2014/15 Retro",
    club: "FC Barcelona",
    country: "Spain",
    season: "2014/15 Retro",
    category: "retro",
    description:
      "Player-grade breathable 2014/15 Retro heritage jersey featuring bold wide royal blue and garnet stripes with classic collar detailing. Lightweight moisture-wicking knit with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "Iconic",
    image_url: "/images/products/fc-barcelona-14-15-retro.jpg",
    is_featured: false,
    is_new_arrival: false,
    is_active: true,
  },
  {
    slug: "ac-milan-06-07-retro",
    name: "AC Milan 2006/07 Retro",
    club: "AC Milan",
    country: "Italy",
    season: "2006/07 Retro",
    category: "retro",
    description:
      "Player-grade breathable 2006/07 Retro Rossoneri heritage jersey in iconic black and crimson vertical stripes with crisp white V-neck trim. Engineered for comfort with optional custom name and number back printing available.",
    price_bdt: 499,
    badge: "Classic",
    image_url: "/images/products/ac-milan-06-07-retro.jpg",
    is_featured: false,
    is_new_arrival: false,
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
  console.log(
    `Upserting ${NATIONAL_AND_RETRO_PRODUCTS.length} National Team & Retro Jerseys...`,
  );
  const upsertedProducts = await restUpsert(
    "products?on_conflict=slug&select=id,slug,name,category",
    NATIONAL_AND_RETRO_PRODUCTS,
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
