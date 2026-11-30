-- =============================================================================
-- Jersey Valley — Phase 6: Daily Operations & Loss Prevention Pack
-- File: supabase/migrations/20261130_phase6_operations_pack.sql
-- Safe to run multiple times (100% idempotent).
--
-- Includes:
--   1. public.incomplete_orders table (abandoned checkout capture, strict PII RLS)
--   2. Courier columns on public.orders (Steadfast / Pathao / RedX / Sundarban)
--   3. service_role grants + PostgREST schema reload
-- =============================================================================

-- 1. Incomplete / Abandoned Checkout Capture Table
CREATE TABLE IF NOT EXISTS public.incomplete_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_token text NOT NULL UNIQUE,
  full_name text,
  phone text NOT NULL,
  phone_normalized text NOT NULL,
  address text,
  city text,
  cart_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal_bdt integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'contacted', 'recovered', 'dismissed')),
  converted_order_id uuid,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_incomplete_orders_status_updated
  ON public.incomplete_orders (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_incomplete_orders_phone_normalized
  ON public.incomplete_orders (phone_normalized);

-- Strict PII Security: block all anon & authenticated access
ALTER TABLE public.incomplete_orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.incomplete_orders FROM PUBLIC;
REVOKE ALL ON TABLE public.incomplete_orders FROM anon;
REVOKE ALL ON TABLE public.incomplete_orders FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.incomplete_orders TO service_role;

-- 2. Courier Columns on public.orders (idempotent)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS courier_name text,
  ADD COLUMN IF NOT EXISTS courier_consignment_id text,
  ADD COLUMN IF NOT EXISTS courier_tracking_code text,
  ADD COLUMN IF NOT EXISTS courier_status text,
  ADD COLUMN IF NOT EXISTS courier_dispatched_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_orders_courier_tracking_code
  ON public.orders (courier_tracking_code)
  WHERE courier_tracking_code IS NOT NULL;

-- 3. Ensure service_role has full access across public schema
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- 4. Notify PostgREST to reload schema cache immediately
NOTIFY pgrst, 'reload schema';
