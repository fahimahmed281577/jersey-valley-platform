-- =============================================================================
-- JERSEY VALLEY — PHASE 4 MIGRATION: MANUAL MFS PAYMENTS (bKash & Nagad)
-- =============================================================================
-- IMPORTANT:
--   • Review and apply this SQL manually in your Supabase SQL Editor.
--   • Fully idempotent and backwards-compatible:
--       - Existing COD orders remain 100% valid (`payment_method = 'COD'`,
--         `payment_status = 'unpaid'`).
--       - Existing 11-argument calls to `create_guest_order_with_items(...)`
--         continue working unchanged via DEFAULT NULL parameters.
--       - Stock deduction policy is unchanged: orders always start at
--         'Order Placed' with `stock_deducted = false`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. EXTEND `public.orders` FOR bKash & Nagad MANUAL PAYMENT PROOF
-- -----------------------------------------------------------------------------
do $$
declare
  v_conname text;
begin
  -- Drop any existing check constraint restricting payment_method solely to 'COD'
  for v_conname in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.orders'::regclass
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%payment_method%'
  loop
    execute format('alter table public.orders drop constraint %I', v_conname);
  end loop;
end
$$;

alter table public.orders
  alter column payment_method set default 'COD';

alter table public.orders
  add constraint chk_orders_payment_method
  check (payment_method in ('COD', 'BKASH', 'NAGAD'));

alter table public.orders
  add column if not exists payment_sender_number text,
  add column if not exists payment_trx_id text,
  add column if not exists payment_screenshot_url text,
  add column if not exists payment_status text not null default 'unpaid';

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'chk_orders_payment_status'
       and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint chk_orders_payment_status
      check (payment_status in ('unpaid', 'pending_verification', 'verified', 'rejected'));
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'chk_orders_manual_mfs_fields'
       and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint chk_orders_manual_mfs_fields
      check (
        payment_method = 'COD'
        or (
          payment_sender_number is not null
          and payment_sender_number ~ '^01[3-9][0-9]{8}$'
          and payment_trx_id is not null
          and char_length(btrim(payment_trx_id)) between 6 and 24
          and payment_screenshot_url is not null
          and char_length(btrim(payment_screenshot_url)) > 0
        )
      );
  end if;
end
$$;

create index if not exists idx_orders_payment_status
  on public.orders (payment_method, payment_status);

-- -----------------------------------------------------------------------------
-- 2. PRIVATE STORAGE BUCKET FOR PAYMENT PROOFS (`payment-proofs`)
-- -----------------------------------------------------------------------------
-- Private bucket (`public = false`): customers upload via validated Next.js
-- server route using SUPABASE_SERVICE_ROLE_KEY, and Admins inspect screenshots
-- via authenticated server-signed URLs. No public anon read/write policies exist.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-proofs',
  'payment-proofs',
  false,
  1048576,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = 1048576,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']::text[];

-- -----------------------------------------------------------------------------
-- 3. EXTEND ATOMIC `create_guest_order_with_items` RPC (BACKWARDS-COMPATIBLE)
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
  p_payment_screenshot_url text default null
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
  v_payment_status text;
  v_clean_sender text;
  v_clean_trx text;
  v_clean_proof text;
begin
  -- 1. Idempotent replay: never create a second order for the same key
  select * into v_existing
    from public.orders
   where idempotency_key = p_idempotency_key;

  if found then
    return jsonb_build_object('status', 'replayed', 'order', to_jsonb(v_existing));
  end if;

  -- 2. Server-authoritative payment method & proof guards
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

  if p_delivery_zone = 'inside_sylhet' and p_delivery_charge_bdt <> 70 then
    raise exception 'INVALID_DELIVERY_CHARGE';
  end if;

  if p_delivery_zone = 'outside_sylhet' and p_delivery_charge_bdt <> 120 then
    raise exception 'INVALID_DELIVERY_CHARGE';
  end if;

  if p_delivery_zone not in ('inside_sylhet', 'outside_sylhet') then
    raise exception 'INVALID_DELIVERY_ZONE';
  end if;

  if p_total_bdt is distinct from p_subtotal_bdt + p_delivery_charge_bdt then
    raise exception 'INVALID_ORDER_TOTAL';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_ORDER_ITEMS';
  end if;

  -- 2b. Authoritative line pricing & duplicate-line cap (C-4)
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

  -- 2c. Variant-wide stock availability check (D-1 — read-only, no deduction)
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

  -- 3. Generate collision-resistant order number & insert parent order
  for v_attempt in 1..5 loop
    v_order_number := 'JV-' || to_char(now() at time zone 'UTC', 'YYMMDD') || '-' ||
      upper(substr(encode(extensions.gen_random_bytes(3), 'hex'), 1, 4));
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
        delivery_charge_bdt,
        total_bdt,
        status,
        stock_deducted
      )
      values (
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
      if v_attempt = 5 then
        raise;
      end if;
    end;
  end loop;

  -- 4. Insert all order items atomically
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

revoke all on function public.create_guest_order_with_items(
  text, text, text, text, text, text, text, integer, integer, integer, jsonb, text, text, text
) from public, anon, authenticated;

grant execute on function public.create_guest_order_with_items(
  text, text, text, text, text, text, text, integer, integer, integer, jsonb, text, text, text
) to service_role;

-- -----------------------------------------------------------------------------
-- 4. ADMIN PAYMENT VERIFICATION RPC (`update_order_payment_status`)
-- -----------------------------------------------------------------------------
create or replace function public.update_order_payment_status(
  p_order_id uuid,
  p_payment_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  if p_payment_status not in ('verified', 'rejected', 'pending_verification') then
    raise exception 'INVALID_PAYMENT_STATUS';
  end if;

  select * into v_order
    from public.orders
   where id = p_order_id
   for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  update public.orders
     set payment_status = p_payment_status,
         updated_at = now()
   where id = p_order_id
   returning * into v_order;

  return jsonb_build_object(
    'status', 'updated',
    'order_id', v_order.id,
    'payment_status', v_order.payment_status
  );
end;
$$;

revoke all on function public.update_order_payment_status(uuid, text)
  from public, anon, authenticated;

grant execute on function public.update_order_payment_status(uuid, text)
  to service_role;
