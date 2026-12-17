import { z } from "zod";
import { OrganizationRole } from "../../../generated/prisma/client";

export const createOrganizationBodySchema = z.object({
	name: z.string().trim().min(1).max(150),
	logo: z.string().url().nullable().optional(),
	description: z.string().trim().max(2000).nullable().optional(),
});

export const updateOrganizationBodySchema = createOrganizationBodySchema
	.partial()
	.refine((value) => Object.keys(value).length > 0, {
		message: "At least one organization field must be provided.",
	});

export const organizationParamsSchema = z.object({
	organizationId: z.string().uuid(),
});

export const memberParamsSchema = organizationParamsSchema.extend({
	userId: z.string().uuid(),
});

export const memberRoleBodySchema = z.object({
	role: z.enum(OrganizationRole),
});

// Request-level schemas for validateRequest middleware
export const createOrganizationSchema = z.object({
	body: createOrganizationBodySchema,
});

export const updateOrganizationSchema = z.object({
	params: organizationParamsSchema,
	body: updateOrganizationBodySchema.optional(),
});

export const updateMemberRoleSchema = z.object({
	params: memberParamsSchema,
	body: memberRoleBodySchema,
});

export const removeMemberSchema = z.object({
	params: memberParamsSchema,
});

export const organizationsValidations = {
	createOrganizationSchema,
	updateOrganizationSchema,
	updateMemberRoleSchema,
	removeMemberSchema,
};
