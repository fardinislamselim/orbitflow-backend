import httpStatus from "http-status";
import Stripe from "stripe";
import config from "@/app/config";
import { ERROR_CODES } from "@/app/constants";
import logger from "@/app/lib/logger";
import prisma from "@/app/lib/prisma";
import { NotificationServices } from "@/app/modules/notifications/notifications.service";
import AppError from "@/app/utils/AppError";
import type { Prisma } from "@/generated/prisma/client";
import {
  MemberStatus,
  OrganizationRole,
  PlanTier,
  SubscriptionStatus,
} from "@/generated/prisma/enums";

const PLAN_LIMITS: Record<
  PlanTier,
  { memberLimit: number; storageLimitMb: number; aiTokenLimit: number }
> = {
  FREE: {
    memberLimit: 5,
    storageLimitMb: 500,
    aiTokenLimit: 100000,
  },
  PRO: {
    memberLimit: 50,
    storageLimitMb: 10240,
    aiTokenLimit: 2000000,
  },
};

let stripeInstance: Stripe | null = null;

function getStripeClient(): Stripe {
  if (!config.stripe.secretKey) {
    throw new AppError(
      httpStatus.SERVICE_UNAVAILABLE,
      "Stripe billing is not configured on this server.",
      ERROR_CODES.BAD_REQUEST,
    );
  }
  if (!stripeInstance) {
    stripeInstance = new Stripe(config.stripe.secretKey);
  }
  return stripeInstance;
}

function mapStripeSubscriptionStatus(
  status?: string | null,
): SubscriptionStatus {
  switch (status) {
    case "active":
      return SubscriptionStatus.ACTIVE;
    case "trialing":
      return SubscriptionStatus.TRIALING;
    case "past_due":
    case "unpaid":
      return SubscriptionStatus.PAST_DUE;
    case "canceled":
      return SubscriptionStatus.CANCELED;
    case "incomplete":
    case "incomplete_expired":
    default:
      return SubscriptionStatus.INCOMPLETE;
  }
}

const isActiveStripeSubscriptionStatus = (status?: string | null): boolean =>
  status === "active" || status === "trialing";

const isMissingStripeResource = (error: unknown): boolean => {
  const stripeError = error as { statusCode?: number; code?: string } | null;
  return (
    stripeError?.statusCode === 404 ||
    stripeError?.code === "resource_missing"
  );
};

function extractSubscriptionPeriod(sub: Stripe.Subscription): {
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
} {
  const firstItem = sub.items?.data?.[0];
  const startSec = firstItem?.current_period_start;
  const endSec = firstItem?.current_period_end;
  return {
    currentPeriodStart:
      typeof startSec === "number" ? new Date(startSec * 1000) : null,
    currentPeriodEnd:
      typeof endSec === "number" ? new Date(endSec * 1000) : null,
  };
}

async function notifyOrgAdminsBilling(params: {
  organizationId: string;
  type: string;
  title: string;
  message: string;
}) {
  const admins = await prisma.organizationMember.findMany({
    where: {
      organizationId: params.organizationId,
      role: OrganizationRole.ORG_ADMIN,
      status: MemberStatus.ACTIVE,
    },
    select: { userId: true },
  });

  await NotificationServices.createAndEmitNotifications({
    organizationId: params.organizationId,
    recipientIds: admins.map((a) => a.userId),
    type: params.type,
    title: params.title,
    message: params.message,
    entityType: "SUBSCRIPTION",
    entityId: params.organizationId,
  });
}

async function activateProSubscription(params: {
  organizationId: string;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  status?: SubscriptionStatus;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
}) {
  const limits = PLAN_LIMITS.PRO;
  return prisma.subscription.upsert({
    where: { organizationId: params.organizationId },
    create: {
      organizationId: params.organizationId,
      plan: PlanTier.PRO,
      status: params.status ?? SubscriptionStatus.ACTIVE,
      stripeCustomerId: params.stripeCustomerId ?? null,
      stripeSubscriptionId: params.stripeSubscriptionId ?? null,
      currentPeriodStart: params.currentPeriodStart ?? null,
      currentPeriodEnd: params.currentPeriodEnd ?? null,
      cancelAtPeriodEnd: params.cancelAtPeriodEnd ?? false,
      ...limits,
    },
    update: {
      plan: PlanTier.PRO,
      status: params.status ?? SubscriptionStatus.ACTIVE,
      ...(params.stripeCustomerId
        ? { stripeCustomerId: params.stripeCustomerId }
        : {}),
      ...(params.stripeSubscriptionId
        ? { stripeSubscriptionId: params.stripeSubscriptionId }
        : {}),
      ...(params.currentPeriodStart !== undefined
        ? { currentPeriodStart: params.currentPeriodStart }
        : {}),
      ...(params.currentPeriodEnd !== undefined
        ? { currentPeriodEnd: params.currentPeriodEnd }
        : {}),
      ...(params.cancelAtPeriodEnd !== undefined
        ? { cancelAtPeriodEnd: params.cancelAtPeriodEnd }
        : {}),
      ...limits,
    },
  });
}

