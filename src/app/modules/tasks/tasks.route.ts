import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole } from "@/generated/prisma/enums";
import { TaskController } from "./tasks.controller";
import { tasksValidations } from "./tasks.validation";

const TASK_WRITE_ROLES: OrganizationRole[] = [
	OrganizationRole.ORG_ADMIN,
	OrganizationRole.PROJECT_MANAGER,
];
const TASK_MEMBER_MOVE_ROLES: OrganizationRole[] = [
	OrganizationRole.ORG_ADMIN,
	OrganizationRole.PROJECT_MANAGER,
	OrganizationRole.TEAM_MEMBER,
];

const router = Router();

router.use(authGuard(), tenantGuard);

router.post(
	"/",
	rbacGuard(...TASK_WRITE_ROLES),
	validateRequest(tasksValidations.CreateTaskValidationZodSchema),
	TaskController.createTask,
);

router.get(
	"/",
	validateRequest(tasksValidations.TaskListValidationZodSchema),
	TaskController.getTasks,
);

router.patch(
	"/:taskId/move",
	rbacGuard(...TASK_MEMBER_MOVE_ROLES),
	validateRequest(tasksValidations.MoveTaskValidationZodSchema),
	TaskController.moveTask,
);

router.post(
	"/:taskId/subtasks",
	rbacGuard(...TASK_WRITE_ROLES),
	validateRequest(tasksValidations.CreateSubtaskValidationZodSchema),
	TaskController.createSubtask,
);

router.patch(
	"/:taskId/subtasks/:subtaskId/toggle",
	rbacGuard(...TASK_WRITE_ROLES),
	validateRequest(tasksValidations.SubtaskIdValidationZodSchema),
	TaskController.toggleSubtask,
);

router.patch(
	"/:taskId/subtasks/:subtaskId",
	rbacGuard(...TASK_WRITE_ROLES),
	validateRequest(tasksValidations.UpdateSubtaskValidationZodSchema),
	TaskController.updateSubtask,
);

router.delete(
	"/:taskId/subtasks/:subtaskId",
	rbacGuard(...TASK_WRITE_ROLES),
	validateRequest(tasksValidations.SubtaskIdValidationZodSchema),
	TaskController.deleteSubtask,
);

router.get(
	"/:taskId",
	validateRequest(tasksValidations.TaskIdValidationZodSchema),
	TaskController.getTaskById,
);

router.patch(
	"/:taskId",
	rbacGuard(...TASK_WRITE_ROLES),
	validateRequest(tasksValidations.UpdateTaskValidationZodSchema),
	TaskController.updateTask,
);

router.delete(
	"/:taskId",
	rbacGuard(...TASK_WRITE_ROLES),
	validateRequest(tasksValidations.TaskIdValidationZodSchema),
	TaskController.deleteTask,
);

export const TaskRoutes = router;
