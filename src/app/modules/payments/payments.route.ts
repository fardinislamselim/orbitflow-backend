import { Router } from "express";
import type { Request, Response } from "express";
import httpStatus from "http-status";
import { z } from "zod";
import config from "@/app/config";
import { MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { OrganizationRole, PlanTier } from "@/generated/prisma/enums";

const checkoutBodySchema = z.object({
  body: z.object({
    plan: z.enum([PlanTier.FREE, PlanTier.PRO]),
  }),
});

const router = Router();

router.get(
  "/subscription",
  authGuard(),
  tenantGuard,
  catchAsync(async (req: Request, res: Response) => {
    const subscription = await prisma.subscription.findUnique({
      where: { organizationId: req.organizationId! },
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.COMMON.FETCHED,
      data: subscription ?? {
        organizationId: req.organizationId!,
        plan: PlanTier.FREE,
        status: "ACTIVE",
        memberLimit: 5,
        storageLimitMb: 500,
        aiTokenLimit: 100000,
      },
    });
  }),
);

router.post(
  "/checkout",
  authGuard(),
  tenantGuard,
  rbacGuard(OrganizationRole.ORG_ADMIN),
  validateRequest(checkoutBodySchema),
  catchAsync(async (req: Request, res: Response) => {
    const { plan } = req.body as { plan: PlanTier };
    const sessionId = `cs_${Date.now()}_${req.organizationId!.slice(0, 8)}`;

    if (plan === PlanTier.FREE) {
      await prisma.subscription.upsert({
        where: { organizationId: req.organizationId! },
        create: {
          organizationId: req.organizationId!,
          plan: PlanTier.FREE,
          status: "ACTIVE",
          memberLimit: 5,
          storageLimitMb: 500,
          aiTokenLimit: 100000,
        },
        update: {
          plan: PlanTier.FREE,
          status: "ACTIVE",
          memberLimit: 5,
          storageLimitMb: 500,
          aiTokenLimit: 100000,
        },
      });
    }

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.COMMON.SUCCESS,
      data: {
        sessionId,
        plan,
        checkoutUrl: `${config.frontendUrl}/payment/success?session_id=${sessionId}&plan=${plan}`,
      },
    });
  }),
);

router.get(
  "/verify/:sessionId",
  authGuard(),
  tenantGuard,
  catchAsync(async (req: Request, res: Response) => {
    const sessionId = req.params.sessionId as string;
    const subscription = await prisma.subscription.findUnique({
      where: { organizationId: req.organizationId! },
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.COMMON.FETCHED,
      data: {
        sessionId,
        verified: Boolean(sessionId && sessionId.length > 4),
        plan: subscription?.plan ?? PlanTier.FREE,
        status: subscription?.status ?? "ACTIVE",
      },
    });
  }),
);

export const PaymentRoutes = router;
