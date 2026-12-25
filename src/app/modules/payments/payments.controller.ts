import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import type { PlanTier } from "@/generated/prisma/enums";
import { paymentsServices } from "./payments.service";
import { billingHistoryQuerySchema } from "./payments.validation";

const getSubscription = catchAsync(async (req: Request, res: Response) => {
  const result = await paymentsServices.getBillingSummary(req.organizationId!);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.FETCHED,
    data: result,
  });
});

const getBillingHistory = catchAsync(async (req: Request, res: Response) => {
  const { query } = billingHistoryQuerySchema.parse({ query: req.query });
  const result = await paymentsServices.getBillingHistory(
    req.organizationId!,
    query.page,
    query.limit,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.FETCHED,
    meta: result.meta,
    data: result.data,
  });
});

const createCheckout = catchAsync(async (req: Request, res: Response) => {
  const { plan } = req.body as { plan: PlanTier };
  const result = await paymentsServices.createCheckoutSession({
    organizationId: req.organizationId!,
    userId: req.user!.id,
    userEmail: req.user!.email,
    plan,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.SUCCESS,
    data: result,
  });
});

const verifySession = catchAsync(async (req: Request, res: Response) => {
  const sessionId = req.params.sessionId as string;
  const result = await paymentsServices.verifyCheckoutSession(
    req.organizationId!,
    sessionId,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.FETCHED,
    data: result,
  });
});

const createPortalSession = catchAsync(async (req: Request, res: Response) => {
  const result = await paymentsServices.createCustomerPortalSession(
    req.organizationId!,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.SUCCESS,
    data: result,
  });
});

const handleWebhook = catchAsync(async (req: Request, res: Response) => {
  const signature = req.headers["stripe-signature"];
  const sigHeader = Array.isArray(signature) ? signature[0] : signature;
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body
    : Buffer.from(JSON.stringify(req.body ?? {}));

  const result = await paymentsServices.handleStripeWebhook(rawBody, sigHeader);
  res.status(httpStatus.OK).json(result);
});

export const paymentsControllers = {
  getSubscription,
  getBillingHistory,
  createCheckout,
  verifySession,
  createPortalSession,
  handleWebhook,
};
