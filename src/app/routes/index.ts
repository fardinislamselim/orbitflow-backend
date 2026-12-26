import { Router } from "express";
import { ActivityLogRoutes } from "../modules/activity-logs/activity-logs.route";
import { AdminRoutes } from "../modules/admin/admin.route";
import { AiRoutes } from "../modules/ai/ai.routes";
import { AnalyticsRoutes } from "../modules/analytics/analytics.route";
import { AutomationRoutes } from "../modules/automations/automations.route";
import { AttachmentRoutes } from "../modules/attachments/attachments.route";
import { AuthRoutes } from "../modules/auth/auth.route";
import { ColumnRoutes } from "../modules/columns/column.route";
import { CommentRoutes } from "../modules/comments/comments.route";
import { DeliverableRoutes } from "../modules/deliverables/deliverables.route";
import { InvitationRoutes } from "../modules/invitations/invitations.routes";
import { NotificationRoutes } from "../modules/notifications/notifications.route";
import { OrganizationsRoutes } from "../modules/organizations/organizations.route";
import { PaymentRoutes } from "../modules/payments/payments.route";
import {
  ProjectRoutes,
  TaskDependencyRoutes,
} from "../modules/projects/project.route";
import { TaskRoutes } from "../modules/tasks/tasks.route";
import { TimeEntryRoutes } from "../modules/time-entries/time-entries.route";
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
    path: "/invitations",
    route: InvitationRoutes,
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
    path: "/comments",
    route: CommentRoutes,
  },
  {
    path: "/attachments",
    route: AttachmentRoutes,
  },
  {
    path: "/deliverables",
    route: DeliverableRoutes,
  },
  {
    path: "/activity-logs",
    route: ActivityLogRoutes,
  },
  {
    path: "/notifications",
    route: NotificationRoutes,
  },
  {
    path: "/payments",
    route: PaymentRoutes,
  },
  {
    path: "/admin",
    route: AdminRoutes,
  },
  {
    path: "/analytics",
    route: AnalyticsRoutes,
  },
  {
    path: "/automations",
    route: AutomationRoutes,
  },
  {
    path: "/time-entries",
    route: TimeEntryRoutes,
  },
  {
    path: "/ai",
    route: AiRoutes,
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
