-- Run this in Supabase → SQL Editor

create extension if not exists "pgcrypto";

-- ─── licenses ────────────────────────────────────────────────────────────────
create table if not exists public.licenses (
  id                    uuid primary key default gen_random_uuid(),
  created_at            timestamptz not null default now(),
  api_key               text not null unique,       -- SHA-256 hex of the raw key
  plan                  text not null check (plan in ('free','team','enterprise')),
  email                 text not null,
  stripe_customer_id    text,
  stripe_subscription_id text,
  active                boolean not null default true,
  expires_at            timestamptz
);

create index if not exists licenses_api_key_idx on public.licenses (api_key);
create index if not exists licenses_stripe_sub_idx on public.licenses (stripe_subscription_id);

-- Service role only — no public access
alter table public.licenses enable row level security;
create policy "service role only" on public.licenses
  using (auth.role() = 'service_role');

-- ─── waitlist ────────────────────────────────────────────────────────────────
create table if not exists public.waitlist (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  email      text not null unique,
  name       text,
  company    text,
  plan       text not null default 'team' check (plan in ('free','team','enterprise'))
);

alter table public.waitlist enable row level security;
create policy "service role only" on public.waitlist
  using (auth.role() = 'service_role');
