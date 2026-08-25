/** Typed, validated environment — throws at startup if a required var is missing. */

function require(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env variable: ${name}`);
  return v;
}

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const env = {
  PORT: Number(optional('PORT', '3001')),
  NODE_ENV: optional('NODE_ENV', 'development'),

  // Supabase
  SUPABASE_URL: require('SUPABASE_URL'),
  SUPABASE_SERVICE_KEY: require('SUPABASE_SERVICE_KEY'),

  // Stripe
  STRIPE_SECRET_KEY: require('STRIPE_SECRET_KEY'),
  STRIPE_WEBHOOK_SECRET: require('STRIPE_WEBHOOK_SECRET'),
  STRIPE_TEAM_PRICE_ID: require('STRIPE_TEAM_PRICE_ID'),
  STRIPE_ENTERPRISE_PRICE_ID: require('STRIPE_ENTERPRISE_PRICE_ID'),

  // App
  FRONTEND_URL: optional('FRONTEND_URL', 'https://getarchlens.vercel.app'),
} as const;
