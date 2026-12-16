import type { WorkspaceType } from "../../../generated/prisma/client";

interface CreateWorkspaceBaseInput {
	organizationId: string;
	name: string;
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
	CreateInternalWorkspaceInput | CreateClientWorkspaceInput;

export interface UpdateWorkspaceInput {
	name?: string;
	description?: string | null;
	monthlyRetainerHours?: number;
}

export interface ListWorkspacesQuery {
	organizationId: string;
	type?: WorkspaceType;
}

export interface WorkspaceParams {
	workspaceId: string;
}

export interface AssignWorkspaceUserInput {
	userId: string;
}
