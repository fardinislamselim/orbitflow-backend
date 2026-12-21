import { z } from "zod";
import { OrganizationRole } from "../../../generated/prisma/client";

const slugSchema = z
	.string()
	.trim()
	.toLowerCase()
	.min(2)
	.max(180)
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
		message: "Slug must contain only lowercase letters, numbers, and hyphens.",
	});

export const createOrganizationBodySchema = z.object({
	name: z.string().trim().min(1).max(150),
	slug: slugSchema.optional(),
	logo: z.string().url().nullable().optional(),
	description: z.string().trim().max(2000).nullable().optional(),
});

export const updateOrganizationBodySchema = createOrganizationBodySchema
	.extend({
		isArchived: z.boolean().optional(),
	})
	.partial()
	.refine((value) => Object.keys(value).length > 0, {
		message: "At least one organization field must be provided.",
	});

export const organizationParamsSchema = z.object({
	orgId: z.string().uuid(),
});

export const memberParamsSchema = organizationParamsSchema.extend({
	userId: z.string().uuid(),
});

export const memberRoleBodySchema = z.object({
	role: z.enum(OrganizationRole),
});

export const createOrganizationSchema = z.object({
	body: createOrganizationBodySchema,
});

export const getOrganizationByIdSchema = z.object({
	params: organizationParamsSchema,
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
	getOrganizationByIdSchema,
	updateOrganizationSchema,
	updateMemberRoleSchema,
	removeMemberSchema,
};
