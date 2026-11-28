-- =============================================================================
-- JERSEY VALLEY — LIVE STORE TRANSFORMATION (PHASE A — SECURITY REMEDIATED)
-- ADDITIVE MIGRATION: PRODUCT CRUD, SOFT ARCHIVE, SEO, PRIVATE/PUBLIC STORAGE
-- & ATOMIC PRODUCT IMAGE GALLERY SYNCHRONIZATION
-- =============================================================================
-- IMPORTANT:
--   • Review carefully and execute MANUALLY in the Supabase SQL Editor.
--   • Do NOT execute automated migrations from application code.
--   • 100% additive: preserves all existing product IDs, slugs, prices,
--     variants, orders, order_items, and foreign keys.
--   • Preserves all confirmed business rules (COD only, Sylhet ৳70 / Outside ৳120,
--     Admin-confirm atomic stock deduction, D-1 variant-wide validation, D-2 manual restock).
--
-- SECURITY REMEDIATIONS INCLUDED:
--   • HIGH-1: Dual-bucket Storage architecture (`product-images-private` for
--             draft/archived assets with zero public access; `product-images`
--             for published assets with NO `storage.objects` SELECT policy so
--             anonymous bucket listing/enumeration is blocked).
--   • HIGH-2: Composite FK `(product_id, variant_id)` referencing
--             `public.product_variants(product_id, id) ON DELETE SET NULL (variant_id)`
--             preventing cross-product variant references.
--   • HIGH-3: Hardened manual rollback with destructive-warning, backup
--             requirement, precondition check, and `service_role` grant revoke.
--   • MEDIUM-1: Precondition-checked `CHECK (archived_at IS NULL OR is_active = false)`
--             invariant on `public.products`.
--   • MEDIUM-2: Transaction-safe `SECURITY DEFINER` RPCs (pinned `search_path = ''`,
--             `service_role` EXECUTE only) for atomic primary-image &
--             `products.image_url` synchronization under `FOR UPDATE` row locking.
--   • LOW-1: Least-privilege `service_role` grants on `public.products`
--            (`SELECT, INSERT, UPDATE` only — NO `DELETE`).
--   • LOW-2: `REVOKE ALL ... FROM PUBLIC, anon, authenticated` + partial index
--            on `public.product_images(variant_id) WHERE variant_id IS NOT NULL`.
--   • LOW-3: Conservative DB-level URL scheme/path and text length constraints.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ADDITIVE COLUMNS, CONSTRAINTS & INDEXES ON public.products
-- -----------------------------------------------------------------------------
alter table public.products
  add column if not exists seo_title text,
  add column if not exists seo_description text,
  add column if not exists archived_at timestamptz;

-- MEDIUM-1 & LOW-3: Pre-check existing rows and add constraints safely.
-- Fails closed if inconsistent archived+active rows already exist; never
-- silently mutates production data.
do $$
declare
  v_inconsistent_count integer;
begin
  select count(*)
    into v_inconsistent_count
    from public.products
   where archived_at is not null
     and is_active = true;

  if v_inconsistent_count > 0 then
    raise exception
      'PHASE_A_PRECHECK_FAILED: % archived product(s) still have is_active = true. Resolve manually before applying chk_products_archived_inactive.',
      v_inconsistent_count;
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'chk_products_archived_inactive'
       and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint chk_products_archived_inactive
      check (archived_at is null or is_active = false);
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'chk_products_seo_title_len'
       and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint chk_products_seo_title_len
      check (seo_title is null or char_length(seo_title) <= 160);
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'chk_products_seo_description_len'
       and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint chk_products_seo_description_len
      check (seo_description is null or char_length(seo_description) <= 320);
  end if;
end
$$;

create index if not exists idx_products_active_not_archived
  on public.products (is_active, archived_at, category);

