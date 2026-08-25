import * as crypto from 'node:crypto';
import type { Plan } from '../db/schema';

const KEY_PREFIX_LIVE = 'al_live_';
const KEY_RE = /^al_(live|test)_[0-9a-f]{32}$/;

/** Generate a cryptographically random API key. */
export function generateApiKey(): string {
  return KEY_PREFIX_LIVE + crypto.randomBytes(16).toString('hex');
}

/** SHA-256 hex digest — stored in DB instead of the raw key. */
export function hashKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function isValidKeyFormat(key: string): boolean {
  return KEY_RE.test(key);
}

export function planFromPriceId(priceId: string, env: { STRIPE_TEAM_PRICE_ID: string; STRIPE_ENTERPRISE_PRICE_ID: string }): Plan {
  if (priceId === env.STRIPE_TEAM_PRICE_ID) return 'team';
  if (priceId === env.STRIPE_ENTERPRISE_PRICE_ID) return 'enterprise';
  return 'free';
}
