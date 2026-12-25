# OrbitFlow Backend API

Multi-tenant B2B Agency Project Management & Client Portal API built with Node.js, Express, TypeScript, Prisma, PostgreSQL, Redis, Socket.IO, and Stripe.

## API Documentation

Interactive Swagger UI is available at:
- `http://localhost:5000/api-docs`

## Stripe Billing & Webhooks

### Required Environment Variables
Add these keys to `.env` (see `.env.example`):

```env
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRO_PRICE_ID=price_...
FRONTEND_URL=http://localhost:3000
```

### Local Webhook Testing (Stripe CLI)
The raw-body webhook route is mounted **before** `express.json()` at `/api/v1/payments/webhook`.

Forward Stripe events locally with:
```bash
stripe listen --forward-to http://localhost:5000/api/v1/payments/webhook
```

### Handled Webhook Events (Idempotent via `stripe_events.stripe_event_id`)
- `checkout.session.completed` — Upgrades the organization to `PRO`, stores `stripeCustomerId` and `stripeSubscriptionId`, and sets subscription period dates.
- `customer.subscription.updated` — Syncs subscription status (`ACTIVE`, `TRIALING`, `PAST_DUE`, `CANCELED`, `INCOMPLETE`), period dates, and `cancelAtPeriodEnd`.
- `customer.subscription.deleted` — Downgrades the organization back to `FREE` limits (`5` seats, `500 MB` storage, `100,000` AI tokens).
- `invoice.payment_failed` — Marks the organization subscription as `PAST_DUE`.

### Billing Endpoints & RBAC
- `GET /api/v1/payments/subscription` — Authenticated org members (`authGuard` + `tenantGuard`).
- `GET /api/v1/payments/verify/:sessionId` — Authenticated org members (`authGuard` + `tenantGuard`, enforces org ownership).
- `GET /api/v1/payments/history` — `ORG_ADMIN` / `SUPER_ADMIN` only.
- `POST /api/v1/payments/checkout` — `ORG_ADMIN` / `SUPER_ADMIN` only.
- `POST /api/v1/payments/portal` — `ORG_ADMIN` / `SUPER_ADMIN` only.
- `POST /api/v1/payments/webhook` — Public Stripe webhook verified with `stripe.webhooks.constructEvent`.
