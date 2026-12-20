import { Router } from "express";
import { AuthRoutes } from "../module/auth/auth.route";
import { OrganizationsRoutes } from "../module/organizations/organizations.route";
import { WorkspacesRoutes } from "../module/workspaces/workspaces.route";
import { HealthRoutes } from "./health.route";

interface IModuleRoute {
	path: string;
	route: Router;
}

const router = Router();

const moduleRoutes: IModuleRoute[] = [
	{
		path: "/auth",
		route: AuthRoutes,
	},
	{
		path: "/health",
		route: HealthRoutes,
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
	// { path: '/workspaces', route: WorkspaceRoutes },
	// { path: '/projects', route: ProjectRoutes },
	// { path: '/tasks', route: TaskRoutes },
	// { path: '/deliverables', route: DeliverableRoutes },
	// { path: '/portal', route: PortalRoutes },
	// { path: '/automations', route: AutomationRoutes },
	// { path: '/analytics', route: AnalyticsRoutes },
];

moduleRoutes.forEach((route) => {
	router.use(route.path, route.route);
});

export default router;