-- -----------------------------------------------------------------------------
-- 2. SUPPORTING UNIQUE CONSTRAINT ON public.product_variants (HIGH-2)
-- -----------------------------------------------------------------------------
-- Required so public.product_images can enforce a composite foreign key
-- (product_id, variant_id) -> public.product_variants(product_id, id).
do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'uq_product_variants_product_id_id'
       and conrelid = 'public.product_variants'::regclass
  ) then
    alter table public.product_variants
      add constraint uq_product_variants_product_id_id
      unique (product_id, id);
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 3. CREATE public.product_images TABLE (HIGH-1, HIGH-2, LOW-2, LOW-3)
-- -----------------------------------------------------------------------------
create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  image_url text not null check (
    char_length(btrim(image_url)) > 0
    and char_length(image_url) <= 2048
    and image_url !~ '(\.\.|\\)'
    and image_url ~ '^(/images/[A-Za-z0-9._/-]+|private://product-images-private/products/[0-9a-f-]{36}/[A-Za-z0-9._-]+|https://[a-z0-9.-]+/storage/v1/object/public/product-images/products/[0-9a-f-]{36}/[A-Za-z0-9._-]+)$'
  ),
  alt_text text not null default '' check (char_length(alt_text) <= 200),
  sort_order integer not null default 0 check (sort_order >= 0),
  is_primary boolean not null default false,
  variant_id uuid null,
  storage_bucket text null check (
    storage_bucket is null
    or storage_bucket in ('product-images-private', 'product-images')
  ),
  storage_path text null check (
    storage_path is null
    or (
      char_length(btrim(storage_path)) > 0
      and char_length(storage_path) <= 512
      and storage_path !~ '(\.\.|\\)'
      and storage_path ~ '^products/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
    )
  ),
  created_at timestamptz not null default now(),
  constraint chk_product_images_storage_pair check (
    (storage_bucket is null) = (storage_path is null)
  ),
  -- MEDIUM-1: Enforce that every managed Storage path belongs strictly to this product_id.
  constraint chk_product_images_storage_ownership check (
    storage_path is null
    or storage_path like ('products/' || product_id::text || '/%')
  ),
  -- MEDIUM-3: Enforce exact consistency between storage_bucket, storage_path, and image_url.
  constraint chk_product_images_storage_consistency check (
    (
      storage_bucket is null
      and storage_path is null
      and image_url like '/images/%'
    )
    or (
      storage_bucket = 'product-images-private'
      and storage_path is not null
      and image_url = ('private://product-images-private/' || storage_path)
    )
    or (
      storage_bucket = 'product-images'
      and storage_path is not null
      and image_url like ('https://%/storage/v1/object/public/product-images/' || storage_path)
    )
  ),
  constraint fk_product_images_variant_ownership
    foreign key (product_id, variant_id)
    references public.product_variants (product_id, id)
    on delete set null (variant_id)
);

create index if not exists idx_product_images_product_sort
  on public.product_images (product_id, sort_order, created_at);

-- LOW-2: Partial index for variant FK lookups and ON DELETE SET NULL scans.
create index if not exists idx_product_images_variant_id
  on public.product_images (variant_id)
  where variant_id is not null;

-- Enforce at most ONE primary image per product at the database level.
create unique index if not exists uq_product_images_single_primary
  on public.product_images (product_id)
  where is_primary = true;

-- -----------------------------------------------------------------------------
-- 4. ROW-LEVEL SECURITY (RLS) & LEAST-PRIVILEGE GRANTS (LOW-1, LOW-2)
-- -----------------------------------------------------------------------------
alter table public.product_images enable row level security;

-- Public SELECT on products: active and non-archived only.
drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products"
  on public.products for select
  using (is_active = true and archived_at is null);

-- Public SELECT on product_variants: variants of active, non-archived products only.
drop policy if exists "Public can read product variants" on public.product_variants;
create policy "Public can read product variants"
  on public.product_variants for select
  using (
    exists (
      select 1
        from public.products p
       where p.id = product_variants.product_id
         and p.is_active = true
         and p.archived_at is null
    )
  );

-- Public SELECT on product_images: ONLY for active, non-archived parent products,
-- and NEVER exposing private-bucket image rows.
drop policy if exists "Public can read active product images" on public.product_images;
create policy "Public can read active product images"
  on public.product_images for select
  using (
    (storage_bucket is null or storage_bucket = 'product-images')
    and exists (
      select 1
        from public.products p
       where p.id = product_images.product_id
         and p.is_active = true
         and p.archived_at is null
    )
  );

-- LOW-2: Revoke all privileges including from PUBLIC, then grant SELECT only.
revoke all on table public.product_images from public, anon, authenticated;
grant select on table public.product_images to anon, authenticated;

-- LOW-1: Least-privilege server-side Admin grants via service_role ONLY.
-- Note: NO DELETE on public.products (soft archive only).
grant select, insert, update on table public.products to service_role;
grant select, insert, update, delete on table public.product_images to service_role;

