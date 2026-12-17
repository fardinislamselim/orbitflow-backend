import { Router } from "express";
import { OrganizationsRoutes } from "../modules/organizations/organizations.route";
import { WorkspacesRoutes } from "../modules/workspaces/workspaces.route";
import { AuthRoutes } from "../modules/auth/auth.route";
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
	// Future module routes:
	// { path: '/orgs', route: OrgRoutes },
	// { path: '/projects', route: ProjectRoutes },
	// { path: '/tasks', route: TaskRoutes },
	// { path: '/deliverables', route: DeliverableRoutes },
	// { path: '/portal', route: PortalRoutes },
	// { path: '/automations', route: AutomationRoutes },
	// { path: '/analytics', route: AnalyticsRoutes },
];

// Dynamically mount all feature module routers under /api/v1
moduleRoutes.forEach((route) => {
	router.use(route.path, route.route);
});

export default router;
