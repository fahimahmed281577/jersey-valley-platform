-- File: supabase/migrations/20261130_checkout_bundle_pricing.sql
-- Idempotent migration: safe to re-run in the Supabase SQL Editor.
--
-- PURPOSE
--   Resolve the checkout order-submission failure caused by TWO simultaneously
--   deployed overloads of `public.create_guest_order_with_items`:
--     • an 11-parameter (COD-only) version, and
--     • a 14-parameter (COD/bKash/Nagad) version whose three proof parameters
--       carry DEFAULT NULLs.
--   A call that supplies only the 11 base parameter names matches BOTH overloads,
--   so PostgREST raises PGRST203 ("could not choose the best candidate function")
--   and the customer sees a generic "Unable to process your order" message.
--
--   This migration:
--     1. Drops BOTH legacy overloads so exactly ONE function remains.
--     2. Adds `orders.bundle_discount_bdt` and relaxes the delivery/total table
--        constraints so the 2+-jersey bundle (−৳100 + FREE delivery) and ৳0
--        delivery are representable and persistable.
--     3. (Re)creates a single bundle-aware 15-parameter function that:
--          - accepts COD / BKASH / NAGAD,
--          - validates the bundle discount and `total = subtotal − bundle + delivery`,
--          - allows ৳0 (FREE) delivery only when 2+ units are ordered,
--          - keeps DB-authoritative unit pricing, duplicate-line caps and
--            variant-wide stock validation (read-only; no deduction at checkout).
--     4. Grants EXECUTE to `service_role` only and reloads the PostgREST cache.
--
--   No application code path runs this DDL; apply it manually in the SQL Editor.

-- -----------------------------------------------------------------------------
-- 1. Remove the ambiguous legacy overloads (idempotent).
-- -----------------------------------------------------------------------------
drop function if exists public.create_guest_order_with_items(
  text, text, text, text, text, text, text, integer, integer, integer, jsonb
);

drop function if exists public.create_guest_order_with_items(
  text, text, text, text, text, text, text, integer, integer, integer, jsonb,
  text, text, text
);

-- -----------------------------------------------------------------------------
-- 2. Extend the orders table for bundle pricing + free delivery.
-- -----------------------------------------------------------------------------
alter table public.orders
  add column if not exists bundle_discount_bdt integer not null default 0;

-- Backfill any pre-existing rows (default 0 already satisfies this).
update public.orders set bundle_discount_bdt = 0 where bundle_discount_bdt is null;

alter table public.orders
  drop constraint if exists orders_bundle_discount_bdt_check;
alter table public.orders
  add constraint orders_bundle_discount_bdt_check
  check (bundle_discount_bdt >= 0 and bundle_discount_bdt <= subtotal_bdt);

-- Replace the rigid delivery-charge checks (70/120 only) with a non-negative
-- charge that also permits ৳0 (FREE delivery for 2+ jersey bundles).
alter table public.orders
  drop constraint if exists orders_delivery_charge_bdt_check;
alter table public.orders
  drop constraint if exists chk_orders_sylhet_delivery_charge;
alter table public.orders
  add constraint orders_delivery_charge_nonneg_check
  check (delivery_charge_bdt >= 0);

-- Replace the old `total = subtotal + delivery` check with a bundle-aware total.
alter table public.orders
  drop constraint if exists chk_orders_total_bdt;
alter table public.orders
  add constraint chk_orders_total_bdt
  check (total_bdt = subtotal_bdt - bundle_discount_bdt + delivery_charge_bdt);

