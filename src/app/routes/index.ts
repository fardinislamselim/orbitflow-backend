import { Router } from 'express';
import { HealthRoutes } from './health.route';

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
  // { path: '/auth', route: AuthRoutes },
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
