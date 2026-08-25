import { Router, type Request, type Response } from 'express';
import Stripe from 'stripe';
import { env } from '../config/env';
import { db } from '../db/client';
import { generateApiKey, hashKey, planFromPriceId } from '../lib/keys';

const stripe = new Stripe(env.STRIPE_SECRET_KEY, { apiVersion: '2024-04-10' });

export const webhookRouter = Router();

/**
 * POST /api/stripe/webhook
 * Verifies Stripe signature, then activates or deactivates licenses based on
 * subscription lifecycle events.
 *
 * Raw body required — must be mounted BEFORE express.json() middleware.
 */
webhookRouter.post('/', async (req: Request, res: Response) => {
  const sig = req.headers['stripe-signature'];
  if (!sig) {
    res.status(400).send('Missing stripe-signature header.');
    return;
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body as Buffer, sig, env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('[webhook] signature verification failed:', (err as Error).message);
    res.status(400).send('Webhook signature invalid.');
    return;
  }

  try {
    await handleEvent(event);
    res.status(200).json({ received: true });
  } catch (err) {
    console.error('[webhook] handler error:', (err as Error).message);
    res.status(500).json({ error: 'Webhook handler failed.' });
  }
});

async function handleEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed':
      await onCheckoutCompleted(event.data.object as Stripe.Checkout.Session);
      break;
    case 'customer.subscription.deleted':
      await onSubscriptionDeleted(event.data.object as Stripe.Subscription);
      break;
    case 'customer.subscription.updated':
      await onSubscriptionUpdated(event.data.object as Stripe.Subscription);
      break;
    default:
      // Unhandled events are silently ignored — not an error.
      break;
  }
}

async function onCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
  if (session.mode !== 'subscription' || !session.subscription || !session.customer_email) return;

  const subscription = await stripe.subscriptions.retrieve(session.subscription as string);
  const priceId = subscription.items.data[0]?.price.id ?? '';
  const plan = planFromPriceId(priceId, env);

  const rawKey = generateApiKey();
  const hashed = hashKey(rawKey);

  const { error } = await db.from('licenses').insert({
    api_key: hashed,
    plan,
    email: session.customer_email,
    stripe_customer_id: session.customer as string,
    stripe_subscription_id: session.subscription as string,
    active: true,
    expires_at: null,
  });

  if (error) throw new Error(`DB insert failed: ${error.message}`);

  // TODO: email rawKey to session.customer_email via your email provider (Resend, SendGrid, etc.)
  console.info(`[webhook] license created for ${session.customer_email} plan=${plan} key=al_live_***`);
}

async function onSubscriptionDeleted(subscription: Stripe.Subscription): Promise<void> {
  const { error } = await db
    .from('licenses')
    .update({ active: false })
    .eq('stripe_subscription_id', subscription.id);

  if (error) throw new Error(`DB deactivate failed: ${error.message}`);
  console.info(`[webhook] license deactivated for subscription ${subscription.id}`);
}

async function onSubscriptionUpdated(subscription: Stripe.Subscription): Promise<void> {
  const priceId = subscription.items.data[0]?.price.id ?? '';
  const plan = planFromPriceId(priceId, env);
  const active = subscription.status === 'active';

  const { error } = await db
    .from('licenses')
    .update({ plan, active })
    .eq('stripe_subscription_id', subscription.id);

  if (error) throw new Error(`DB update failed: ${error.message}`);
  console.info(`[webhook] license updated subscription=${subscription.id} plan=${plan} active=${active}`);
}
