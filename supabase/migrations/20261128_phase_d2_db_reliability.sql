-- =============================================================================
-- JERSEY VALLEY — PHASE D2: DATABASE RELIABILITY (ADDITIVE ONLY)
-- Review and apply MANUALLY in the Supabase SQL Editor. No app code path
-- executes this DDL. Pre-checks fail closed, matching schema.sql conventions.
-- =============================================================================

-- 1. delivery_notes length cap (parity with app validation: 250 chars)
--    Pre-check: must be 0 before applying.
--    select count(*) from public.orders
--     where delivery_notes is not null
--       and char_length(btrim(delivery_notes)) > 250;
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'chk_orders_delivery_notes_len'
       and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint chk_orders_delivery_notes_len
      check (delivery_notes is null
             or char_length(btrim(delivery_notes)) between 0 and 250);
  end if;
end
$$;

-- 2. Admin ledger / dashboard support index
create index if not exists idx_orders_status_created
  on public.orders (status, created_at desc);

-- 3. Optional hardening for order tracking (pairs with the app-side ilike->eq
--    change in §6). Guarantees stored order numbers are uppercase so the
--    existing idx_orders_tracking(upper(order_number), order_phone) is usable
--    by an exact-match query. Pre-check: must be 0.
--    select count(*) from public.orders where order_number <> upper(order_number);
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'chk_orders_order_number_uppercase'
       and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint chk_orders_order_number_uppercase
      check (order_number = upper(order_number));
  end if;
end
$$;

-- Explicitly NOT included (audit decision):
--   * orders(order_phone) btree   — no current query can use it
--   * guest_cart_items(cart_id)   — redundant with uq_guest_cart_line; table unused