-- -----------------------------------------------------------------------------
-- 4.1 DURABLE STORAGE CLEANUP OUTBOX (public.product_storage_cleanup_jobs)
-- -----------------------------------------------------------------------------
-- Records post-commit Storage deletions inside the exact same DB transaction as
-- publish, unpublish, archive, and image deletion so transient Storage errors
-- can never silently orphan objects or lose track of required revocations.
create table if not exists public.product_storage_cleanup_jobs (
  id uuid primary key default gen_random_uuid(),
  -- LOW-1: ON DELETE RESTRICT prevents accidental product deletion from silently
  -- discarding unresolved cleanup jobs and orphaning Storage objects.
  product_id uuid not null references public.products(id) on delete restrict,
  product_image_id uuid null,
  storage_bucket text not null check (
    storage_bucket in ('product-images-private', 'product-images')
  ),
  storage_path text not null check (
    char_length(btrim(storage_path)) > 0
    and char_length(storage_path) <= 512
    and storage_path !~ '(\.\.|\\)'
    and storage_path ~ '^products/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
    and storage_path like ('products/' || product_id::text || '/%')
  ),
  operation_type text not null check (
    operation_type in (
      'unpublish_revoke_public',
      'archive_revoke_public',
      'publish_remove_private',
      'image_delete'
    )
  ),
  status text not null default 'pending' check (
    status in ('pending', 'processing', 'completed', 'failed')
  ),
  attempt_count integer not null default 0 check (
    attempt_count >= 0 and attempt_count <= 20
  ),
  last_error text null check (
    last_error is null or char_length(last_error) <= 300
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  next_retry_at timestamptz not null default now(),
  completed_at timestamptz null
);

create index if not exists idx_storage_cleanup_jobs_due
  on public.product_storage_cleanup_jobs (status, next_retry_at, created_at)
  where status in ('pending', 'processing');

create index if not exists idx_storage_cleanup_jobs_product
  on public.product_storage_cleanup_jobs (product_id, status, created_at desc);

-- Prevent duplicate active cleanup jobs for the same object and operation.
create unique index if not exists uq_storage_cleanup_jobs_active_object
  on public.product_storage_cleanup_jobs (storage_bucket, storage_path, operation_type)
  where status in ('pending', 'processing');

-- Restrictive RLS & least-privilege grants: ZERO public/anonymous access.
alter table public.product_storage_cleanup_jobs enable row level security;
revoke all on table public.product_storage_cleanup_jobs from public, anon, authenticated;
grant select, insert, update on table public.product_storage_cleanup_jobs to service_role;

-- -----------------------------------------------------------------------------
-- 5. ATOMIC PRIMARY-IMAGE SYNCHRONIZATION RPCs (MEDIUM-2)
-- -----------------------------------------------------------------------------
-- All gallery mutations run inside row-locked transactions (`FOR UPDATE` on the
-- parent `public.products` row) so `product_images.is_primary` and
-- `products.image_url` can never diverge under partial failures or concurrency.
-- All functions are SECURITY DEFINER, pinned to `search_path = ''`, fully
-- schema-qualified, and executable by `service_role` ONLY.

create or replace function public.admin_add_product_image(
  p_product_id uuid,
  p_image_url text,
  p_alt_text text default '',
  p_is_primary boolean default false,
  p_variant_id uuid default null,
  p_storage_bucket text default null,
  p_storage_path text default null
)
returns public.product_images
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product record;
  v_existing_count integer;
  v_should_be_primary boolean;
  v_next_sort integer;
  v_inserted public.product_images;
begin
  -- Serialize concurrent gallery mutations for this product.
  select id, is_active, archived_at
    into v_product
    from public.products
   where id = p_product_id
   for update;

  if not found then
    raise exception 'PRODUCT_NOT_FOUND';
  end if;

  select count(*), coalesce(max(sort_order) + 1, 0)
    into v_existing_count, v_next_sort
    from public.product_images
   where product_id = p_product_id;

  v_should_be_primary := coalesce(p_is_primary, false) or (v_existing_count = 0);

  if v_should_be_primary then
    update public.product_images
       set is_primary = false
     where product_id = p_product_id
       and is_primary = true;
  end if;

  insert into public.product_images (
    product_id,
    image_url,
    alt_text,
    sort_order,
    is_primary,
    variant_id,
    storage_bucket,
    storage_path
  ) values (
    p_product_id,
    p_image_url,
    left(btrim(coalesce(p_alt_text, '')), 200),
    v_next_sort,
    v_should_be_primary,
    p_variant_id,
    p_storage_bucket,
    p_storage_path
  )
  returning * into v_inserted;

  if v_should_be_primary then
    update public.products
       set image_url = v_inserted.image_url,
           updated_at = now()
     where id = p_product_id;
  end if;

  return v_inserted;
end;
$$;

revoke all on function public.admin_add_product_image(
  uuid, text, text, boolean, uuid, text, text
) from public, anon, authenticated;
grant execute on function public.admin_add_product_image(
  uuid, text, text, boolean, uuid, text, text
) to service_role;

create or replace function public.admin_update_product_image(
  p_product_id uuid,
  p_image_id uuid,
  p_alt_text text default null,
  p_sort_order integer default null,
  p_is_primary boolean default null
)
returns public.product_images
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.product_images;
  v_updated public.product_images;
begin
  perform 1
     from public.products
    where id = p_product_id
    for update;

  if not found then
    raise exception 'PRODUCT_NOT_FOUND';
  end if;

  select *
    into v_target
    from public.product_images
   where id = p_image_id
     and product_id = p_product_id
   for update;

  if not found then
    raise exception 'PRODUCT_IMAGE_NOT_FOUND';
  end if;

  if p_is_primary is true then
    update public.product_images
       set is_primary = false
     where product_id = p_product_id
       and is_primary = true
       and id <> p_image_id;
  end if;

  update public.product_images
     set alt_text = case
                      when p_alt_text is not null then left(btrim(p_alt_text), 200)
                      else alt_text
                    end,
         sort_order = coalesce(p_sort_order, sort_order),
         is_primary = case
                        when p_is_primary is true then true
                        else is_primary
                      end
   where id = p_image_id
     and product_id = p_product_id
  returning * into v_updated;

  if p_is_primary is true then
    update public.products
       set image_url = v_updated.image_url,
           updated_at = now()
     where id = p_product_id;
  end if;

  return v_updated;
end;
$$;

revoke all on function public.admin_update_product_image(
  uuid, uuid, text, integer, boolean
) from public, anon, authenticated;
grant execute on function public.admin_update_product_image(
  uuid, uuid, text, integer, boolean
) to service_role;

create or replace function public.admin_delete_product_image(
  p_product_id uuid,
  p_image_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product record;
  v_target public.product_images;
  v_replacement public.product_images;
  v_remaining_count integer;
  v_new_primary_url text;
begin
  select id, is_active, image_url
    into v_product
    from public.products
   where id = p_product_id
   for update;

  if not found then
    raise exception 'PRODUCT_NOT_FOUND';
  end if;

  select *
    into v_target
    from public.product_images
   where id = p_image_id
     and product_id = p_product_id
   for update;

  if not found then
    raise exception 'PRODUCT_IMAGE_NOT_FOUND';
  end if;

  select count(*)
    into v_remaining_count
    from public.product_images
   where product_id = p_product_id
     and id <> p_image_id;

  -- Safeguard: never remove the sole primary image of a published product.
  if v_target.is_primary and v_remaining_count = 0 and v_product.is_active then
    raise exception 'CANNOT_DELETE_ONLY_PRIMARY_IMAGE_OF_PUBLISHED_PRODUCT';
  end if;

  delete from public.product_images
   where id = p_image_id
     and product_id = p_product_id;

  -- Durably enqueue Storage object deletion inside the same DB transaction.
  if v_target.storage_bucket is not null and v_target.storage_path is not null then
    insert into public.product_storage_cleanup_jobs (
      product_id,
      product_image_id,
      storage_bucket,
      storage_path,
      operation_type,
      status,
      next_retry_at
    ) values (
      p_product_id,
      p_image_id,
      v_target.storage_bucket,
      v_target.storage_path,
      'image_delete',
      'pending',
      now()
    )
    on conflict (storage_bucket, storage_path, operation_type)
      where status in ('pending', 'processing')
    do nothing;
  end if;

  v_new_primary_url := v_product.image_url;

  if v_target.is_primary then
    select *
      into v_replacement
      from public.product_images
     where product_id = p_product_id
     order by sort_order asc, created_at asc
     limit 1
     for update;

    if found then
      update public.product_images
         set is_primary = true
       where id = v_replacement.id;
      v_new_primary_url := v_replacement.image_url;
    else
      v_new_primary_url := null;
    end if;

    update public.products
       set image_url = v_new_primary_url,
           updated_at = now()
     where id = p_product_id;
  end if;

  return jsonb_build_object(
    'deleted_id', p_image_id,
    'new_primary_url', v_new_primary_url,
    'deleted_storage_bucket', v_target.storage_bucket,
    'deleted_storage_path', v_target.storage_path,
    'deleted_image_url', v_target.image_url
  );
end;
$$;

revoke all on function public.admin_delete_product_image(
  uuid, uuid
) from public, anon, authenticated;
grant execute on function public.admin_delete_product_image(
  uuid, uuid
) to service_role;

create or replace function public.admin_transition_product_image_storage(
  p_product_id uuid,
  p_image_id uuid,
  p_new_image_url text,
  p_new_storage_bucket text,
  p_new_storage_path text
)
returns public.product_images
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated public.product_images;
begin
  perform 1
     from public.products
    where id = p_product_id
    for update;

  if not found then
    raise exception 'PRODUCT_NOT_FOUND';
  end if;

  update public.product_images
     set image_url = p_new_image_url,
         storage_bucket = p_new_storage_bucket,
         storage_path = p_new_storage_path
   where id = p_image_id
     and product_id = p_product_id
  returning * into v_updated;

  if not found then
    raise exception 'PRODUCT_IMAGE_NOT_FOUND';
  end if;

  if v_updated.is_primary then
    update public.products
       set image_url = v_updated.image_url,
           updated_at = now()
     where id = p_product_id;
  end if;

  return v_updated;
end;
$$;

revoke all on function public.admin_transition_product_image_storage(
  uuid, uuid, text, text, text
) from public, anon, authenticated;
grant execute on function public.admin_transition_product_image_storage(
  uuid, uuid, text, text, text
) to service_role;

-- MEDIUM-4: Atomic product creation + optional initial local primary image.
-- Inserts both public.products and public.product_images in ONE transaction so
-- an image constraint failure can never leave an orphaned product row.
create or replace function public.admin_create_product_with_image(
  p_name text,
  p_slug text,
  p_club text,
  p_country text,
  p_season text,
  p_category text,
  p_description text,
  p_price_bdt integer,
  p_badge text,
  p_image_url text,
  p_seo_title text,
  p_seo_description text,
  p_is_featured boolean,
  p_is_new_arrival boolean
)
returns public.products
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_created public.products;
begin
  insert into public.products (
    name,
    slug,
    club,
    country,
    season,
    category,
    description,
    price_bdt,
    badge,
    image_url,
    seo_title,
    seo_description,
    is_featured,
    is_new_arrival,
    is_active,
    archived_at
  ) values (
    p_name,
    p_slug,
    p_club,
    p_country,
    p_season,
    p_category,
    p_description,
    p_price_bdt,
    p_badge,
    p_image_url,
    p_seo_title,
    p_seo_description,
    coalesce(p_is_featured, false),
    coalesce(p_is_new_arrival, false),
    false,
    null
  )
  returning * into v_created;

  if p_image_url is not null and char_length(btrim(p_image_url)) > 0 then
    insert into public.product_images (
      product_id,
      image_url,
      alt_text,
      sort_order,
      is_primary,
      variant_id,
      storage_bucket,
      storage_path
    ) values (
      v_created.id,
      p_image_url,
      left(btrim(p_name || ' — ' || p_club || ' ' || p_season || ' football jersey'), 200),
      0,
      true,
      null,
      null,
      null
    );
  end if;

  return v_created;
end;
$$;

revoke all on function public.admin_create_product_with_image(
  text, text, text, text, text, text, text, integer, text, text, text, text, boolean, boolean
) from public, anon, authenticated;
grant execute on function public.admin_create_product_with_image(
  text, text, text, text, text, text, text, integer, text, text, text, text, boolean, boolean
) to service_role;

-- HIGH-1: Atomic publish transaction.
-- Transitions all promoted product_images rows to the public bucket and sets
-- public.products.is_active = true + image_url inside ONE row-locked transaction.
-- If anything fails, zero DB rows change and caller deletes newly uploaded public objects.
create or replace function public.admin_publish_product_with_images(
  p_product_id uuid,
  p_image_transitions jsonb default '[]'::jsonb
)
returns public.products
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.products;
  v_item record;
  v_cleanup_job record;
  v_primary_url text;
  v_updated public.products;
begin
  select *
    into v_product
    from public.products
   where id = p_product_id
   for update;

  if not found then
    raise exception 'PRODUCT_NOT_FOUND';
  end if;

  if v_product.archived_at is not null then
    raise exception 'PRODUCT_ARCHIVED';
  end if;

  if char_length(btrim(coalesce(v_product.name, ''))) = 0
     or char_length(btrim(coalesce(v_product.slug, ''))) = 0
     or char_length(btrim(coalesce(v_product.club, ''))) = 0
     or char_length(btrim(coalesce(v_product.season, ''))) = 0
     or v_product.price_bdt is null
     or v_product.price_bdt < 0 then
    raise exception 'PRODUCT_INCOMPLETE_FOR_PUBLISH';
  end if;

  if p_image_transitions is not null
     and jsonb_typeof(p_image_transitions) = 'array' then
    for v_item in
      select *
        from jsonb_to_recordset(p_image_transitions) as x(
          id uuid,
          new_image_url text,
          new_storage_bucket text,
          new_storage_path text
        )
    loop
      -- HIGH-1 (TOCTOU-free): Lock all matching pending/processing/failed public-revocation
      -- cleanup jobs in deterministic `id asc` order before checking status or superseding.
      -- Deadlock-free: `admin_claim_storage_cleanup_jobs` locks only cleanup jobs via SKIP LOCKED.
      for v_cleanup_job in
        select j.id, j.status
          from public.product_storage_cleanup_jobs j
         where j.product_id = p_product_id
           and j.storage_bucket = 'product-images'
           and j.storage_path = v_item.new_storage_path
           and j.status in ('pending', 'processing', 'failed')
           and j.operation_type in ('unpublish_revoke_public', 'archive_revoke_public')
         order by j.id asc
         for update
      loop
        if v_cleanup_job.status = 'processing' then
          raise exception 'CLEANUP_IN_PROGRESS_RETRY_PUBLISH';
        end if;

        update public.product_storage_cleanup_jobs
           set status = 'completed',
               completed_at = now(),
               last_error = 'SUPERSEDED_BY_OPPOSITE_TRANSITION',
               updated_at = now()
         where id = v_cleanup_job.id;
      end loop;

      -- Enqueue durable cleanup of the old private copy in the same transaction.
      insert into public.product_storage_cleanup_jobs (
        product_id,
        product_image_id,
        storage_bucket,
        storage_path,
        operation_type,
        status,
        next_retry_at
      )
      select
        p_product_id,
        pi.id,
        pi.storage_bucket,
        pi.storage_path,
        'publish_remove_private',
        'pending',
        now()
      from public.product_images pi
      where pi.id = v_item.id
        and pi.product_id = p_product_id
        and pi.storage_bucket = 'product-images-private'
        and pi.storage_path is not null
        and v_item.new_storage_bucket = 'product-images'
      on conflict (storage_bucket, storage_path, operation_type)
        where status in ('pending', 'processing')
      do nothing;

      update public.product_images
         set image_url = v_item.new_image_url,
             storage_bucket = v_item.new_storage_bucket,
             storage_path = v_item.new_storage_path
       where id = v_item.id
         and product_id = p_product_id;

      if not found then
        raise exception 'PRODUCT_IMAGE_NOT_FOUND';
      end if;
    end loop;
  end if;

  -- Ensure no gallery row remains in private storage after publish.
  if exists (
    select 1
      from public.product_images
     where product_id = p_product_id
       and storage_bucket = 'product-images-private'
  ) then
    raise exception 'PUBLISH_PRIVATE_IMAGE_REMAINING';
  end if;

  select image_url
    into v_primary_url
    from public.product_images
   where product_id = p_product_id
     and is_primary = true
   limit 1;

  v_primary_url := coalesce(v_primary_url, v_product.image_url);

  if v_primary_url is null
     or char_length(btrim(v_primary_url)) = 0
     or v_primary_url like 'private://%' then
    raise exception 'PUBLISH_REQUIRES_PRIMARY_IMAGE';
  end if;

  update public.products
     set is_active = true,
         image_url = v_primary_url,
         updated_at = now()
   where id = p_product_id
     and archived_at is null
  returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.admin_publish_product_with_images(
  uuid, jsonb
) from public, anon, authenticated;
grant execute on function public.admin_publish_product_with_images(
  uuid, jsonb
) to service_role;

-- HIGH-1: Atomic unpublish / archive transaction.
-- Transitions all demoted product_images rows to product-images-private and
-- sets is_active = false (plus archived_at = now() when p_archive = true)
-- in ONE row-locked transaction before caller deletes public Storage objects.
create or replace function public.admin_deactivate_product_with_images(
  p_product_id uuid,
  p_archive boolean default false,
  p_image_transitions jsonb default '[]'::jsonb
)
returns public.products
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.products;
  v_item record;
  v_cleanup_job record;
  v_primary_url text;
  v_updated public.products;
begin
  select *
    into v_product
    from public.products
   where id = p_product_id
   for update;

  if not found then
    raise exception 'PRODUCT_NOT_FOUND';
  end if;

  if p_image_transitions is not null
     and jsonb_typeof(p_image_transitions) = 'array' then
    for v_item in
      select *
        from jsonb_to_recordset(p_image_transitions) as x(
          id uuid,
          new_image_url text,
          new_storage_bucket text,
          new_storage_path text
        )
    loop
      -- HIGH-1 (TOCTOU-free): Lock all matching pending/processing/failed private-removal
      -- cleanup jobs in deterministic `id asc` order before checking status or superseding.
      -- Deadlock-free: `admin_claim_storage_cleanup_jobs` locks only cleanup jobs via SKIP LOCKED.
      for v_cleanup_job in
        select j.id, j.status
          from public.product_storage_cleanup_jobs j
         where j.product_id = p_product_id
           and j.storage_bucket = 'product-images-private'
           and j.storage_path = v_item.new_storage_path
           and j.status in ('pending', 'processing', 'failed')
           and j.operation_type = 'publish_remove_private'
         order by j.id asc
         for update
      loop
        if v_cleanup_job.status = 'processing' then
          raise exception 'CLEANUP_IN_PROGRESS_RETRY_DEACTIVATE';
        end if;

        update public.product_storage_cleanup_jobs
           set status = 'completed',
               completed_at = now(),
               last_error = 'SUPERSEDED_BY_OPPOSITE_TRANSITION',
               updated_at = now()
         where id = v_cleanup_job.id;
      end loop;

      -- Enqueue durable public-object revocation in the same transaction as unpublish/archive.
      insert into public.product_storage_cleanup_jobs (
        product_id,
        product_image_id,
        storage_bucket,
        storage_path,
        operation_type,
        status,
        next_retry_at
      )
      select
        p_product_id,
        pi.id,
        pi.storage_bucket,
        pi.storage_path,
        case
          when coalesce(p_archive, false) then 'archive_revoke_public'
          else 'unpublish_revoke_public'
        end,
        'pending',
        now()
      from public.product_images pi
      where pi.id = v_item.id
        and pi.product_id = p_product_id
        and pi.storage_bucket = 'product-images'
        and pi.storage_path is not null
        and v_item.new_storage_bucket = 'product-images-private'
      on conflict (storage_bucket, storage_path, operation_type)
        where status in ('pending', 'processing')
      do nothing;

      update public.product_images
         set image_url = v_item.new_image_url,
             storage_bucket = v_item.new_storage_bucket,
             storage_path = v_item.new_storage_path
       where id = v_item.id
         and product_id = p_product_id;

      if not found then
        raise exception 'PRODUCT_IMAGE_NOT_FOUND';
      end if;
    end loop;
  end if;

  select image_url
    into v_primary_url
    from public.product_images
   where product_id = p_product_id
     and is_primary = true
   limit 1;

  update public.products
     set is_active = false,
         archived_at = case
                         when coalesce(p_archive, false) then coalesce(archived_at, now())
                         else archived_at
                       end,
         image_url = coalesce(v_primary_url, image_url),
         updated_at = now()
   where id = p_product_id
  returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.admin_deactivate_product_with_images(
  uuid, boolean, jsonb
) from public, anon, authenticated;
grant execute on function public.admin_deactivate_product_with_images(
  uuid, boolean, jsonb
) to service_role;

-- -----------------------------------------------------------------------------
-- 5.1 CONCURRENCY-SAFE CLEANUP WORKER RPCs (FOR UPDATE SKIP LOCKED)
-- -----------------------------------------------------------------------------
create or replace function public.admin_claim_storage_cleanup_jobs(
  p_product_id uuid default null,
  p_limit integer default 10,
  p_include_failed boolean default false
)
returns setof public.product_storage_cleanup_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 50));
begin
  return query
  with due as (
    select j.id
      from public.product_storage_cleanup_jobs j
     where (p_product_id is null or j.product_id = p_product_id)
       -- MEDIUM-1: Never claim jobs that have already hit the hard attempt_count cap (20).
       and j.attempt_count < 20
       -- HIGH-1 (defense-in-depth): Never claim a job whose bucket+path is currently
       -- referenced by an active public.product_images row.
       and not exists (
         select 1
           from public.product_images pi
          where pi.product_id = j.product_id
            and pi.storage_bucket = j.storage_bucket
            and pi.storage_path = j.storage_path
       )
       and (
         (j.status = 'pending' and j.next_retry_at <= now())
         or (j.status = 'processing' and j.updated_at < now() - interval '5 minutes')
         or (coalesce(p_include_failed, false) and j.status = 'failed')
       )
     order by j.created_at asc
     limit v_limit
     for update skip locked
  )
  update public.product_storage_cleanup_jobs target
     set status = 'processing',
         attempt_count = least(target.attempt_count + 1, 20),
         updated_at = now()
    from due
   where target.id = due.id
  returning target.*;