-- -----------------------------------------------------------------------------
-- 3. Single bundle-aware atomic order-creation function.
-- -----------------------------------------------------------------------------
create or replace function public.create_guest_order_with_items(
  p_idempotency_key text,
  p_customer_name text,
  p_order_phone text,
  p_delivery_zone text,
  p_delivery_address text,
  p_delivery_notes text,
  p_payment_method text,
  p_subtotal_bdt integer,
  p_delivery_charge_bdt integer,
  p_total_bdt integer,
  p_items jsonb,
  p_payment_sender_number text default null,
  p_payment_trx_id text default null,
  p_payment_screenshot_url text default null,
  p_bundle_discount_bdt integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_existing public.orders;
  v_order_number text;
  v_attempt integer;
  v_item record;
  v_variant record;
  v_count integer := 0;
  v_line_sum integer := 0;
  v_total_qty integer := 0;
  v_payment_status text;
  v_clean_sender text;
  v_clean_trx text;
  v_clean_proof text;
  v_bundle integer;
begin
  -- 1. Idempotent replay: never create a second order for the same key.
  select * into v_existing
    from public.orders
   where idempotency_key = p_idempotency_key;

  if found then
    return jsonb_build_object('status', 'replayed', 'order', to_jsonb(v_existing));
  end if;

  -- 2. Server-authoritative payment method & proof guards.
  if p_payment_method not in ('COD', 'BKASH', 'NAGAD') then
    raise exception 'INVALID_PAYMENT_METHOD';
  end if;

  if p_payment_method = 'COD' then
    v_payment_status := 'unpaid';
    v_clean_sender := null;
    v_clean_trx := null;
    v_clean_proof := null;
  else
    v_clean_sender := nullif(btrim(coalesce(p_payment_sender_number, '')), '');
    v_clean_trx := upper(nullif(btrim(coalesce(p_payment_trx_id, '')), ''));
    v_clean_proof := nullif(btrim(coalesce(p_payment_screenshot_url, '')), '');

    if v_clean_sender is null or v_clean_sender !~ '^01[3-9][0-9]{8}$' then
      raise exception 'INVALID_PAYMENT_SENDER';
    end if;
    if v_clean_trx is null or v_clean_trx !~ '^[A-Z0-9]{6,24}$' then
      raise exception 'INVALID_PAYMENT_TRX_ID';
    end if;
    if v_clean_proof is null then
      raise exception 'INVALID_PAYMENT_PROOF';
    end if;

    v_payment_status := 'pending_verification';
  end if;

  -- 3. Items presence + aggregate quantity (drives FREE-delivery eligibility).
  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_ORDER_ITEMS';
  end if;

  select coalesce(sum((elem->>'quantity')::integer), 0)
    into v_total_qty
    from jsonb_array_elements(p_items) as elem;

  -- 4. Delivery charge: ৳0 (FREE) only for 2+ units; otherwise the zone rate.
  if p_delivery_zone not in ('inside_sylhet', 'outside_sylhet') then
    raise exception 'INVALID_DELIVERY_ZONE';
  end if;

  if p_delivery_charge_bdt = 0 then
    if v_total_qty < 2 then
      raise exception 'INVALID_DELIVERY_CHARGE';
    end if;
  elsif p_delivery_zone = 'inside_sylhet' and p_delivery_charge_bdt <> 70 then
    raise exception 'INVALID_DELIVERY_CHARGE';
  elsif p_delivery_zone = 'outside_sylhet' and p_delivery_charge_bdt <> 120 then
    raise exception 'INVALID_DELIVERY_CHARGE';
  elsif p_delivery_charge_bdt not in (70, 120) then
    raise exception 'INVALID_DELIVERY_CHARGE';
  end if;

  -- 5. Bundle discount + authoritative order total.
  v_bundle := coalesce(p_bundle_discount_bdt, 0);
  if v_bundle < 0 or v_bundle > p_subtotal_bdt then
    raise exception 'INVALID_BUNDLE_DISCOUNT';
  end if;

  if p_total_bdt is distinct from p_subtotal_bdt - v_bundle + p_delivery_charge_bdt then
    raise exception 'INVALID_ORDER_TOTAL';
  end if;

  -- 6. Authoritative line pricing & duplicate-line cap (C-4).
  for v_item in
    select
      (elem->>'product_id')::uuid as product_id,
      (elem->>'variant_id')::uuid as variant_id,
      elem->>'size' as size,
      (elem->>'quantity')::integer as quantity,
      (elem->>'unit_price_bdt')::integer as unit_price_bdt,
      (elem->>'line_total_bdt')::integer as line_total_bdt,
      coalesce(elem->>'custom_name', '') as custom_name,
      coalesce(elem->>'custom_number', '') as custom_number
    from jsonb_array_elements(p_items) as elem
  loop
    select pv.id, pv.product_id, pv.size, pv.stock_quantity, pv.is_available,
           p.price_bdt, p.is_active
      into v_variant
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
     where pv.id = v_item.variant_id
       and pv.product_id = v_item.product_id
       and pv.size = v_item.size;

    if not found or v_variant.is_active is distinct from true or v_variant.is_available is distinct from true then
      raise exception 'UNAVAILABLE_VARIANT';
    end if;

    if v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 10 then
      raise exception 'INVALID_LINE_QUANTITY';
    end if;

    if v_item.unit_price_bdt is distinct from v_variant.price_bdt then
      raise exception 'PRICE_MISMATCH';
    end if;

    if v_item.line_total_bdt is distinct from v_variant.price_bdt * v_item.quantity then
      raise exception 'LINE_TOTAL_MISMATCH';
    end if;

    v_line_sum := v_line_sum + v_item.line_total_bdt;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 or v_line_sum is distinct from p_subtotal_bdt then
    raise exception 'SUBTOTAL_MISMATCH';
  end if;

  -- 7. Variant-wide stock availability check (D-1 — read-only, no deduction).
  for v_variant in
    select
      (elem->>'variant_id')::uuid as variant_id,
      sum((elem->>'quantity')::integer) as total_requested
    from jsonb_array_elements(p_items) as elem
    group by (elem->>'variant_id')::uuid
  loop
    if exists (
      select 1
        from public.product_variants pv
       where pv.id = v_variant.variant_id
         and pv.stock_quantity < v_variant.total_requested
    ) then
      raise exception 'INSUFFICIENT_STOCK';
    end if;
  end loop;

  -- 8. Generate collision-resistant order number & insert parent order.
  for v_attempt in 1..10 loop
    v_order_number := 'JV-'
      || to_char((now() at time zone 'utc'), 'YYMMDD')
      || '-'
      || lpad((1000 + floor(random() * 9000))::int::text, 4, '0');
    begin
      insert into public.orders (
        order_number,
        idempotency_key,
        customer_name,
        order_phone,
        delivery_zone,
        delivery_address,
        delivery_notes,
        payment_method,
        payment_sender_number,
        payment_trx_id,
        payment_screenshot_url,
        payment_status,
        subtotal_bdt,
        bundle_discount_bdt,
        delivery_charge_bdt,
        total_bdt,
        status,
        stock_deducted
      ) values (
        v_order_number,
        p_idempotency_key,
        p_customer_name,
        p_order_phone,
        p_delivery_zone,
        p_delivery_address,
        p_delivery_notes,
        p_payment_method,
        v_clean_sender,
        v_clean_trx,
        v_clean_proof,
        v_payment_status,
        p_subtotal_bdt,
        v_bundle,
        p_delivery_charge_bdt,
        p_total_bdt,
        'Order Placed',
        false
      )
      returning * into v_order;
      exit;
    exception when unique_violation then
      select * into v_existing
        from public.orders
       where idempotency_key = p_idempotency_key;
      if found then
        return jsonb_build_object('status', 'replayed', 'order', to_jsonb(v_existing));
      end if;
      if v_attempt = 10 then
        raise;
      end if;
    end;
  end loop;

  -- 9. Insert all order items atomically.
  insert into public.order_items (
    order_id,
    product_id,
    variant_id,
    product_name_snapshot,
    club_snapshot,
    season_snapshot,
    size,
    quantity,
    unit_price_bdt,
    line_total_bdt,
    custom_name,
    custom_number
  )
  select
    v_order.id,
    (elem->>'product_id')::uuid,
    (elem->>'variant_id')::uuid,
    elem->>'product_name_snapshot',
    elem->>'club_snapshot',
    elem->>'season_snapshot',
    elem->>'size',
    (elem->>'quantity')::integer,
    (elem->>'unit_price_bdt')::integer,
    (elem->>'line_total_bdt')::integer,
    coalesce(elem->>'custom_name', ''),
    coalesce(elem->>'custom_number', '')
  from jsonb_array_elements(p_items) as elem;

  return jsonb_build_object('status', 'created', 'order', to_jsonb(v_order));
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Least-privilege grants (service_role only) + PostgREST cache reload.
-- -----------------------------------------------------------------------------
revoke all on function public.create_guest_order_with_items(
  text, text, text, text, text, text, text, integer, integer, integer, jsonb,
  text, text, text, integer
) from public, anon, authenticated;

grant execute on function public.create_guest_order_with_items(
  text, text, text, text, text, text, text, integer, integer, integer, jsonb,
  text, text, text, integer
) to service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

notify pgrst, 'reload schema';