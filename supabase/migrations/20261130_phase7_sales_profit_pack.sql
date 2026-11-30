-- =============================================================================
-- Jersey Valley — Phase 7: Sales, AOV & Profit Pack
-- File: supabase/migrations/20261130_phase7_sales_profit_pack.sql
-- Safe to run multiple times (100% idempotent).
--
-- Includes:
--   1. public.coupons (server-only promo codes, strict RLS)
--   2. Order discount columns (coupon_code, coupon_discount_bdt, bundle_discount_bdt)
--      + Product cost column (cost_bdt)
--   3. public.product_reviews (approved-only public read RLS)
--   4. review-photos public storage bucket (3MB, JPEG/PNG/WebP only, no SVG)
--   5. service_role grants + PostgREST schema reload
-- =============================================================================

-- 1. Coupons Table (Strictly Server-Validated)
CREATE TABLE IF NOT EXISTS public.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE
    CHECK (code = upper(btrim(code)) AND char_length(code) BETWEEN 3 AND 32),
  discount_type text NOT NULL
    CHECK (discount_type IN ('percentage', 'fixed_bdt', 'free_shipping')),
  discount_value integer NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  min_order_bdt integer NOT NULL DEFAULT 0 CHECK (min_order_bdt >= 0),
  max_discount_bdt integer,
  usage_limit integer,
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  is_active boolean NOT NULL DEFAULT true,
  starts_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_coupons_code ON public.coupons (code);
CREATE INDEX IF NOT EXISTS idx_coupons_active_updated ON public.coupons (is_active, updated_at DESC);

ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.coupons FROM PUBLIC;
REVOKE ALL ON TABLE public.coupons FROM anon;
REVOKE ALL ON TABLE public.coupons FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.coupons TO service_role;

-- 2. Order Discount Columns & Product Cost Column
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS coupon_code text,
  ADD COLUMN IF NOT EXISTS coupon_discount_bdt integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bundle_discount_bdt integer NOT NULL DEFAULT 0;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS cost_bdt integer NOT NULL DEFAULT 280 CHECK (cost_bdt >= 0);

-- 3. Verified Customer Photo Reviews Table
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  customer_name text NOT NULL
    CHECK (char_length(btrim(customer_name)) BETWEEN 2 AND 80),
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL
    CHECK (char_length(btrim(comment)) BETWEEN 5 AND 800),
  photo_url text,
  order_reference text,
  is_verified_buyer boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_status
  ON public.product_reviews (product_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_reviews_status_created
  ON public.product_reviews (status, created_at DESC);

ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.product_reviews FROM PUBLIC;
REVOKE ALL ON TABLE public.product_reviews FROM anon;
REVOKE ALL ON TABLE public.product_reviews FROM authenticated;
GRANT SELECT ON TABLE public.product_reviews TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.product_reviews TO service_role;

DROP POLICY IF EXISTS "Public can view approved product reviews" ON public.product_reviews;
CREATE POLICY "Public can view approved product reviews"
  ON public.product_reviews
  FOR SELECT
  TO anon, authenticated
  USING (status = 'approved');

-- 4. Public Storage Bucket `review-photos` (3MB max, JPEG/PNG/WebP only — strictly no SVG)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'review-photos',
  'review-photos',
  true,
  3145728,
  ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public can view review-photos" ON storage.objects;
CREATE POLICY "Public can view review-photos"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'review-photos');

-- 5. Ensure service_role full access + reload PostgREST schema cache
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

NOTIFY pgrst, 'reload schema';