end;
$$;

revoke all on function public.admin_claim_storage_cleanup_jobs(
  uuid, integer, boolean
) from public, anon, authenticated;
grant execute on function public.admin_claim_storage_cleanup_jobs(
  uuid, integer, boolean
) to service_role;

create or replace function public.admin_complete_storage_cleanup_job(
  p_job_id uuid
)
returns public.product_storage_cleanup_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated public.product_storage_cleanup_jobs;
begin
  update public.product_storage_cleanup_jobs
     set status = 'completed',
         last_error = null,
         completed_at = now(),
         updated_at = now()
   where id = p_job_id
     and status = 'processing'
  returning * into v_updated;

  if not found then
    raise exception 'CLEANUP_JOB_NOT_PROCESSING';
  end if;

  return v_updated;
end;
$$;

revoke all on function public.admin_complete_storage_cleanup_job(
  uuid
) from public, anon, authenticated;
grant execute on function public.admin_complete_storage_cleanup_job(
  uuid
) to service_role;

create or replace function public.admin_fail_storage_cleanup_job(
  p_job_id uuid,
  p_error text,
  p_next_retry_at timestamptz default null,
  p_mark_failed boolean default false
)
returns public.product_storage_cleanup_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated public.product_storage_cleanup_jobs;
begin
  update public.product_storage_cleanup_jobs
     set status = case when coalesce(p_mark_failed, false) then 'failed' else 'pending' end,
         last_error = left(btrim(coalesce(p_error, 'STORAGE_DELETE_FAILED')), 300),
         next_retry_at = coalesce(p_next_retry_at, now() + interval '1 minute'),
         updated_at = now()
   where id = p_job_id
     and status = 'processing'
  returning * into v_updated;

  if not found then
    raise exception 'CLEANUP_JOB_NOT_PROCESSING';
  end if;

  return v_updated;
