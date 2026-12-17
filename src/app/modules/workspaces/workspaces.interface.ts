import type { WorkspaceType } from "@/generated/prisma/client";

interface CreateWorkspaceBaseInput {
	name: string;
	slug?: string;
	description?: string | null;
}

export interface CreateInternalWorkspaceInput extends CreateWorkspaceBaseInput {
	type: "INTERNAL";
}

export interface CreateClientWorkspaceInput extends CreateWorkspaceBaseInput {
	type: "CLIENT";
	monthlyRetainerHours: number;
}

export type CreateWorkspaceInput =
	| CreateInternalWorkspaceInput
	| CreateClientWorkspaceInput;

export interface UpdateWorkspaceInput {
	name?: string;
	description?: string | null;
	type?: WorkspaceType;
	monthlyRetainerHours?: number | null;
	isArchived?: boolean;
}

export interface ListWorkspacesQuery {
	type?: WorkspaceType;
	search?: string;
	isArchived?: boolean;
}

export interface WorkspaceParams {
	workspaceId: string;
}

export interface AssignWorkspaceUserInput {
	userId: string;
}

export interface IWorkspaceUser {
	id: string;
	isSuperAdmin: boolean;
	orgRole?: string;
}
