import { z } from "zod";
import { WorkspaceType } from "../../../generated/prisma/client";

const workspaceNameSchema = z.string().trim().min(1).max(150);
const workspaceDescriptionSchema = z.string().trim().nullable().optional();
const organizationIdSchema = z.string().min(1);

export const createWorkspaceSchema = z.discriminatedUnion("type", [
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

export const updateWorkspaceSchema = z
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

export const assignWorkspaceUserSchema = z.object({
	userId: z.string().min(1),
});
