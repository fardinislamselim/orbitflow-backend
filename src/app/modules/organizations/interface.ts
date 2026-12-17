import type { OrganizationRole } from "../../../generated/prisma/client";

export interface CreateOrganizationInput {
	name: string;
	logo?: string | null;
	description?: string | null;
}

export interface UpdateOrganizationInput {
	name?: string;
	logo?: string | null;
	description?: string | null;
}

export interface OrganizationParams {
	organizationId: string;
}

export interface OrganizationMemberParams extends OrganizationParams {
	userId: string;
}

export interface UpdateOrganizationMemberRoleInput {
	role: OrganizationRole;
}
