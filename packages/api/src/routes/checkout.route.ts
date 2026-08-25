import { Router, type Request, type Response } from 'express';
import Stripe from 'stripe';
import { env } from '../config/env';

const stripe = new Stripe(env.STRIPE_SECRET_KEY, { apiVersion: '2024-04-10' });

export const checkoutRouter = Router();

/**
 * POST /api/stripe/checkout
 * Body: { plan: 'team' | 'enterprise', email?: string }
 * Returns: { url: string } — Stripe hosted checkout URL
 */
checkoutRouter.post('/', async (req: Request, res: Response) => {
  const { plan, email } = req.body as { plan?: string; email?: string };

  const priceId =
    plan === 'enterprise' ? env.STRIPE_ENTERPRISE_PRICE_ID : env.STRIPE_TEAM_PRICE_ID;

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      customer_email: email ?? undefined,
      allow_promotion_codes: true,
      success_url: `${env.FRONTEND_URL}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.FRONTEND_URL}/checkout/cancelled`,
      metadata: { plan: plan ?? 'team' },
    });

    res.status(200).json({ url: session.url });
  } catch (err) {
    console.error('[checkout] stripe error:', (err as Error).message);
    res.status(500).json({ error: 'Failed to create checkout session.' });
  }
});
