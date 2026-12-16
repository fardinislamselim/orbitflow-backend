import { Router } from 'express';
import { HealthRoutes } from './health.route';
import { AuthRoutes } from '../modules/auth/auth.route';

interface IModuleRoute {
  path: string;
  route: Router;
}

const router = Router();

const moduleRoutes: IModuleRoute[] = [
  {
    path: '/health',
    route: HealthRoutes,
  },
  // Future module routes:
  { path: '/auth', route: AuthRoutes },
  // { path: '/orgs', route: OrgRoutes },
  // { path: '/workspaces', route: WorkspaceRoutes },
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
