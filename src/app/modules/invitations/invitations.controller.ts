import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import { setAuthCookie } from "@/app/utils/authCookie";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { invitationsServices } from "./invitations.service";
import {
	acceptInvitationBodySchema,
	listInvitationsQuerySchema,
} from "./invitations.validation";

const sendInvitation = catchAsync(async (req: Request, res: Response) => {
	const result = await invitationsServices.sendInvitation(
		req.organizationId!,
		req.user!.id,
		req.orgRole,
		req.body,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.ORG.INVITE_SENT,
		data: result,
	});
});

const listInvitations = catchAsync(async (req: Request, res: Response) => {
	const query = listInvitationsQuerySchema.parse(req.query);
	const { data, meta } = await invitationsServices.listInvitations(
		req.organizationId!,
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

const verifyInvitationToken = catchAsync(
	async (req: Request, res: Response) => {
		const result = await invitationsServices.verifyInvitationToken(
			req.params.token as string,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.COMMON.FETCHED,
			data: result,
		});
	},
);

const acceptInvitation = catchAsync(async (req: Request, res: Response) => {
	const payload = acceptInvitationBodySchema.parse(req.body);
	const result = await invitationsServices.acceptInvitation(
		payload,
		req.user?.email,
	);

	if ("accessToken" in result) {
		setAuthCookie(res, {
			accessToken: result.accessToken,
			refreshToken: result.refreshToken,
		});
	}

	const requiresLogin =
		"requiresLogin" in result && Boolean(result.requiresLogin);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: requiresLogin
			? "Invitation accepted. Please sign in to continue."
			: MESSAGES.ORG.INVITE_ACCEPTED,
		data: result,
	});
});

const resendInvitation = catchAsync(async (req: Request, res: Response) => {
	const result = await invitationsServices.resendInvitation(
		req.organizationId!,
		req.params.id as string,
		req.user!.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.ORG.INVITE_RESENT,
		data: result,
	});
});

const revokeInvitation = catchAsync(async (req: Request, res: Response) => {
	const result = await invitationsServices.revokeInvitation(
		req.organizationId!,
		req.params.id as string,
		req.user!.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.ORG.INVITE_CANCELLED,
		data: result,
	});
});

export const invitationsControllers = {
	sendInvitation,
	listInvitations,
	verifyInvitationToken,
	acceptInvitation,
	resendInvitation,
	revokeInvitation,
};
