import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { AnalyticsServices } from "./analytics.service";
import { AnalyticsQueryZodSchema } from "./analytics.validation";

const getUser = (req: Request) => ({ id: req.user!.id, role: req.orgRole });

const getOverview = catchAsync(async (req: Request, res: Response) => {
  const query = AnalyticsQueryZodSchema.parse(req.query);
  const data = await AnalyticsServices.getOverview(
    req.organizationId!,
    query,
    getUser(req),
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.FETCHED,
    data,
  });
});

const getWorkload = catchAsync(async (req: Request, res: Response) => {
  const query = AnalyticsQueryZodSchema.parse(req.query);
  const data = await AnalyticsServices.getWorkload(
    req.organizationId!,
    query,
    getUser(req),
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.FETCHED,
    data,
  });
});

const getApprovalTime = catchAsync(async (req: Request, res: Response) => {
  const query = AnalyticsQueryZodSchema.parse(req.query);
  const data = await AnalyticsServices.getApprovalTime(
    req.organizationId!,
    query,
    getUser(req),
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.FETCHED,
    data,
  });
});

export const AnalyticsController = {
  getOverview,
  getWorkload,
  getApprovalTime,
};
