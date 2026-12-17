import type { OrganizationRole } from "@/generated/prisma/client";

export interface CreateOrganizationInput {
	name: string;
	slug?: string;
	logo?: string | null;
	description?: string | null;
}

export interface UpdateOrganizationInput {
	name?: string;
	slug?: string;
	logo?: string | null;
	description?: string | null;
	isArchived?: boolean;
}

export interface OrganizationParams {
	orgId: string;
}

export interface OrganizationMemberParams extends OrganizationParams {
	userId: string;
}

export interface UpdateOrganizationMemberRoleInput {
	role: OrganizationRole;
}