end;
$$;

revoke all on function public.admin_fail_storage_cleanup_job(
  uuid, text, timestamptz, boolean
) from public, anon, authenticated;
grant execute on function public.admin_fail_storage_cleanup_job(
  uuid, text, timestamptz, boolean
) to service_role;

-- -----------------------------------------------------------------------------
-- 6. SUPABASE STORAGE BUCKETS (HIGH-1: PRIVATE DRAFTS + NON-ENUMERABLE PUBLIC)
-- -----------------------------------------------------------------------------
-- 6a. Private bucket for unpublished draft & archived product images.
--     Zero public access; Admin previews use short-lived server-generated signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images-private',
  'product-images-private',
  false,
  5242880, -- 5 MB hard cap
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 6b. Public bucket for PUBLISHED product images ONLY.
--     Direct public GET URLs (`/storage/v1/object/public/product-images/...`)
--     work via `public = true` with stable storefront caching.
--     CRITICAL: We intentionally drop and DO NOT create any `storage.objects`
--     SELECT/INSERT/UPDATE/DELETE policy for `anon` or `authenticated`.
--     This prevents anonymous bucket listing/enumeration (`storage.list()`)
--     and ensures only authenticated Next.js Admin APIs (`service_role`) can
--     upload, move, or delete objects.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880, -- 5 MB hard cap
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view product-images" on storage.objects;
drop policy if exists "Public can view product-images-private" on storage.objects;

