import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { OrganizationRole, PlatformRole } from "@/generated/prisma/enums";
import { ActivityLogServices } from "./activity-logs.service";
import {
	ActivityLogListQueryZodSchema,
	ProjectActivityLogQueryZodSchema,
} from "./activity-logs.validation";

const getContext = (req: Request) => ({
	user: {
		id: req.user!.id,
		role: req.orgRole ?? OrganizationRole.ORG_ADMIN,
		isSuperAdmin: req.user!.role === PlatformRole.SUPER_ADMIN,
	},
	organizationId: req.organizationId!,
});

const getActivityLogs = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const query = ActivityLogListQueryZodSchema.parse(req.query);
	const { data, meta } = await ActivityLogServices.getActivityLogs(
		user,
		organizationId,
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

const getProjectActivityLogs = catchAsync(
	async (req: Request, res: Response) => {
		const { user, organizationId } = getContext(req);
		const query = ProjectActivityLogQueryZodSchema.parse(req.query);
		const { data, meta } = await ActivityLogServices.getActivityLogs(
			user,
			organizationId,
			{
				...query,
				projectId: req.params.projectId as string,
			},
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.COMMON.FETCHED,
			meta,
			data,
		});
	},
);

export const ActivityLogController = {
	getActivityLogs,
	getProjectActivityLogs,
};
