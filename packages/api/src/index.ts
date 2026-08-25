import express from 'express';
import cors from 'cors';
import { env } from './config/env';
import { licenseRouter } from './routes/license.route';
import { checkoutRouter } from './routes/checkout.route';
import { webhookRouter } from './routes/webhook.route';
import { waitlistRouter } from './routes/waitlist.route';

const app = express();

// Stripe webhook needs the raw body BEFORE json parsing.
app.use('/api/stripe/webhook', express.raw({ type: 'application/json' }));

app.use(express.json({ limit: '64kb' }));
app.use(cors({
  origin: [env.FRONTEND_URL, 'http://localhost:3000', 'http://127.0.0.1:3000'],
  methods: ['GET', 'POST'],
}));

// ─── Routes ─────────────────────────────────────────────────────────────────
app.use('/api/verify-license', licenseRouter);
app.use('/api/stripe/checkout', checkoutRouter);
app.use('/api/stripe/webhook', webhookRouter);
app.use('/api/waitlist', waitlistRouter);

app.get('/healthz', (_req, res) => res.json({ status: 'ok', version: '0.1.0' }));

// 404 catch-all
app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));

app.listen(env.PORT, () => {
  console.info(`[api] listening on http://0.0.0.0:${env.PORT} (${env.NODE_ENV})`);
});

export default app;