-- LOW-2: READ-ONLY PRE-FLIGHT STORAGE POLICY AUDIT
-- Before enabling ADMIN_WRITES_ENABLED=true, run this read-only inspection query
-- in the Supabase SQL Editor to verify that NO pre-existing permissive policies
-- on storage.objects allow anon/authenticated listing, uploads, overwrites, or
-- deletes on `product-images` or `product-images-private`. Do NOT auto-drop
-- unknown policies without reviewing their purpose first:
--
--   select policyname, cmd, roles, qual, with_check
--     from pg_policies
--    where schemaname = 'storage'
--      and tablename = 'objects'
--    order by policyname;

-- =============================================================================
-- MANUAL ROLLBACK PROCEDURE (RUN ONLY IF EXPLICITLY REVERTING PHASE A)
-- =============================================================================
-- WARNING — DESTRUCTIVE METADATA OPERATION:
--   1. Dropping `public.product_images` PERMANENTLY deletes all gallery rows,
--      alt texts, sort orders, and variant-image links.
--   2. BEFORE running rollback, export/backup `public.product_images`,
--      `public.product_storage_cleanup_jobs`, and archived product metadata,
--      and resolve all pending/processing/failed cleanup jobs:
--        -- Example backup in SQL Editor / psql:
--        -- select * from public.product_images order by product_id, sort_order;
--        -- select * from public.product_storage_cleanup_jobs
--        --  where status in ('pending', 'processing', 'failed')
--        --  order by created_at asc;
--        -- select id, slug, is_active, archived_at, seo_title, seo_description
--        --   from public.products
--        --  where archived_at is not null or seo_title is not null or seo_description is not null;
--   3. This rollback intentionally DOES NOT delete Storage buckets or objects
--      (`product-images`, `product-images-private`). After rollback, manually
--      inspect and clean up orphaned Storage objects in Supabase Storage UI.
--   4. Ensure no archived product has `is_active = true` before dropping
--      `archived_at`, otherwise archived products would become publicly visible.
--
-- -- STEP R1: Precondition checks (fails closed if inconsistent archived rows OR
-- --          unresolved Storage cleanup jobs exist).
-- do $$
-- declare
--   v_bad integer;
--   v_unresolved_cleanup integer;
-- begin
--   select count(*) into v_bad
--     from public.products
--    where archived_at is not null and is_active = true;
--   if v_bad > 0 then
--     raise exception 'ROLLBACK_ABORTED: % archived product(s) have is_active = true. Fix manually first.', v_bad;
--   end if;
--
--   select count(*) into v_unresolved_cleanup
--     from public.product_storage_cleanup_jobs
--    where status in ('pending', 'processing', 'failed');
--   if v_unresolved_cleanup > 0 then
--     raise exception 'ROLLBACK_ABORTED: % unresolved Storage cleanup job(s) exist (pending/processing/failed). Export and resolve them before rollback.', v_unresolved_cleanup;
--   end if;
-- end
-- $$;
--
-- -- STEP R2: Drop Phase A SECURITY DEFINER RPCs.
-- drop function if exists public.admin_fail_storage_cleanup_job(uuid, text, timestamptz, boolean);
-- drop function if exists public.admin_complete_storage_cleanup_job(uuid);
-- drop function if exists public.admin_claim_storage_cleanup_jobs(uuid, integer, boolean);
-- drop function if exists public.admin_deactivate_product_with_images(uuid, boolean, jsonb);
-- drop function if exists public.admin_publish_product_with_images(uuid, jsonb);
-- drop function if exists public.admin_create_product_with_image(text, text, text, text, text, text, text, integer, text, text, text, text, boolean, boolean);
-- drop function if exists public.admin_transition_product_image_storage(uuid, uuid, text, text, text);
-- drop function if exists public.admin_delete_product_image(uuid, uuid);
-- drop function if exists public.admin_update_product_image(uuid, uuid, text, integer, boolean);
-- drop function if exists public.admin_add_product_image(uuid, text, text, boolean, uuid, text, text);
--
-- -- STEP R3: Drop Phase A cleanup outbox & gallery table (DESTRUCTIVE — backup first!).
-- drop table if exists public.product_storage_cleanup_jobs;
-- drop policy if exists "Public can read active product images" on public.product_images;
-- drop table if exists public.product_images;
--
-- -- STEP R4: Drop supporting variant constraint & product constraints/indexes.
-- alter table public.product_variants
--   drop constraint if exists uq_product_variants_product_id_id;
-- drop index if exists idx_products_active_not_archived;
-- alter table public.products
--   drop constraint if exists chk_products_archived_inactive,
--   drop constraint if exists chk_products_seo_title_len,
--   drop constraint if exists chk_products_seo_description_len;
-- alter table public.products
--   drop column if exists archived_at,
--   drop column if exists seo_description,
--   drop column if exists seo_title;
--
-- -- STEP R5: Revoke elevated Phase A service_role write grants on public.products
-- --          (restores Phase 4 SELECT-only baseline from supabase/schema.sql).
-- revoke insert, update, delete on table public.products from service_role;
--
-- -- STEP R6: Restore original public RLS policies from supabase/schema.sql.
-- drop policy if exists "Public can read active products" on public.products;
-- create policy "Public can read active products"
--   on public.products for select
--   using (is_active = true);
--
-- drop policy if exists "Public can read product variants" on public.product_variants;
-- create policy "Public can read product variants"
--   on public.product_variants for select
--   using (
--     exists (
--       select 1
--         from public.products p
--        where p.id = product_variants.product_id
--          and p.is_active = true
--     )
--   );
