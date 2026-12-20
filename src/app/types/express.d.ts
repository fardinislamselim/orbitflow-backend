import type { OrganizationRole, PlatformRole } from "@/generated/prisma/enums";

export interface IRequestUser {
	id: string;
	userId: string;
	email: string;
	name: string;
	role: PlatformRole;
}

declare global {
	namespace Express {
		interface Request {
			user?: IRequestUser;
			organizationId?: string;
			orgRole?: OrganizationRole;
		}
	}
}
