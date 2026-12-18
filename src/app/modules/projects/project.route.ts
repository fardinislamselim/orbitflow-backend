import {
	type NextFunction,
	type Request,
	type Response,
	Router,
} from "express";
import httpStatus from "http-status";
import { z } from "zod";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { authGuard } from "@/app/middlewares/authGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import AppError from "@/app/utils/AppError";
import catchAsync from "@/app/utils/catchAsync";
import type { OrganizationRole } from "@/generated/prisma/enums";
import { ProjectController } from "./project.controller";
import type { TOrgRequest } from "./project.interface";
import {
	AddProjectMemberValidationZodSchema,
	AddTaskDependencyValidationZodSchema,
	CreateProjectValidationZodSchema,
	ProjectIdValidationZodSchema,
	ProjectListValidationZodSchema,
	ProjectMemberIdValidationZodSchema,
	TaskDependencyIdValidationZodSchema,
	UpdateProjectMemberValidationZodSchema,
	UpdateProjectValidationZodSchema,
} from "./project.validation";

// ORG_MEMBER is the plain team seat added with the organizations module
export const TEAM_ROLES: OrganizationRole[] = [
	"ORG_ADMIN",
	"ORG_MEMBER",
	"PROJECT_MANAGER",
	"TEAM_MEMBER",
];
export const MANAGER_ROLES: OrganizationRole[] = [
	"ORG_ADMIN",
	"PROJECT_MANAGER",
];

const orgIdHeader = z.uuid();

// Reads the active org from the x-organization-id header and checks the caller is an active member.
// Runs after authGuard, so req.user is already set.
// TODO(sakebul): swap orgAccess and allowRoles for the shared tenant and role guards once they are on developer
export const orgAccess = catchAsync(
	async (req: Request, _res: Response, next: NextFunction) => {
		const orgReq = req as TOrgRequest;
		const parsed = orgIdHeader.safeParse(req.headers["x-organization-id"]);
		if (!parsed.success) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				MESSAGES.COMMON.VALIDATION_FAILED,
				ERROR_CODES.VALIDATION_ERROR,
				[
					{
						field: "x-organization-id",
						issue: "send the active organization id",
					},
				],
			);
		}
		orgReq.organizationId = parsed.data;

		// a super admin can open any org without being a member
		if (orgReq.user.role === "SUPER_ADMIN") return next();

		const membership = await prisma.organizationMember.findUnique({
			where: {
				organizationId_userId: {
					organizationId: parsed.data,
					userId: orgReq.user.userId,
				},
			},
			select: { role: true, status: true },
		});
		if (membership?.status !== "ACTIVE") {
			throw new AppError(
				httpStatus.FORBIDDEN,
				MESSAGES.ORG.TENANT_ACCESS_DENIED,
				ERROR_CODES.TENANT_ACCESS_DENIED,
			);
		}

		orgReq.orgRole = membership.role;
		next();
	},
);

// a super admin passes every role check
export const allowRoles = (...roles: OrganizationRole[]) => {
	return (req: Request, _res: Response, next: NextFunction) => {
		const { user, orgRole } = req as TOrgRequest;
		if (user.role === "SUPER_ADMIN") return next();
		if (!orgRole || !roles.includes(orgRole)) {
			return next(
				new AppError(
					httpStatus.FORBIDDEN,
					MESSAGES.COMMON.FORBIDDEN,
					ERROR_CODES.FORBIDDEN,
				),
			);
		}
		next();
	};
};

const router = Router();

router.use(authGuard(), orgAccess);

router.post(
	"/",
	allowRoles(...MANAGER_ROLES),
	validateRequest(CreateProjectValidationZodSchema),
	ProjectController.createProject,
);

router.get(
	"/",
	allowRoles(...TEAM_ROLES),
	validateRequest(ProjectListValidationZodSchema),
	ProjectController.getProjects,
);

router.get(
	"/:projectId",
	allowRoles(...TEAM_ROLES),
	validateRequest(ProjectIdValidationZodSchema),
	ProjectController.getProjectById,
);

router.patch(
	"/:projectId",
	allowRoles(...MANAGER_ROLES),
	validateRequest(UpdateProjectValidationZodSchema),
	ProjectController.updateProject,
);

// archives, the project row is kept
router.delete(
	"/:projectId",
	allowRoles(...MANAGER_ROLES),
	validateRequest(ProjectIdValidationZodSchema),
	ProjectController.archiveProject,
);

router.get(
	"/:projectId/timeline",
	allowRoles(...TEAM_ROLES),
	validateRequest(ProjectIdValidationZodSchema),
	ProjectController.getProjectTimeline,
);

// same data as /timeline, under the name the API doc uses for the Gantt chart
router.get(
	"/:projectId/gantt",
	allowRoles(...TEAM_ROLES),
	validateRequest(ProjectIdValidationZodSchema),
	ProjectController.getProjectTimeline,
);

// Project members
router.get(
	"/:projectId/members",
	allowRoles(...TEAM_ROLES),
	validateRequest(ProjectIdValidationZodSchema),
	ProjectController.getProjectMembers,
);

router.post(
	"/:projectId/members",
	allowRoles(...MANAGER_ROLES),
	validateRequest(AddProjectMemberValidationZodSchema),
	ProjectController.addProjectMember,
);

router.patch(
	"/:projectId/members/:memberId",
	allowRoles(...MANAGER_ROLES),
	validateRequest(UpdateProjectMemberValidationZodSchema),
	ProjectController.updateProjectMember,
);

router.delete(
	"/:projectId/members/:memberId",
	allowRoles(...MANAGER_ROLES),
	validateRequest(ProjectMemberIdValidationZodSchema),
	ProjectController.removeProjectMember,
);

// Task dependencies, mounted at the org level so the paths match the API doc:
// POST /tasks/:taskId/dependencies and DELETE /dependencies/:dependencyId
const dependencyRouter = Router();

dependencyRouter.use(authGuard(), orgAccess);

dependencyRouter.post(
	"/tasks/:taskId/dependencies",
	allowRoles(...MANAGER_ROLES),
	validateRequest(AddTaskDependencyValidationZodSchema),
	ProjectController.addTaskDependency,
);

dependencyRouter.delete(
	"/dependencies/:dependencyId",
	allowRoles(...MANAGER_ROLES),
	validateRequest(TaskDependencyIdValidationZodSchema),
	ProjectController.removeTaskDependency,
);

export const ProjectRoutes = router;
export const TaskDependencyRoutes = dependencyRouter;