const getBillingSummary = async (organizationId: string) => {
  const [subscription, activeSeats] = await Promise.all([
    prisma.subscription.findUnique({
      where: { organizationId },
    }),
    prisma.organizationMember.count({
      where: { organizationId, status: MemberStatus.ACTIVE },
    }),
  ]);

  const base = subscription ?? {
    organizationId,
    plan: PlanTier.FREE,
    status: SubscriptionStatus.ACTIVE,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    ...PLAN_LIMITS.FREE,
  };

  return {
    organizationId: base.organizationId,
    plan: base.plan,
    status: base.status,
    currentPeriodStart: base.currentPeriodStart,
    currentPeriodEnd: base.currentPeriodEnd,
    cancelAtPeriodEnd: base.cancelAtPeriodEnd,
    memberLimit: base.memberLimit,
    storageLimitMb: base.storageLimitMb,
    aiTokenLimit: base.aiTokenLimit,
    activeSeats,
    hasStripeCustomer: Boolean(base.stripeCustomerId),
  };
};

export interface BillingHistoryItem {
  id: string;
  createdAt: string;
  amount: number;
  currency: string;
  status: string;
  invoiceUrl: string | null;
  description: string;
}

const getBillingHistory = async (
  organizationId: string,
  page = 1,
  limit = 10,
) => {
  const subscription = await prisma.subscription.findUnique({
    where: { organizationId },
    select: { stripeCustomerId: true },
  });

  if (!subscription?.stripeCustomerId || !config.stripe.secretKey) {
    return {
      data: [] as BillingHistoryItem[],
      meta: { page, limit, total: 0, totalPages: 1 },
    };
  }

  const stripe = getStripeClient();
  let invoices: Awaited<ReturnType<typeof stripe.invoices.list>>;
  try {
    invoices = await stripe.invoices.list({
      customer: subscription.stripeCustomerId,
      limit: 100,
    });
  } catch (err) {
    const stripeErr = err as { code?: string; statusCode?: number; message?: string };
    if (
      stripeErr?.code === "resource_missing" ||
      stripeErr?.statusCode === 404
    ) {
      logger.warn(
        `Stripe customer not found for billing history (${subscription.stripeCustomerId}); returning empty list.`,
      );
      return {
        data: [] as BillingHistoryItem[],
        meta: { page, limit, total: 0, totalPages: 1 },
      };
    }
    throw err;
  }

  const items: BillingHistoryItem[] = invoices.data.map((inv) => ({
    id: inv.id,
    createdAt: new Date(inv.created * 1000).toISOString(),
    amount: (inv.amount_paid || inv.amount_due || 0) / 100,
    currency: (inv.currency || "usd").toUpperCase(),
    status: (inv.status || "open").toUpperCase(),
    invoiceUrl: inv.hosted_invoice_url ?? inv.invoice_pdf ?? null,
    description:
      inv.lines?.data?.[0]?.description ?? "OrbitFlow PRO Subscription",
  }));

  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;

  return {
    data: items.slice(start, start + limit),
    meta: { page, limit, total, totalPages },
  };
};

