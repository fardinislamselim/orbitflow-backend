import { Router } from "express";
import { AuthRoutes } from "../modules/auth/auth.route";
import { ColumnRoutes } from "../modules/columns/column.route";
import { OrganizationsRoutes } from "../modules/organizations/organizations.route";
import {
	ProjectRoutes,
	TaskDependencyRoutes,
} from "../modules/projects/project.route";
import { TaskRoutes } from "../modules/tasks/tasks.route";
import { WorkspacesRoutes } from "../modules/workspaces/workspaces.route";
import { HealthRoutes } from "./health.route";

interface IModuleRoute {
	path: string;
	route: Router;
}

const router = Router();

const moduleRoutes: IModuleRoute[] = [
	{
		path: "/health",
		route: HealthRoutes,
	},
	{
		path: "/auth",
		route: AuthRoutes,
	},
	{
		path: "/organizations",
		route: OrganizationsRoutes,
	},
	{
		path: "/workspaces",
		route: WorkspacesRoutes,
	},
	{
		path: "/projects",
		route: ProjectRoutes,
	},
	{
		path: "/tasks",
		route: TaskRoutes,
	},
	{
		path: "/",
		route: ColumnRoutes,
	},
	{
		path: "/",
		route: TaskDependencyRoutes,
	},
];

// Dynamically mount all feature module routers under /api/v1
moduleRoutes.forEach((route) => {
	router.use(route.path, route.route);
});

export default router;
