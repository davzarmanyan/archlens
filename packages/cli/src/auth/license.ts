import * as https from 'node:https';

export const CHECKOUT_URL = 'https://getarchlens.vercel.app/checkout';
const VERIFY_ENDPOINT = 'https://getarchlens-api.up.railway.app/api/verify-license';
const REQUEST_TIMEOUT_MS = 5_000;

// al_live_<32 lowercase hex> or al_test_<32 lowercase hex>
const KEY_RE = /^al_(live|test)_[0-9a-f]{32}$/;

export type LicensePlan = 'free' | 'team' | 'enterprise';

export interface LicenseStatus {
  readonly valid: boolean;
  readonly plan: LicensePlan;
  readonly message: string;
}

/** Check key format without making a network call. */
export function isValidKeyFormat(apiKey: string): boolean {
  return KEY_RE.test(apiKey);
}

/**
 * Verify an API key against the ArchLens license server.
 * - Returns immediately with `valid: false` when the format is wrong (no network).
 * - On network failure the key is treated as unverifiable and `valid: false` is
 *   returned so CI gates are never silently bypassed.
 */
export async function verifyLicense(apiKey: string): Promise<LicenseStatus> {
  if (!isValidKeyFormat(apiKey)) {
    return { valid: false, plan: 'free', message: 'Invalid API key format.' };
  }

  try {
    const body = await postJson(VERIFY_ENDPOINT, { apiKey });
    const plan = isValidPlan(body.plan) ? body.plan : 'free';
    if (body.valid === true) {
      return { valid: true, plan, message: `License valid (${plan}).` };
    }
    return { valid: false, plan: 'free', message: body.message ?? 'License key is not active.' };
  } catch (err) {
    return { valid: false, plan: 'free', message: `License check failed: ${(err as Error).message}` };
  }
}

/**
 * Convenience wrapper for CI mode.
 * Reads `ARCHLENS_API_KEY` from env, verifies it, and returns the status.
 * When no key is set, returns a synthetic status with a checkout nudge.
 */
export async function checkCiLicense(): Promise<LicenseStatus & { readonly hasKey: boolean }> {
  const apiKey = process.env['ARCHLENS_API_KEY'] ?? '';
  if (!apiKey) {
    return {
      hasKey: false,
      valid: false,
      plan: 'free',
      message:
        `No ARCHLENS_API_KEY found. To unlock CI/CD automation, get your Team API Key at ${CHECKOUT_URL}`,
    };
  }
  const status = await verifyLicense(apiKey);
  return { ...status, hasKey: true };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function isValidPlan(value: unknown): value is LicensePlan {
  return value === 'free' || value === 'team' || value === 'enterprise';
}

function postJson(url: string, payload: Record<string, string>): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = https.request(
      url,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          'user-agent': 'archlens-cli/0.1.0',
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
          } catch {
            reject(new Error(`Non-JSON response from license server (${res.statusCode})`));
          }
        });
      },
    );
    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      req.destroy(new Error('License server request timed out'));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}
