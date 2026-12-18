import {
	type NextFunction,
	type Request,
	type Response,
	Router,
} from "express";
import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import validateRequest from "@/app/middlewares/validateRequest";
import AppError from "@/app/utils/AppError";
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

// Local testing only, remove before opening the PR
export const mockDevContext = (
	req: Request,
	_res: Response,
	next: NextFunction,
) => {
	const orgReq = req as TOrgRequest;
	// same shape authGuard puts on req.user
	orgReq.user = {
		userId: req.headers["x-test-user-id"] as string,
		email: "",
		name: "",
		role: "USER",
	};
	orgReq.orgRole = ((req.headers["x-test-role"] as string) ||
		"ORG_ADMIN") as OrganizationRole;
	orgReq.organizationId = req.headers["x-organization-id"] as string;
	next();
};

// TODO(sakebul): replace with rbacGuard once Engineer 1's guards are merged
export const allowRoles = (...roles: OrganizationRole[]) => {
	return (req: Request, _res: Response, next: NextFunction) => {
		const { orgRole } = req as TOrgRequest;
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

router.use(mockDevContext);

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

dependencyRouter.use(mockDevContext);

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