const createCheckoutSession = async (params: {
  organizationId: string;
  userId: string;
  userEmail: string;
  plan: PlanTier;
}) => {
  const { organizationId, userId, userEmail, plan } = params;

  if (plan === PlanTier.FREE) {
    const existing = await prisma.subscription.findUnique({
      where: { organizationId },
      select: { stripeSubscriptionId: true },
    });

    if (existing?.stripeSubscriptionId) {
      const stripe = getStripeClient();
      try {
        const remoteSub = await stripe.subscriptions.retrieve(
          existing.stripeSubscriptionId,
        );
        if (
          remoteSub.status !== "canceled" &&
          remoteSub.status !== "incomplete_expired"
        ) {
          await stripe.subscriptions.cancel(existing.stripeSubscriptionId);
        }
      } catch (error) {
        // A subscription already deleted in Stripe needs no further cancellation
        if (!isMissingStripeResource(error)) {
          logger.error("Failed to cancel Stripe subscription:", error);
          throw new AppError(
            httpStatus.BAD_GATEWAY,
            "Could not cancel your Stripe subscription. Please try again or manage it in the billing portal.",
            ERROR_CODES.BAD_REQUEST,
          );
        }
      }
    }

    await prisma.subscription.upsert({
      where: { organizationId },
      create: {
        organizationId,
        plan: PlanTier.FREE,
        status: SubscriptionStatus.CANCELED,
        ...PLAN_LIMITS.FREE,
      },
      update: {
        plan: PlanTier.FREE,
        status: SubscriptionStatus.CANCELED,
        stripeSubscriptionId: null,
        cancelAtPeriodEnd: false,
        ...PLAN_LIMITS.FREE,
      },
    });

    return {
      sessionId: `free_${Date.now()}`,
      plan: PlanTier.FREE,
      checkoutUrl: `${config.frontendUrl}/settings/billing?plan=FREE`,
    };
  }

  if (!config.stripe.proPriceId) {
    throw new AppError(
      httpStatus.SERVICE_UNAVAILABLE,
      "Stripe PRO price ID is not configured on this server.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const stripe = getStripeClient();

  const existingSub = await prisma.subscription.findUnique({
    where: { organizationId },
    select: { stripeCustomerId: true, plan: true, status: true },
  });

  if (
    existingSub?.plan === PlanTier.PRO &&
    existingSub.status === SubscriptionStatus.ACTIVE
  ) {
    throw new AppError(
      httpStatus.CONFLICT,
      "Your organization is already on an active PRO plan.",
      ERROR_CODES.DUPLICATE_ENTRY,
    );
  }

  let customerId = existingSub?.stripeCustomerId ?? null;

  if (!customerId) {
    const customer = await stripe.customers.create({
      email: userEmail,
      metadata: { organizationId },
    });
    customerId = customer.id;

    await prisma.subscription.upsert({
      where: { organizationId },
      create: {
        organizationId,
        plan: PlanTier.FREE,
        status: SubscriptionStatus.ACTIVE,
        stripeCustomerId: customerId,
        ...PLAN_LIMITS.FREE,
      },
      update: {
        stripeCustomerId: customerId,
      },
    });
  }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price: config.stripe.proPriceId, quantity: 1 }],
    client_reference_id: organizationId,
    metadata: {
      organizationId,
      userId,
      plan: PlanTier.PRO,
    },
    subscription_data: {
      metadata: {
        organizationId,
        userId,
      },
    },
    success_url: `${config.frontendUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.frontendUrl}/settings/billing?canceled=true`,
  });

  return {
    sessionId: session.id,
    plan: PlanTier.PRO,
    checkoutUrl: session.url ?? `${config.frontendUrl}/settings/billing`,
  };
};

