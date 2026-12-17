import { type Request, type Response, Router } from "express";
import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "../../constants";
import authenticate from "../../middlewares/authenticate";
import AppError from "../../utils/AppError";
import catchAsync from "../../utils/catchAsync";
import sendResponse from "../../utils/sendResponse";
import type {
	CreateOrganizationInput,
	OrganizationMemberParams,
	OrganizationParams,
	UpdateOrganizationInput,
	UpdateOrganizationMemberRoleInput,
} from "./interface";
import {
	createOrganization,
	getMyOrganizations,
	removeOrganizationMember,
	updateMemberRole,
	updateOrganization,
} from "./organizations.service";
import {
	createOrganizationSchema,
	memberParamsSchema,
	memberRoleSchema,
	organizationParamsSchema,
	updateOrganizationSchema,
} from "./validation";

const router = Router();

const getUserId = (req: Request): string => {
	if (!req.auth?.userId) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			MESSAGES.AUTH.UNAUTHENTICATED,
			ERROR_CODES.UNAUTHENTICATED,
		);
	}
	return req.auth.userId;
};

router.use(authenticate);

router.post(
	"/",
	catchAsync(async (req: Request, res: Response) => {
		const input: CreateOrganizationInput = createOrganizationSchema.parse(
			req.body,
		);
		const organization = await createOrganization(input, getUserId(req));

		sendResponse(res, {
			statusCode: httpStatus.CREATED,
			success: true,
			message: MESSAGES.ORG.CREATED,
			data: organization,
		});
	}),
);

router.get(
	"/my",
	catchAsync(async (req: Request, res: Response) => {
		const organizations = await getMyOrganizations(getUserId(req));
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.ORG.LIST_FETCHED,
			data: organizations,
		});
	}),
);

router.patch(
	"/:organizationId",
	catchAsync(async (req: Request, res: Response) => {
		const { organizationId }: OrganizationParams =
			organizationParamsSchema.parse(req.params);
		const input: UpdateOrganizationInput = updateOrganizationSchema.parse(
			req.body,
		);
		const organization = await updateOrganization(
			organizationId,
			getUserId(req),
			input,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.ORG.UPDATED,
			data: organization,
		});
	}),
);

router.patch(
	"/:organizationId/members/:userId/role",
	catchAsync(async (req: Request, res: Response) => {
		const { organizationId, userId }: OrganizationMemberParams =
			memberParamsSchema.parse(req.params);
		const { role }: UpdateOrganizationMemberRoleInput = memberRoleSchema.parse(
			req.body,
		);
		const membership = await updateMemberRole(
			organizationId,
			getUserId(req),
			userId,
			role,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.ORG.MEMBER_ROLE_UPDATED,
			data: membership,
		});
	}),
);

router.delete(
	"/:organizationId/members/:userId",
	catchAsync(async (req: Request, res: Response) => {
		const { organizationId, userId }: OrganizationMemberParams =
			memberParamsSchema.parse(req.params);
		const membership = await removeOrganizationMember(
			organizationId,
			getUserId(req),
			userId,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.ORG.MEMBER_REMOVED,
			data: membership,
		});
	}),
);

export const OrganizationsRoutes = router;
