import type { Request, Response } from 'express';
import httpStatus from 'http-status';
import { MESSAGES } from '@/app/constants';
import catchAsync from '@/app/utils/catchAsync';
import sendResponse from '@/app/utils/sendResponse';
import type { TOrgRequest } from '@/app/modules/projects/project.interface';
import { ColumnServices } from './column.service';
import {
  CreateColumnBodyZodSchema,
  ReorderColumnsBodyZodSchema,
  UpdateColumnBodyZodSchema,
} from './column.validation';

const getOrganizationId = (req: Request) => (req as TOrgRequest).organizationId;

const getColumns = catchAsync(async (req: Request, res: Response) => {
  const result = await ColumnServices.getColumns(getOrganizationId(req), req.params.projectId as string);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.COMMON.FETCHED,
    data: result,
  });
});

const createColumn = catchAsync(async (req: Request, res: Response) => {
  const result = await ColumnServices.createColumn(
    getOrganizationId(req),
    req.params.projectId as string,
    CreateColumnBodyZodSchema.parse(req.body)
  );

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: MESSAGES.PROJECT.STATUS_CREATED,
    data: result,
  });
});

const updateColumn = catchAsync(async (req: Request, res: Response) => {
  const result = await ColumnServices.updateColumn(
    getOrganizationId(req),
    req.params.columnId as string,
    UpdateColumnBodyZodSchema.parse(req.body)
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.PROJECT.STATUS_UPDATED,
    data: result,
  });
});

const reorderColumns = catchAsync(async (req: Request, res: Response) => {
  const result = await ColumnServices.reorderColumns(
    getOrganizationId(req),
    req.params.projectId as string,
    ReorderColumnsBodyZodSchema.parse(req.body)
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.PROJECT.STATUS_UPDATED,
    data: result,
  });
});

const deleteColumn = catchAsync(async (req: Request, res: Response) => {
  const result = await ColumnServices.deleteColumn(getOrganizationId(req), req.params.columnId as string);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: MESSAGES.PROJECT.STATUS_DELETED,
    data: result,
  });
});

export const ColumnController = {
  getColumns,
  createColumn,
  updateColumn,
  reorderColumns,
  deleteColumn,
};
