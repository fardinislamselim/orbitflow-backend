import type { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { aiServices } from "./ai.service";
import type { IDraftTask, IUpdateWeeklyReport } from "./ai.validation";

const generateDraftTasks = catchAsync(async (req: Request, res: Response) => {
  const { projectId, rawBrief } = req.body as {
    projectId: string;
    rawBrief: string;
  };

  const result = await aiServices.generateDraftTasksFromBrief(
    { id: req.user!.id, name: req.user!.name },
    req.organizationId!,
    projectId,
    rawBrief,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: result.fromCache
      ? "Draft tasks retrieved from cache."
      : "Draft tasks generated successfully.",
    data: result,
  });
});

const commitDraftTasks = catchAsync(async (req: Request, res: Response) => {
  const { projectId, tasks } = req.body as {
    projectId: string;
    tasks: IDraftTask[];
  };

  const result = await aiServices.commitDraftTasksToBoard(
    { id: req.user!.id, name: req.user!.name },
    req.organizationId!,
    projectId,
    tasks,
  );

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Tasks committed to project board successfully.",
    data: result,
  });
});

const getAiUsage = catchAsync(async (req: Request, res: Response) => {
  const usage = await aiServices.getAiUsage(req.organizationId!);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "AI token usage retrieved successfully.",
    data: usage,
  });
});

const generateWeeklyReportDraft = catchAsync(
  async (req: Request, res: Response) => {
    const { projectId, periodDays } = req.body as {
      projectId: string;
      periodDays?: number;
    };

    const result = await aiServices.generateWeeklyReportDraft(
      { id: req.user!.id, name: req.user!.name },
      req.organizationId!,
      projectId,
      periodDays,
    );

    sendResponse(res, {
      statusCode: httpStatus.CREATED,
      success: true,
      message: result.fromCache
        ? "Weekly progress report draft generated from cached activity."
        : "Weekly progress report draft generated successfully.",
      data: result,
    });
  },
);

const listWeeklyReports = catchAsync(async (req: Request, res: Response) => {
  const projectId = String(req.query.projectId);

  const reports = await aiServices.listWeeklyReports(
    {
      id: req.user!.id,
      name: req.user!.name,
      role: req.orgRole,
      platformRole: req.user!.role,
    },
    req.organizationId!,
    projectId,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Weekly progress reports retrieved successfully.",
    data: reports,
  });
});

const updateWeeklyReport = catchAsync(async (req: Request, res: Response) => {
  const reportId = String(req.params.reportId);
  const payload = req.body as IUpdateWeeklyReport;

  const updated = await aiServices.updateWeeklyReport(
    req.organizationId!,
    reportId,
    payload,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Weekly progress report draft updated successfully.",
    data: updated,
  });
});

const approveAndSendWeeklyReport = catchAsync(
  async (req: Request, res: Response) => {
    const reportId = String(req.params.reportId);

    const updated = await aiServices.approveAndSendWeeklyReport(
      { id: req.user!.id, name: req.user!.name },
      req.organizationId!,
      reportId,
    );

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: "Weekly progress report approved and sent to clients.",
      data: updated,
    });
  },
);

export const aiControllers = {
  generateDraftTasks,
  commitDraftTasks,
  getAiUsage,
  generateWeeklyReportDraft,
  listWeeklyReports,
  updateWeeklyReport,
  approveAndSendWeeklyReport,
};
