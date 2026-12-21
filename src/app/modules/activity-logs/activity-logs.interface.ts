import type { Prisma } from "@/generated/prisma/client";
import type {
	ActivityVisibility,
	OrganizationRole,
} from "@/generated/prisma/enums";

export interface IActivityLogUser {
	id: string;
	role: OrganizationRole;
	isSuperAdmin?: boolean;
}

export interface IActivityLogListQuery {
	page: number;
	limit: number;
	projectId?: string;
	entityType?: string;
	action?: string;
	userId?: string;
	visibility?: ActivityVisibility;
	searchTerm?: string;
	startDate?: string;
	endDate?: string;
}

export interface ICreateActivityLogInput {
	organizationId: string;
	projectId?: string | null;
	userId?: string | null;
	action: string;
	entityType: string;
	entityId: string;
	description?: string | null;
	metadata?: Record<string, unknown>;
	visibility?: ActivityVisibility;
	tx?: Prisma.TransactionClient;
}

export interface IUserAuthActivityInput {
	userId: string;
	action: string;
	entityId?: string;
	description: string;
	metadata?: Record<string, unknown>;
}
