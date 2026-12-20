import { z } from "zod";
import {
	InvitationStatus,
	OrganizationRole,
} from "@/generated/prisma/enums";

export const sendInvitationBodySchema = z
	.object({
		email: z.email("Valid email address is required."),
		role: z.enum(OrganizationRole).default(OrganizationRole.TEAM_MEMBER),
		workspaceId: z.string().uuid().optional(),
	})
	.strict();

export const listInvitationsQuerySchema = z
	.object({
		status: z.enum(InvitationStatus).optional(),
		page: z.coerce.number().int().min(1).default(1),
		limit: z.coerce.number().int().min(1).max(100).default(20),
	})
	.strict();

export const acceptInvitationBodySchema = z
	.object({
		token: z.string().trim().min(32, "Valid invitation token is required."),
		name: z.string().trim().min(3).max(150).optional(),
		password: z.string().min(8).max(128).optional(),
	})
	.strict();

export const sendInvitationSchema = z.object({
	body: sendInvitationBodySchema,
});

export const listInvitationsSchema = z.object({
	query: listInvitationsQuerySchema,
});

export const verifyInvitationSchema = z.object({
	params: z.object({
		token: z.string().trim().min(32, "Valid invitation token is required."),
	}),
});

export const acceptInvitationSchema = z.object({
	body: acceptInvitationBodySchema,
});

export const invitationIdParamsSchema = z.object({
	params: z.object({
		id: z.string().uuid(),
	}),
});

export type ISendInvitationPayload = z.infer<typeof sendInvitationBodySchema>;
export type IListInvitationsQuery = z.infer<typeof listInvitationsQuerySchema>;
export type IAcceptInvitationPayload = z.infer<
	typeof acceptInvitationBodySchema
>;

export const invitationsValidations = {
	sendInvitationSchema,
	listInvitationsSchema,
	verifyInvitationSchema,
	acceptInvitationSchema,
	invitationIdParamsSchema,
};
