import { z } from "zod";
import { WorkspaceType } from "../../../generated/prisma/client";

const workspaceNameSchema = z.string().trim().min(1).max(150);
const workspaceDescriptionSchema = z.string().trim().nullable().optional();
const organizationIdSchema = z.string().uuid();

export const createWorkspaceBodySchema = z.discriminatedUnion("type", [
	z
		.object({
			organizationId: organizationIdSchema,
			name: workspaceNameSchema,
			type: z.literal(WorkspaceType.INTERNAL),
			description: workspaceDescriptionSchema,
		})
		.strict(),
	z
		.object({
			organizationId: organizationIdSchema,
			name: workspaceNameSchema,
			type: z.literal(WorkspaceType.CLIENT),
			description: workspaceDescriptionSchema,
			monthlyRetainerHours: z.number().finite().nonnegative(),
		})
		.strict(),
]);

export const updateWorkspaceBodySchema = z
	.object({
		name: workspaceNameSchema.optional(),
		description: workspaceDescriptionSchema,
		monthlyRetainerHours: z.number().finite().nonnegative().optional(),
	})
	.refine((value) => Object.keys(value).length > 0, {
		message: "At least one workspace field must be provided.",
	});

export const listWorkspacesQuerySchema = z.object({
	organizationId: organizationIdSchema,
	type: z.enum(WorkspaceType).optional(),
});

export const workspaceParamsSchema = z.object({
	workspaceId: z.string().uuid(),
});

export const workspaceUserParamsSchema = workspaceParamsSchema.extend({
	userId: z.string().uuid(),
});

export const assignWorkspaceUserBodySchema = z.object({
	userId: z.string().uuid(),
});

// Request-level schemas for validateRequest middleware
export const createWorkspaceSchema = z.object({
	body: createWorkspaceBodySchema,
});

export const listWorkspacesSchema = z.object({
	query: listWorkspacesQuerySchema,
});

export const updateWorkspaceSchema = z.object({
	params: workspaceParamsSchema,
	body: updateWorkspaceBodySchema,
});

export const assignWorkspaceUserSchema = z.object({
	params: workspaceParamsSchema,
	body: assignWorkspaceUserBodySchema,
});

export const removeWorkspaceUserSchema = z.object({
	params: workspaceUserParamsSchema,
});

export const workspacesValidations = {
	createWorkspaceSchema,
	listWorkspacesSchema,
	updateWorkspaceSchema,
	assignWorkspaceUserSchema,
	removeWorkspaceUserSchema,
};
