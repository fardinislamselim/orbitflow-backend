import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { AutomationServices } from "./automations.service";
import {
  AutomationListQueryZodSchema,
  AutomationRunsQueryZodSchema,
  CreateAutomationBodyZodSchema,
  UpdateAutomationBodyZodSchema,
} from "./automations.validation";

const listRules = catchAsync(async (req: Request, res: Response) => {
  const query = AutomationListQueryZodSchema.parse(req.query);
  const data = await AutomationServices.listRules(req.organizationId!, query);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.FETCHED,
    data,
  });
});

const createRule = catchAsync(async (req: Request, res: Response) => {
  const payload = CreateAutomationBodyZodSchema.parse(req.body);
  const data = await AutomationServices.createRule(
    req.organizationId!,
    req.user!.id,
    payload,
  );

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: MESSAGES.COMMON.CREATED,
    data,
  });
});

const updateRule = catchAsync(async (req: Request, res: Response) => {
  const payload = UpdateAutomationBodyZodSchema.parse(req.body);
  const data = await AutomationServices.updateRule(
    req.organizationId!,
    req.params.ruleId as string,
    payload,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.UPDATED,
    data,
  });
});

const deleteRule = catchAsync(async (req: Request, res: Response) => {
  const data = await AutomationServices.deleteRule(
    req.organizationId!,
    req.params.ruleId as string,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.DELETED,
    data,
  });
});

const getRuleRuns = catchAsync(async (req: Request, res: Response) => {
  const query = AutomationRunsQueryZodSchema.parse(req.query);
  const { data, meta } = await AutomationServices.getRuleRuns(
    req.organizationId!,
    req.params.ruleId as string,
    query,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.FETCHED,
    meta,
    data,
  });
});

export const AutomationController = {
  listRules,
  createRule,
  updateRule,
  deleteRule,
  getRuleRuns,
};
