import type { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { aiServices } from "./ai.service";
import type { IDraftTask } from "./ai.validation";

const generateDraftTasks = catchAsync(async (req: Request, res: Response) => {
  const { projectId, rawBrief } = req.body as {
    projectId: string;
    rawBrief: string;
  };

  const result = await aiServices.generateDraftTasksFromBrief(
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

export const aiControllers = {
  generateDraftTasks,
  commitDraftTasks,
};