const verifyCheckoutSession = async (
  organizationId: string,
  sessionId: string,
) => {
  const stripe = getStripeClient();
  let session: Stripe.Checkout.Session;

  try {
    session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["subscription"],
    });
  } catch {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Invalid or expired Stripe checkout session.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const sessionOrgId =
    session.metadata?.organizationId ?? session.client_reference_id;
  if (sessionOrgId !== organizationId) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "This payment session does not belong to the active organization.",
      ERROR_CODES.FORBIDDEN,
    );
  }

  const isPaid =
    session.payment_status === "paid" || session.status === "complete";

  if (!isPaid) {
    return {
      sessionId: session.id,
      verified: false,
      plan: PlanTier.FREE,
      status: session.payment_status ?? session.status ?? "unpaid",
    };
  }

  const customerId =
    typeof session.customer === "string"
      ? session.customer
      : session.customer?.id;
  const expandedSub =
    session.subscription && typeof session.subscription !== "string"
      ? session.subscription
      : null;
  const subscriptionId =
    typeof session.subscription === "string"
      ? session.subscription
      : expandedSub?.id;

  // An old success link must never restore PRO after the subscription was canceled.
  let activeSub: Stripe.Subscription | null = null;
  if (subscriptionId) {
    try {
      const freshSub = await stripe.subscriptions.retrieve(subscriptionId);
      activeSub = isActiveStripeSubscriptionStatus(freshSub.status)
        ? freshSub
        : null;
      if (!activeSub) {
        return {
          sessionId: session.id,
          verified: false,
          plan: PlanTier.FREE,
          status: freshSub.status,
        };
      }
    } catch (error) {
      if (isMissingStripeResource(error)) {
        return {
          sessionId: session.id,
          verified: false,
          plan: PlanTier.FREE,
          status: "canceled",
        };
      }
      throw error;
    }
  } else if (expandedSub && isActiveStripeSubscriptionStatus(expandedSub.status)) {
    activeSub = expandedSub;
  }

  if (!activeSub) {
    return {
      sessionId: session.id,
      verified: false,
      plan: PlanTier.FREE,
      status: "canceled",
    };
  }

  const period = extractSubscriptionPeriod(activeSub);

  await activateProSubscription({
    organizationId,
    stripeCustomerId: customerId ?? null,
    stripeSubscriptionId: activeSub.id,
    status: mapStripeSubscriptionStatus(activeSub.status),
    currentPeriodStart: period.currentPeriodStart,
    currentPeriodEnd: period.currentPeriodEnd,
    cancelAtPeriodEnd: activeSub.cancel_at_period_end ?? false,
  });

  return {
    sessionId: session.id,
    verified: true,
    plan: PlanTier.PRO,
    status: activeSub.status,
  };
};

const createCustomerPortalSession = async (organizationId: string) => {
  const stripe = getStripeClient();
  const subscription = await prisma.subscription.findUnique({
    where: { organizationId },
    select: { stripeCustomerId: true },
  });

  if (!subscription?.stripeCustomerId) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "No active Stripe billing profile found for this organization.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const portalSession = await stripe.billingPortal.sessions.create({
    customer: subscription.stripeCustomerId,
    return_url: `${config.frontendUrl}/settings/billing`,
  });

  return { url: portalSession.url };
};

