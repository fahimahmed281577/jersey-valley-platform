-- =============================================================================
-- JERSEY VALLEY — PHASE 5 MIGRATION: STOREFRONT CMS & MULTI-MODERATOR RBAC
-- =============================================================================
-- IMPORTANT:
--   • Review and apply this SQL manually in your Supabase SQL Editor.
--   • Fully idempotent and backwards-compatible:
--       - Existing env-configured Owner login remains unbreakable.
--       - Storefront falls back gracefully to built-in defaults if `site_settings`
--         is empty or not yet seeded.
--       - `site-assets` bucket strictly permits `image/jpeg`, `image/png`, and
--         `image/webp` ONLY (SVG intentionally excluded to prevent stored XSS).
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. `public.site_settings` (SINGLETON STOREFRONT CMS CONFIGURATION)
-- -----------------------------------------------------------------------------
create table if not exists public.site_settings (
  id text primary key default 'default' check (id = 'default'),
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.site_settings enable row level security;

drop policy if exists "Public can read site settings" on public.site_settings;
create policy "Public can read site settings"
  on public.site_settings for select
  using (true);

revoke all on table public.site_settings from anon, authenticated;
grant select on table public.site_settings to anon, authenticated;
grant all on table public.site_settings to service_role;

insert into public.site_settings (id, config)
values ('default', '{}'::jsonb)
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- 2. `public.admin_moderators` (MULTI-MODERATOR RBAC ACCOUNTS)
-- -----------------------------------------------------------------------------
create table if not exists public.admin_moderators (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  email text not null unique check (email = lower(btrim(email)) and char_length(email) between 5 and 120),
  password_hash text not null,
  permissions text[] not null default '{}',
  is_active boolean not null default true,
  token_version integer not null default 1 check (token_version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login_at timestamptz
);

create index if not exists idx_admin_moderators_email_active
  on public.admin_moderators (email, is_active);

alter table public.admin_moderators enable row level security;

-- Deny-all for public roles: moderators are managed and verified exclusively
-- server-side via Next.js Route Handlers using SUPABASE_SERVICE_ROLE_KEY.
revoke all on table public.admin_moderators from anon, authenticated;
grant select, insert, update, delete on table public.admin_moderators to service_role;

-- -----------------------------------------------------------------------------
-- 3. PUBLIC STORAGE BUCKET FOR STOREFRONT CMS ASSETS (`site-assets`)
-- -----------------------------------------------------------------------------
-- Public read for Store Logo, Hero Banner, and Retro Showcase images.
-- Uploads are executed strictly server-side via SUPABASE_SERVICE_ROLE_KEY after
-- MIME + magic-byte validation. SVG is intentionally disallowed to prevent XSS.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'site-assets',
  'site-assets',
  true,
  3145728,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set public = true,
    file_size_limit = 3145728,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']::text[];

-- Reload PostgREST schema cache so new tables are immediately queryable
notify pgrst, 'reload schema';
