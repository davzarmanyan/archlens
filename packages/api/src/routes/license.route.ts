import { Router, type Request, type Response } from 'express';
import { db } from '../db/client';
import { isValidKeyFormat, hashKey } from '../lib/keys';

export const licenseRouter = Router();

/**
 * POST /api/verify-license
 * Body: { apiKey: string }
 * Returns: { valid: boolean, plan: string, message: string }
 */
licenseRouter.post('/', async (req: Request, res: Response) => {
  const apiKey: unknown = req.body?.apiKey;

  if (typeof apiKey !== 'string' || !apiKey) {
    res.status(400).json({ valid: false, plan: 'free', message: 'apiKey is required.' });
    return;
  }

  if (!isValidKeyFormat(apiKey)) {
    res.status(200).json({ valid: false, plan: 'free', message: 'Invalid API key format.' });
    return;
  }

  const hashed = hashKey(apiKey);

  const { data, error } = await db
    .from('licenses')
    .select('plan, active, expires_at')
    .eq('api_key', hashed)
    .maybeSingle();

  if (error) {
    console.error('[verify-license] db error:', error.message);
    res.status(500).json({ valid: false, plan: 'free', message: 'License check failed.' });
    return;
  }

  if (!data || !data.active) {
    res.status(200).json({ valid: false, plan: 'free', message: 'License key is not active.' });
    return;
  }

  if (data.expires_at && new Date(data.expires_at) < new Date()) {
    res.status(200).json({ valid: false, plan: data.plan, message: 'License key has expired.' });
    return;
  }

  res.status(200).json({ valid: true, plan: data.plan, message: `License valid (${data.plan}).` });
});
