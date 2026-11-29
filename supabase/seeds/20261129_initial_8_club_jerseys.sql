-- =============================================================================
-- JERSEY VALLEY — INITIAL 8 CLUB JERSEYS SEED (2025/26 SEASON, BDT 499)
-- =============================================================================
-- Idempotent seed: safe to re-run in the Supabase SQL Editor at any time.
--   • Upserts 8 active Club Jerseys (4 Featured + 4 New Arrivals) via
--     ON CONFLICT (slug) DO UPDATE.
--   • Upserts S, M, L, XL, XXL variants with 20 units per size via
--     ON CONFLICT (product_id, size) DO UPDATE without wiping higher stock.
--   • All prices are integer BDT (৳499); zero USD values.
-- =============================================================================

with seeded_products as (
  insert into public.products (
    slug,
    name,
    club,
    country,
    season,
    category,
    description,
    price_bdt,
    badge,
    image_url,
    is_featured,
    is_new_arrival,
    is_active
  )
  values
    -- Featured Jerseys (4)
    (
      'real-madrid-home-25-26',
      'Real Madrid Home Jersey 2025/26',
      'Real Madrid',
      'Spain',
      '2025/26 Season',
      'club',
      'Player-grade breathable 2025/26 Season home football jersey in crisp white with metallic gold accents. Lightweight moisture-wicking athletic knit with optional custom name and number back printing available.',
      499,
      'New Season',
      '/images/products/real-madrid-home-25-26.jpg',
      true,
      false,
      true
    ),
    (
      'fc-barcelona-home-25-26',
      'FC Barcelona Home Jersey 2025/26',
      'FC Barcelona',
      'Spain',
      '2025/26 Season',
      'club',
      'Player-grade breathable 2025/26 Season home football jersey featuring iconic deep blue and garnet vertical stripes. Moisture-wicking matchday fabric with optional custom name and number back printing available.',
      499,
      'Bestseller',
      '/images/products/fc-barcelona-home-25-26.jpg',
      true,
      false,
      true
    ),
    (
      'liverpool-home-25-26',
      'Liverpool Home Jersey 2025/26',
      'Liverpool',
      'England',
      '2025/26 Season',
      'club',
      'Player-grade breathable 2025/26 Season home football jersey in classic crimson red with clean white shoulder trim. Engineered for all-day comfort with optional custom name and number back printing available.',
      499,
      'Popular',
      '/images/products/liverpool-home-25-26.jpg',
      true,
      false,
      true
    ),
    (
      'manchester-city-home-25-26',
      'Manchester City Home Jersey 2025/26',
      'Manchester City',
      'England',
      '2025/26 Season',
      'club',
      'Player-grade breathable 2025/26 Season home football jersey in signature sky blue with tonal diagonal sash detailing. Lightweight ventilated mesh with optional custom name and number back printing available.',
      499,
      'Trending',
      '/images/products/manchester-city-home-25-26.jpg',
      true,
      false,
      true
    ),

    -- New Arrivals (4)
    (
      'arsenal-home-25-26',
      'Arsenal Home Jersey 2025/26',
      'Arsenal',
      'England',
      '2025/26 Season',
      'club',
      'Player-grade breathable 2025/26 Season home football jersey in bold red with contrast white sleeves and geometric jacquard knit. Supports optional custom name and number back printing.',
      499,
      'New Arrival',
      '/images/products/arsenal-home-25-26.jpg',
      false,
      true,
      true
    ),
    (
      'inter-milan-home-25-26',
      'Inter Milan Home Jersey 2025/26',
      'Inter Milan',
      'Italy',
      '2025/26 Season',
      'club',
      'Player-grade breathable 2025/26 Season home football jersey in classic Nerazzurri blue and black stripes. Lightweight moisture-wicking fabric with optional custom name and number back printing available.',
      499,
      'New Arrival',
      '/images/products/inter-milan-home-25-26.jpg',
      false,
      true,
      true
    ),
    (
      'bayern-munich-home-25-26',
      'Bayern Munich Home Jersey 2025/26',
      'Bayern Munich',
      'Germany',
      '2025/26 Season',
      'club',
      'Player-grade breathable 2025/26 Season club jersey in crisp white with red athletic graphic detailing and trim. Moisture-wicking performance fabric with optional custom name and number back printing.',
      499,
      'New Arrival',
      '/images/products/bayern-munich-home-25-26.jpg',
      false,
      true,
      true
    ),
    (
      'chelsea-home-25-26',
      'Chelsea Home Jersey 2025/26',
      'Chelsea',
      'England',
      '2025/26 Season',
      'club',
      'Player-grade breathable 2025/26 Season home football jersey in royal blue with dynamic tonal wave pattern. Lightweight matchday comfort with optional custom name and number back printing available.',
      499,
      'New Arrival',
      '/images/products/chelsea-home-25-26.jpg',
      false,
      true,
      true
    )
  on conflict (slug) do update set
    name = excluded.name,
    club = excluded.club,
    country = excluded.country,
    season = excluded.season,
    category = excluded.category,
    description = excluded.description,
    price_bdt = excluded.price_bdt,
    badge = excluded.badge,
    image_url = excluded.image_url,
    is_featured = excluded.is_featured,
    is_new_arrival = excluded.is_new_arrival,
    is_active = true,
    updated_at = now()
  returning id, slug
),
sizes(size, initial_stock) as (
  values
    ('S', 20),
    ('M', 25),
    ('L', 25),
    ('XL', 20),
    ('XXL', 15)
)
insert into public.product_variants (
  product_id,
  size,
  stock_quantity,
  is_available
)
select
  sp.id,
  s.size,
  s.initial_stock,
  true
from seeded_products sp
cross join sizes s
on conflict (product_id, size) do update set
  stock_quantity = greatest(public.product_variants.stock_quantity, excluded.stock_quantity),
  is_available = true,
  updated_at = now();
