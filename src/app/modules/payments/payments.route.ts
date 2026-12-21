import { Router } from "express";
import type { Request, Response } from "express";
import httpStatus from "http-status";
import { z } from "zod";
import config from "@/app/config";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import AppError from "@/app/utils/AppError";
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

    if (plan === PlanTier.PRO) {
      throw new AppError(
        httpStatus.NOT_IMPLEMENTED,
        "Payments are not available yet",
        ERROR_CODES.BAD_REQUEST,
      );
    }

    const sessionId = `cs_${Date.now()}_${req.organizationId!.slice(0, 8)}`;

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
  catchAsync(async (_req: Request, _res: Response) => {
    throw new AppError(
      httpStatus.NOT_IMPLEMENTED,
      "Payments are not available yet",
      ERROR_CODES.BAD_REQUEST,
    );
  }),
);

export const PaymentRoutes = router;
