-- =============================================================================
-- JERSEY VALLEY — 8 NATIONAL TEAM & RETRO JERSEYS SEED (BDT 499)
-- =============================================================================
-- Idempotent seed: safe to re-run in the Supabase SQL Editor at any time.
--   • Upserts 4 active National Team Jerseys (`category = 'national'`) and
--     4 active Retro Jerseys (`category = 'retro'`) via ON CONFLICT (slug) DO UPDATE.
--   • Upserts S, M, L, XL, XXL variants with 15–25 units per size via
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
    -- National Team Jerseys (4)
    (
      'argentina-home-2026',
      'Argentina Home Jersey 2026',
      'Argentina',
      'Argentina',
      '2026 Edition',
      'national',
      'Player-grade breathable 2026 Edition Argentina home national team jersey in classic sky blue and white vertical stripes with metallic gold trim. Moisture-wicking matchday fabric with optional custom name and number back printing available.',
      499,
      'Bestseller',
      '/images/products/argentina-home-2026.jpg',
      false,
      false,
      true
    ),
    (
      'brazil-home-2026',
      'Brazil Home Jersey 2026',
      'Brazil',
      'Brazil',
      '2026 Edition',
      'national',
      'Player-grade breathable 2026 Edition Brazil home national team jersey in vibrant canary yellow with emerald green collar and cuff accents. Lightweight ventilated knit with optional custom name and number back printing available.',
      499,
      'Popular',
      '/images/products/brazil-home-2026.jpg',
      false,
      false,
      true
    ),
    (
      'portugal-home-2026',
      'Portugal Home Jersey 2026',
      'Portugal',
      'Portugal',
      '2026 Edition',
      'national',
      'Player-grade breathable 2026 Edition Portugal home national team jersey in rich crimson red with deep green and gold athletic trim. Engineered for all-day comfort with optional custom name and number back printing available.',
      499,
      'Trending',
      '/images/products/portugal-home-2026.jpg',
      false,
      false,
      true
    ),
    (
      'france-home-2026',
      'France Home Jersey 2026',
      'France',
      'France',
      '2026 Edition',
      'national',
      'Player-grade breathable 2026 Edition France home national team jersey in deep royal blue with crisp tricolor collar detailing. Lightweight performance knit with optional custom name and number back printing available.',
      499,
      'New Season',
      '/images/products/france-home-2026.jpg',
      false,
      false,
      true
    ),

    -- Retro Jerseys (4)
    (
      'brazil-2002-retro',
      'Brazil 2002 World Cup Retro',
      'Brazil',
      'Brazil',
      '2002 Retro',
      'retro',
      'Player-grade breathable 2002 Retro Brazil heritage jersey in iconic canary yellow with sweeping emerald green side panels and classic V-neck trim. Lightweight matchday comfort with optional custom name and number back printing available.',
      499,
      'Iconic',
      '/images/products/brazil-2002-retro.jpg',
      false,
      false,
      true
    ),
    (
      'manchester-united-07-08-retro',
      'Manchester United 2007/08 Retro',
      'Manchester United',
      'England',
      '2007/08 Retro',
      'retro',
      'Player-grade breathable 2007/08 Retro crimson red heritage football jersey with signature white collar piping and classic European title-era styling. Supports optional custom name and number back printing.',
      499,
      'Legend',
      '/images/products/manchester-united-07-08-retro.jpg',
      false,
      false,
      true
    ),
    (
      'fc-barcelona-14-15-retro',
      'FC Barcelona 2014/15 Retro',
      'FC Barcelona',
      'Spain',
      '2014/15 Retro',
      'retro',
      'Player-grade breathable 2014/15 Retro heritage jersey featuring bold wide royal blue and garnet stripes with classic collar detailing. Lightweight moisture-wicking knit with optional custom name and number back printing available.',
      499,
      'Iconic',
      '/images/products/fc-barcelona-14-15-retro.jpg',
      false,
      false,
      true
    ),
    (
      'ac-milan-06-07-retro',
      'AC Milan 2006/07 Retro',
      'AC Milan',
      'Italy',
      '2006/07 Retro',
      'retro',
      'Player-grade breathable 2006/07 Retro Rossoneri heritage jersey in iconic black and crimson vertical stripes with crisp white V-neck trim. Engineered for comfort with optional custom name and number back printing available.',
      499,
      'Classic',
      '/images/products/ac-milan-06-07-retro.jpg',
      false,
      false,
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
