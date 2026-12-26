import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole } from "@/generated/prisma/enums";
import { ProjectController } from "./project.controller";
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

const MANAGER_ROLES: OrganizationRole[] = [
	OrganizationRole.ORG_ADMIN,
	OrganizationRole.PROJECT_MANAGER,
];

const router = Router();

router.use(authGuard(), tenantGuard);

router.post(
	"/",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(CreateProjectValidationZodSchema),
	ProjectController.createProject,
);

router.get(
	"/",
	validateRequest(ProjectListValidationZodSchema),
	ProjectController.getProjects,
);

router.get(
	"/:projectId/timeline",
	validateRequest(ProjectIdValidationZodSchema),
	ProjectController.getProjectTimeline,
);

router.get(
	"/:projectId/gantt",
	validateRequest(ProjectIdValidationZodSchema),
	ProjectController.getProjectTimeline,
);

router.get(
	"/:projectId/members",
	validateRequest(ProjectIdValidationZodSchema),
	ProjectController.getProjectMembers,
);

router.post(
	"/:projectId/members",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(AddProjectMemberValidationZodSchema),
	ProjectController.addProjectMember,
);

router.patch(
	"/:projectId/members/:memberId",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(UpdateProjectMemberValidationZodSchema),
	ProjectController.updateProjectMember,
);

router.delete(
	"/:projectId/members/:memberId",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(ProjectMemberIdValidationZodSchema),
	ProjectController.removeProjectMember,
);

router.get(
	"/:projectId",
	validateRequest(ProjectIdValidationZodSchema),
	ProjectController.getProjectById,
);

router.patch(
	"/:projectId",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(UpdateProjectValidationZodSchema),
	ProjectController.updateProject,
);

// archives, the project row is kept
router.delete(
	"/:projectId",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(ProjectIdValidationZodSchema),
	ProjectController.archiveProject,
);

// Task dependencies, mounted at the org level:
// POST /tasks/:taskId/dependencies and DELETE /dependencies/:dependencyId
const dependencyRouter = Router();

dependencyRouter.post(
	"/tasks/:taskId/dependencies",
	authGuard(),
	tenantGuard,
	rbacGuard(...MANAGER_ROLES),
	validateRequest(AddTaskDependencyValidationZodSchema),
	ProjectController.addTaskDependency,
);

dependencyRouter.delete(
	"/dependencies/:dependencyId",
	authGuard(),
	tenantGuard,
	rbacGuard(...MANAGER_ROLES),
	validateRequest(TaskDependencyIdValidationZodSchema),
	ProjectController.removeTaskDependency,
);

export const ProjectRoutes = router;
export const TaskDependencyRoutes = dependencyRouter;