const handleStripeWebhook = async (rawBody: Buffer, signature?: string) => {
  if (!config.stripe.webhookSecret) {
    throw new AppError(
      httpStatus.SERVICE_UNAVAILABLE,
      "Stripe webhook secret is not configured.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  if (!signature) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Missing Stripe signature header.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const stripe = getStripeClient();
  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      rawBody,
      signature,
      config.stripe.webhookSecret,
    );
  } catch (error) {
    logger.warn("Stripe webhook signature verification failed", error);
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Invalid Stripe webhook signature.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  // Idempotency guard: skip events already processed cleanly.
  const existingEvent = await prisma.stripeEvent.findUnique({
    where: { stripeEventId: event.id },
    select: { id: true, processed: true },
  });

  if (existingEvent?.processed) {
    return { received: true, duplicate: true };
  }

  await prisma.stripeEvent.upsert({
    where: { stripeEventId: event.id },
    create: {
      stripeEventId: event.id,
      type: event.type,
      payload: event as unknown as Prisma.InputJsonValue,
      processed: false,
    },
    update: {},
  });

  let stripeCustomerId: string | null = null;
  let stripeSubscriptionId: string | null = null;

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const orgId =
          session.metadata?.organizationId ?? session.client_reference_id;
        stripeCustomerId =
          typeof session.customer === "string"
            ? session.customer
            : (session.customer?.id ?? null);
        stripeSubscriptionId =
          typeof session.subscription === "string"
            ? session.subscription
            : (session.subscription?.id ?? null);

        if (orgId && stripeSubscriptionId) {
          let activeSub: Stripe.Subscription | null = null;
          try {
            const sub =
              await stripe.subscriptions.retrieve(stripeSubscriptionId);
            if (isActiveStripeSubscriptionStatus(sub.status)) {
              activeSub = sub;
            }
          } catch (error) {
            if (!isMissingStripeResource(error)) throw error;
          }

          // Delayed checkout webhooks must not resurrect a canceled subscription
          if (activeSub) {
            const period = extractSubscriptionPeriod(activeSub);
            await activateProSubscription({
              organizationId: orgId,
              stripeCustomerId,
              stripeSubscriptionId: activeSub.id,
              status: mapStripeSubscriptionStatus(activeSub.status),
              currentPeriodStart: period.currentPeriodStart,
              currentPeriodEnd: period.currentPeriodEnd,
              cancelAtPeriodEnd: activeSub.cancel_at_period_end ?? false,
            });
            await notifyOrgAdminsBilling({
              organizationId: orgId,
              type: "PRO_PLAN_ACTIVATED",
              title: "PRO plan activated",
              message:
                "Your organization subscription is now active on the OrbitFlow PRO plan.",
            });
          }
        }
        break;
      }

      case "customer.subscription.updated": {
        const sub = event.data.object as Stripe.Subscription;
        stripeCustomerId =
          typeof sub.customer === "string" ? sub.customer : sub.customer.id;
        stripeSubscriptionId = sub.id;
        const mappedStatus = mapStripeSubscriptionStatus(sub.status);
        const period = extractSubscriptionPeriod(sub);

        await prisma.subscription.updateMany({
          where: {
            OR: [
              { stripeSubscriptionId: sub.id },
              { stripeCustomerId },
            ],
          },
          data: {
            stripeSubscriptionId: sub.id,
            status: mappedStatus,
            currentPeriodStart: period.currentPeriodStart,
            currentPeriodEnd: period.currentPeriodEnd,
            cancelAtPeriodEnd: sub.cancel_at_period_end,
          },
        });
        break;
      }

      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        stripeCustomerId =
          typeof sub.customer === "string" ? sub.customer : sub.customer.id;
        stripeSubscriptionId = sub.id;

        // Match only by subscription ID: a customer can have multiple/old subscriptions
        const deleteWhere = { stripeSubscriptionId: sub.id };
        const matchingSubs = await prisma.subscription.findMany({
          where: deleteWhere,
          select: { organizationId: true },
        });

        await prisma.subscription.updateMany({
          where: deleteWhere,
          data: {
            plan: PlanTier.FREE,
            status: SubscriptionStatus.CANCELED,
            stripeSubscriptionId: null,
            cancelAtPeriodEnd: false,
            ...PLAN_LIMITS.FREE,
          },
        });

        await Promise.all(
          matchingSubs.map((s) =>
            notifyOrgAdminsBilling({
              organizationId: s.organizationId,
              type: "SUBSCRIPTION_DOWNGRADED",
              title: "Subscription downgraded to FREE",
              message:
                "Your organization PRO subscription ended and was downgraded to the FREE plan.",
            }),
          ),
        );
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        stripeCustomerId =
          typeof invoice.customer === "string"
            ? invoice.customer
            : (invoice.customer?.id ?? null);
        const parentSub = invoice.parent?.subscription_details?.subscription;
        stripeSubscriptionId =
          typeof parentSub === "string" ? parentSub : (parentSub?.id ?? null);

        if (stripeSubscriptionId || stripeCustomerId) {
          const matchingSubs = await prisma.subscription.findMany({
            where: {
              OR: [
                ...(stripeSubscriptionId ? [{ stripeSubscriptionId }] : []),
                ...(stripeCustomerId ? [{ stripeCustomerId }] : []),
              ],
            },
            select: { organizationId: true },
          });

          await prisma.subscription.updateMany({
            where: {
              OR: [
                ...(stripeSubscriptionId ? [{ stripeSubscriptionId }] : []),
                ...(stripeCustomerId ? [{ stripeCustomerId }] : []),
              ],
            },
            data: {
              status: SubscriptionStatus.PAST_DUE,
            },
          });

          await Promise.all(
            matchingSubs.map((s) =>
              notifyOrgAdminsBilling({
                organizationId: s.organizationId,
                type: "PAYMENT_FAILED",
                title: "Subscription payment failed",
                message:
                  "A recent subscription invoice payment failed. Please update your billing method.",
              }),
            ),
          );
        }
        break;
      }

      default:
        break;
    }

    await prisma.stripeEvent.update({
      where: { stripeEventId: event.id },
      data: {
        processed: true,
        processedAt: new Date(),
        stripeCustomerId,
        stripeSubscriptionId,
      },
    });
  } catch (error) {
    logger.error(`Failed processing Stripe webhook event ${event.id}:`, error);
    throw error;
  }

  return { received: true, duplicate: false };
};

export const paymentsServices = {
  getBillingSummary,
  getBillingHistory,
  createCheckoutSession,
  verifyCheckoutSession,
  createCustomerPortalSession,
  handleStripeWebhook,
};
