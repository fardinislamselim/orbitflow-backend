import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole, PlatformRole } from "@/generated/prisma/enums";
import { paymentsControllers } from "./payments.controller";
import {
  billingHistoryQuerySchema,
  checkoutBodySchema,
  verifySessionParamsSchema,
} from "./payments.validation";

const router = Router();

router.get(
  "/subscription",
  authGuard(),
  tenantGuard,
  paymentsControllers.getSubscription,
);

router.get(
  "/history",
  authGuard(),
  tenantGuard,
  rbacGuard(OrganizationRole.ORG_ADMIN, PlatformRole.SUPER_ADMIN),
  validateRequest(billingHistoryQuerySchema),
  paymentsControllers.getBillingHistory,
);

router.post(
  "/checkout",
  authGuard(),
  tenantGuard,
  rbacGuard(OrganizationRole.ORG_ADMIN, PlatformRole.SUPER_ADMIN),
  validateRequest(checkoutBodySchema),
  paymentsControllers.createCheckout,
);

router.get(
  "/verify/:sessionId",
  authGuard(),
  tenantGuard,
  validateRequest(verifySessionParamsSchema),
  paymentsControllers.verifySession,
);

router.post(
  "/portal",
  authGuard(),
  tenantGuard,
  rbacGuard(OrganizationRole.ORG_ADMIN, PlatformRole.SUPER_ADMIN),
  paymentsControllers.createPortalSession,
);

export const PaymentRoutes = router;
