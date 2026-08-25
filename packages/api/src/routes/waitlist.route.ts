import { Router, type Request, type Response } from 'express';
import { db } from '../db/client';
import type { Plan } from '../db/schema';

export const waitlistRouter = Router();

const VALID_PLANS: ReadonlySet<string> = new Set(['free', 'team', 'enterprise']);

/**
 * POST /api/waitlist
 * Body: { email, name?, company?, plan? }
 * Upserts a waitlist entry — duplicate emails are silently updated.
 */
waitlistRouter.post('/', async (req: Request, res: Response) => {
  const { email, name, company, plan } = req.body as {
    email?: unknown;
    name?: unknown;
    company?: unknown;
    plan?: unknown;
  };

  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Valid email is required.' });
    return;
  }

  const safePlan: Plan = typeof plan === 'string' && VALID_PLANS.has(plan) ? (plan as Plan) : 'team';

  const { error } = await db.from('waitlist').upsert(
    {
      email: email.toLowerCase(),
      name: typeof name === 'string' ? name.slice(0, 120) : null,
      company: typeof company === 'string' ? company.slice(0, 120) : null,
      plan: safePlan,
    },
    { onConflict: 'email' },
  );

  if (error) {
    console.error('[waitlist] db error:', error.message);
    res.status(500).json({ error: 'Could not save your email. Please try again.' });
    return;
  }

  res.status(200).json({ ok: true });
});
