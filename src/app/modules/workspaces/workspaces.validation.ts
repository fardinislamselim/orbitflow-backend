import { z } from "zod";
import { WorkspaceType } from "../../../generated/prisma/client";

const workspaceNameSchema = z.string().trim().min(1).max(150);
const workspaceDescriptionSchema = z.string().trim().nullable().optional();

const booleanQuery = z
	.enum(["true", "false"])
	.transform((value) => value === "true");

export const createWorkspaceBodySchema = z.discriminatedUnion("type", [
	z
		.object({
			name: workspaceNameSchema,
			type: z.literal(WorkspaceType.INTERNAL),
			description: workspaceDescriptionSchema,
		})
		.strict(),
	z
		.object({
			name: workspaceNameSchema,
			type: z.literal(WorkspaceType.CLIENT),
			description: workspaceDescriptionSchema,
			monthlyRetainerHours: z.number().finite().positive(),
		})
		.strict(),
]);

export const updateWorkspaceBodySchema = z
	.object({
		name: workspaceNameSchema.optional(),
		description: workspaceDescriptionSchema,
		type: z.enum(WorkspaceType).optional(),
		monthlyRetainerHours: z.number().finite().positive().nullable().optional(),
		isArchived: z.boolean().optional(),
	})
	.refine((value) => Object.keys(value).length > 0, {
		message: "At least one workspace field must be provided.",
	});

export const listWorkspacesQuerySchema = z.object({
	type: z.enum(WorkspaceType).optional(),
	search: z.string().trim().min(1).max(100).optional(),
	isArchived: booleanQuery.optional(),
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

export const createWorkspaceSchema = z.object({
	body: createWorkspaceBodySchema,
});

export const listWorkspacesSchema = z.object({
	query: listWorkspacesQuerySchema,
});

export const getWorkspaceByIdSchema = z.object({
	params: workspaceParamsSchema,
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
	getWorkspaceByIdSchema,
	updateWorkspaceSchema,
	assignWorkspaceUserSchema,
	removeWorkspaceUserSchema,
};
