import "dotenv/config";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  ActivityVisibility,
  ApprovalStatus,
  AuthProvider,
  CommentVisibility,
  DeliverableStatus,
  DependencyType,
  InvitationStatus,
  InvitationType,
  MemberStatus,
  OrganizationRole,
  PlanTier,
  PlatformRole,
  PrismaClient,
  ProjectRole,
  ProjectStatus,
  SubscriptionStatus,
  TaskPriority,
  TaskStatus,
  WorkspaceType,
} from "../src/generated/prisma/client";

const connectionString =
  process.env.DIRECT_URL ||
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "Missing database connection string: set DIRECT_URL, DATABASE_URL_UNPOOLED, or DATABASE_URL.",
  );
}

const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const DEMO_PASSWORD = "Password123!";

// Deterministic UUIDs for idempotent upserts
const IDS = {
  users: {
    superAdmin: "10000000-0000-4000-8000-000000000001",
    orgOwner: "10000000-0000-4000-8000-000000000002",
    pm: "10000000-0000-4000-8000-000000000003",
    teamMember: "10000000-0000-4000-8000-000000000004",
    orgMember: "10000000-0000-4000-8000-000000000005",
    clientApprover: "10000000-0000-4000-8000-000000000006",
    clientViewer: "10000000-0000-4000-8000-000000000007",
    acmeAdmin: "10000000-0000-4000-8000-000000000008",
    acmeMember: "10000000-0000-4000-8000-000000000009",
  },
  orgs: {
    primary: "20000000-0000-4000-8000-000000000001",
    secondary: "20000000-0000-4000-8000-000000000002",
  },
  workspaces: {
    internal: "30000000-0000-4000-8000-000000000001",
    client: "30000000-0000-4000-8000-000000000002",
    acmeInternal: "30000000-0000-4000-8000-000000000003",
  },
  projects: {
    platformV2: "40000000-0000-4000-8000-000000000001",
    brandPortal: "40000000-0000-4000-8000-000000000002",
    acmeMobile: "40000000-0000-4000-8000-000000000003",
  },
  tasks: {
    t1: "50000000-0000-4000-8000-000000000001",
    t2: "50000000-0000-4000-8000-000000000002",
    t3: "50000000-0000-4000-8000-000000000003",
    t4: "50000000-0000-4000-8000-000000000004",
    t5: "50000000-0000-4000-8000-000000000005",
    t6: "50000000-0000-4000-8000-000000000006",
    t7: "50000000-0000-4000-8000-000000000007",
    t8: "50000000-0000-4000-8000-000000000008",
    t9: "50000000-0000-4000-8000-000000000009",
    acmeT1: "50000000-0000-4000-8000-000000000010",
  },
  subtasks: {
    s1: "51000000-0000-4000-8000-000000000001",
    s2: "51000000-0000-4000-8000-000000000002",
    s3: "51000000-0000-4000-8000-000000000003",
    s4: "51000000-0000-4000-8000-000000000004",
    s5: "51000000-0000-4000-8000-000000000005",
  },
  deliverables: {
    d1: "60000000-0000-4000-8000-000000000001",
    d2: "60000000-0000-4000-8000-000000000002",
    d3: "60000000-0000-4000-8000-000000000003",
  },
  versions: {
    v1: "61000000-0000-4000-8000-000000000001",
    v2: "61000000-0000-4000-8000-000000000002",
    v3: "61000000-0000-4000-8000-000000000003",
    v4: "61000000-0000-4000-8000-000000000004",
  },
  comments: {
    c1: "70000000-0000-4000-8000-000000000001",
    c2: "70000000-0000-4000-8000-000000000002",
    c3: "70000000-0000-4000-8000-000000000003",
    c4: "70000000-0000-4000-8000-000000000004",
  },
  attachments: {
    a1: "71000000-0000-4000-8000-000000000001",
    a2: "71000000-0000-4000-8000-000000000002",
  },
  clientUpdates: {
    u1: "72000000-0000-4000-8000-000000000001",
    u2: "72000000-0000-4000-8000-000000000002",
  },
  timeEntries: {
    te1: "80000000-0000-4000-8000-000000000001",
    te2: "80000000-0000-4000-8000-000000000002",
    te3: "80000000-0000-4000-8000-000000000003",
    te4: "80000000-0000-4000-8000-000000000004",
    te5: "80000000-0000-4000-8000-000000000005",
  },
  automations: {
    r1: "81000000-0000-4000-8000-000000000001",
    r2: "81000000-0000-4000-8000-000000000002",
    run1: "82000000-0000-4000-8000-000000000001",
  },
  notifications: {
    n1: "90000000-0000-4000-8000-000000000001",
    n2: "90000000-0000-4000-8000-000000000002",
    n3: "90000000-0000-4000-8000-000000000003",
    n4: "90000000-0000-4000-8000-000000000004",
  },
  activityLogs: {
    al1: "91000000-0000-4000-8000-000000000001",
    al2: "91000000-0000-4000-8000-000000000002",
    al3: "91000000-0000-4000-8000-000000000003",
  },
  invitations: {
    inv1: "92000000-0000-4000-8000-000000000001",
  },
};

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

async function main() {
  const hashedPassword = await bcrypt.hash(DEMO_PASSWORD, 10);

  const usersSeed = [
    {
      id: IDS.users.superAdmin,
      name: "Aria Vance",
      email: "superadmin@orbitflow.dev",
      role: PlatformRole.SUPER_ADMIN,
      orgRole: "ORG_ADMIN (Primary) + SUPER_ADMIN",
    },
    {
      id: IDS.users.orgOwner,
      name: "Liam Mercer",
      email: "owner@orbitflow.dev",
      role: PlatformRole.USER,
      orgRole: "ORG_ADMIN (Primary Org Creator)",
    },
    {
      id: IDS.users.pm,
      name: "Elena Rostova",
      email: "pm@orbitflow.dev",
      role: PlatformRole.USER,
      orgRole: "PROJECT_MANAGER (Primary)",
    },
    {
      id: IDS.users.teamMember,
      name: "Noah Chen",
      email: "member@orbitflow.dev",
      role: PlatformRole.USER,
      orgRole: "TEAM_MEMBER (Primary)",
    },
    {
      id: IDS.users.orgMember,
      name: "Maya Lin",
      email: "orgmember@orbitflow.dev",
      role: PlatformRole.USER,
      orgRole: "ORG_MEMBER (Primary)",
    },
    {
      id: IDS.users.clientApprover,
      name: "Marcus Sterling",
      email: "client.approver@orbitflow.dev",
      role: PlatformRole.USER,
      orgRole: "CLIENT_APPROVER (Primary)",
    },
    {
      id: IDS.users.clientViewer,
      name: "Chloe Bennett",
      email: "client.viewer@orbitflow.dev",
      role: PlatformRole.USER,
      orgRole: "CLIENT_VIEWER (Primary)",
    },
    {
      id: IDS.users.acmeAdmin,
      name: "Ethan Brooks",
      email: "acme.admin@orbitflow.dev",
      role: PlatformRole.USER,
      orgRole: "ORG_ADMIN (Secondary: Acme Digital)",
    },
    {
      id: IDS.users.acmeMember,
      name: "Sofia Patel",
      email: "acme.member@orbitflow.dev",
      role: PlatformRole.USER,
      orgRole: "TEAM_MEMBER (Secondary: Acme Digital)",
    },
  ];

  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;

  await prisma.$transaction(
    async (tx) => {
      // Bypass PostgreSQL RLS policies for multi-tenant seeding
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.bypass_rls', 'true', true)",
      );

    // 1. Users & AuthAccounts
    for (const u of usersSeed) {
      await tx.user.upsert({
        where: { email: u.email },
        update: {
          name: u.name,
          password: hashedPassword,
          emailVerified: true,
          role: u.role,
        },
        create: {
          id: u.id,
          name: u.name,
          email: u.email,
          password: hashedPassword,
          emailVerified: true,
          role: u.role,
        },
      });

      await tx.authAccount.upsert({
        where: {
          auth_accounts_provider_account_unique: {
            provider: AuthProvider.CREDENTIALS,
            providerAccountId: u.email,
          },
        },
        update: {},
        create: {
          userId: u.id,
          provider: AuthProvider.CREDENTIALS,
          providerAccountId: u.email,
        },
      });
    }

    // 2. Organizations
    await tx.organization.upsert({
      where: { slug: "orbitflow-studio" },
      update: {
        name: "OrbitFlow Studio",
        description: "Primary multi-tenant product & client agency workspace.",
      },
      create: {
        id: IDS.orgs.primary,
        name: "OrbitFlow Studio",
        slug: "orbitflow-studio",
        description: "Primary multi-tenant product & client agency workspace.",
        createdBy: IDS.users.orgOwner,
      },
    });

    await tx.organization.upsert({
      where: { slug: "acme-digital" },
      update: {
        name: "Acme Digital",
        description: "Secondary tenant organization for isolation & RBAC checks.",
      },
      create: {
        id: IDS.orgs.secondary,
        name: "Acme Digital",
        slug: "acme-digital",
        description: "Secondary tenant organization for isolation & RBAC checks.",
        createdBy: IDS.users.acmeAdmin,
      },
    });

    // 3. Subscriptions
    await tx.subscription.upsert({
      where: { organizationId: IDS.orgs.primary },
      update: {
        plan: PlanTier.PRO,
        status: SubscriptionStatus.ACTIVE,
        memberLimit: 50,
        storageLimitMb: 50000,
        aiTokenLimit: 2000000,
        currentPeriodStart: daysFromNow(-10),
        currentPeriodEnd: daysFromNow(20),
      },
      create: {
        organizationId: IDS.orgs.primary,
        plan: PlanTier.PRO,
        status: SubscriptionStatus.ACTIVE,
        stripeCustomerId: "cus_demo_orbitflow_pro",
        stripeSubscriptionId: "sub_demo_orbitflow_pro",
        memberLimit: 50,
        storageLimitMb: 50000,
        aiTokenLimit: 2000000,
        currentPeriodStart: daysFromNow(-10),
        currentPeriodEnd: daysFromNow(20),
      },
    });

    await tx.subscription.upsert({
      where: { organizationId: IDS.orgs.secondary },
      update: {
        plan: PlanTier.FREE,
        status: SubscriptionStatus.ACTIVE,
        memberLimit: 5,
        storageLimitMb: 500,
        aiTokenLimit: 100000,
      },
      create: {
        organizationId: IDS.orgs.secondary,
        plan: PlanTier.FREE,
        status: SubscriptionStatus.ACTIVE,
        memberLimit: 5,
        storageLimitMb: 500,
        aiTokenLimit: 100000,
      },
    });

    // 4. Organization Members
    const orgMembers: Array<{
      organizationId: string;
      userId: string;
      role: OrganizationRole;
    }> = [
      {
        organizationId: IDS.orgs.primary,
        userId: IDS.users.superAdmin,
        role: OrganizationRole.ORG_ADMIN,
      },
      {
        organizationId: IDS.orgs.primary,
        userId: IDS.users.orgOwner,
        role: OrganizationRole.ORG_ADMIN,
      },
      {
        organizationId: IDS.orgs.primary,
        userId: IDS.users.pm,
        role: OrganizationRole.PROJECT_MANAGER,
      },
      {
        organizationId: IDS.orgs.primary,
        userId: IDS.users.teamMember,
        role: OrganizationRole.TEAM_MEMBER,
      },
      {
        organizationId: IDS.orgs.primary,
        userId: IDS.users.orgMember,
        role: OrganizationRole.ORG_MEMBER,
      },
      {
        organizationId: IDS.orgs.primary,
        userId: IDS.users.clientApprover,
        role: OrganizationRole.CLIENT_APPROVER,
      },
      {
        organizationId: IDS.orgs.primary,
        userId: IDS.users.clientViewer,
        role: OrganizationRole.CLIENT_VIEWER,
      },
      {
        organizationId: IDS.orgs.secondary,
        userId: IDS.users.acmeAdmin,
        role: OrganizationRole.ORG_ADMIN,
      },
      {
        organizationId: IDS.orgs.secondary,
        userId: IDS.users.acmeMember,
        role: OrganizationRole.TEAM_MEMBER,
      },
    ];

    for (const m of orgMembers) {
      await tx.organizationMember.upsert({
        where: {
          organizationId_userId: {
            organizationId: m.organizationId,
            userId: m.userId,
          },
        },
        update: { role: m.role, status: MemberStatus.ACTIVE },
        create: {
          organizationId: m.organizationId,
          userId: m.userId,
          role: m.role,
          status: MemberStatus.ACTIVE,
        },
      });
    }

    // 5. Workspaces
    await tx.workspace.upsert({
      where: {
        organizationId_slug: {
          organizationId: IDS.orgs.primary,
          slug: "core-engineering",
        },
      },
      update: { name: "Core Engineering", type: WorkspaceType.INTERNAL },
      create: {
        id: IDS.workspaces.internal,
        organizationId: IDS.orgs.primary,
        name: "Core Engineering",
        slug: "core-engineering",
        type: WorkspaceType.INTERNAL,
        description: "Internal product engineering and architecture sprints.",
        monthlyRetainerHours: 160,
      },
    });

    await tx.workspace.upsert({
      where: {
        organizationId_slug: {
          organizationId: IDS.orgs.primary,
          slug: "sterling-client-portal",
        },
      },
      update: { name: "Sterling Client Portal", type: WorkspaceType.CLIENT },
      create: {
        id: IDS.workspaces.client,
        organizationId: IDS.orgs.primary,
        name: "Sterling Client Portal",
        slug: "sterling-client-portal",
        type: WorkspaceType.CLIENT,
        description: "Client-facing deliverables, milestones, and approvals.",
        monthlyRetainerHours: 80,
      },
    });

    await tx.workspace.upsert({
      where: {
        organizationId_slug: {
          organizationId: IDS.orgs.secondary,
          slug: "acme-labs",
        },
      },
      update: { name: "Acme Labs", type: WorkspaceType.INTERNAL },
      create: {
        id: IDS.workspaces.acmeInternal,
        organizationId: IDS.orgs.secondary,
        name: "Acme Labs",
        slug: "acme-labs",
        type: WorkspaceType.INTERNAL,
        description: "Acme Digital internal workspace.",
      },
    });

    // Workspace Members
    const wsMembers = [
      {
        workspaceId: IDS.workspaces.internal,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.orgOwner,
      },
      {
        workspaceId: IDS.workspaces.internal,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.pm,
      },
      {
        workspaceId: IDS.workspaces.internal,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.teamMember,
      },
      {
        workspaceId: IDS.workspaces.internal,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.orgMember,
      },
      {
        workspaceId: IDS.workspaces.client,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.orgOwner,
      },
      {
        workspaceId: IDS.workspaces.client,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.pm,
      },
      {
        workspaceId: IDS.workspaces.client,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.teamMember,
      },
      {
        workspaceId: IDS.workspaces.client,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.clientApprover,
      },
      {
        workspaceId: IDS.workspaces.client,
        organizationId: IDS.workspaces.client ? IDS.orgs.primary : IDS.orgs.primary,
        userId: IDS.users.clientViewer,
      },
      {
        workspaceId: IDS.workspaces.acmeInternal,
        organizationId: IDS.orgs.secondary,
        userId: IDS.users.acmeAdmin,
      },
      {
        workspaceId: IDS.workspaces.acmeInternal,
        organizationId: IDS.orgs.secondary,
        userId: IDS.users.acmeMember,
      },
    ];

    for (const wm of wsMembers) {
      await tx.workspaceMember.upsert({
        where: {
          workspaceId_userId: {
            workspaceId: wm.workspaceId,
            userId: wm.userId,
          },
        },
        update: {},
        create: wm,
      });
    }

    // 6. Projects & Project Members
    await tx.project.upsert({
      where: { id: IDS.projects.platformV2 },
      update: { name: "OrbitFlow Platform v2.0", status: ProjectStatus.ACTIVE },
      create: {
        id: IDS.projects.platformV2,
        organizationId: IDS.orgs.primary,
        workspaceId: IDS.workspaces.internal,
        name: "OrbitFlow Platform v2.0",
        description:
          "Core SaaS platform upgrade with AI task decomposition, live Socket.IO rooms, and capacity analytics.",
        status: ProjectStatus.ACTIVE,
        startDate: daysFromNow(-21),
        dueDate: daysFromNow(30),
        createdBy: IDS.users.pm,
      },
    });

    await tx.project.upsert({
      where: { id: IDS.projects.brandPortal },
      update: { name: "Sterling Brand & Portal Redesign", status: ProjectStatus.ACTIVE },
      create: {
        id: IDS.projects.brandPortal,
        organizationId: IDS.orgs.primary,
        workspaceId: IDS.workspaces.client,
        name: "Sterling Brand & Portal Redesign",
        description:
          "Client-visible design system, marketing site refresh, and deliverable approval portal.",
        status: ProjectStatus.ACTIVE,
        startDate: daysFromNow(-14),
        dueDate: daysFromNow(21),
        createdBy: IDS.users.pm,
      },
    });

    await tx.project.upsert({
      where: { id: IDS.projects.acmeMobile },
      update: { name: "Acme Mobile Companion", status: ProjectStatus.PLANNING },
      create: {
        id: IDS.projects.acmeMobile,
        organizationId: IDS.orgs.secondary,
        workspaceId: IDS.workspaces.acmeInternal,
        name: "Acme Mobile Companion",
        description: "Isolated secondary-org project for multi-tenant verification.",
        status: ProjectStatus.PLANNING,
        startDate: daysFromNow(-5),
        dueDate: daysFromNow(45),
        createdBy: IDS.users.acmeAdmin,
      },
    });

    const projectMembers: Array<{
      projectId: string;
      userId: string;
      role: ProjectRole;
    }> = [
      {
        projectId: IDS.projects.platformV2,
        userId: IDS.users.orgOwner,
        role: ProjectRole.PROJECT_MANAGER,
      },
      {
        projectId: IDS.projects.platformV2,
        userId: IDS.users.pm,
        role: ProjectRole.PROJECT_MANAGER,
      },
      {
        projectId: IDS.projects.platformV2,
        userId: IDS.users.teamMember,
        role: ProjectRole.MEMBER,
      },
      {
        projectId: IDS.projects.platformV2,
        userId: IDS.users.orgMember,
        role: ProjectRole.MEMBER,
      },
      {
        projectId: IDS.projects.brandPortal,
        userId: IDS.users.pm,
        role: ProjectRole.PROJECT_MANAGER,
      },
      {
        projectId: IDS.projects.brandPortal,
        userId: IDS.users.teamMember,
        role: ProjectRole.MEMBER,
      },
      {
        projectId: IDS.projects.brandPortal,
        userId: IDS.users.clientApprover,
        role: ProjectRole.CLIENT_APPROVER,
      },
      {
        projectId: IDS.projects.brandPortal,
        userId: IDS.users.clientViewer,
        role: ProjectRole.CLIENT_VIEWER,
      },
      {
        projectId: IDS.projects.acmeMobile,
        userId: IDS.users.acmeAdmin,
        role: ProjectRole.PROJECT_MANAGER,
      },
      {
        projectId: IDS.projects.acmeMobile,
        userId: IDS.users.acmeMember,
        role: ProjectRole.MEMBER,
      },
    ];

    for (const pm of projectMembers) {
      await tx.projectMember.upsert({
        where: {
          project_members_project_user_unique: {
            projectId: pm.projectId,
            userId: pm.userId,
          },
        },
        update: { role: pm.role },
        create: pm,
      });
    }

    // 7. Labels
    const labelBackend = await tx.label.upsert({
      where: {
        labels_org_name_unique: {
          organizationId: IDS.orgs.primary,
          name: "Backend",
        },
      },
      update: { color: "#6366f1" },
      create: {
        organizationId: IDS.orgs.primary,
        name: "Backend",
        color: "#6366f1",
      },
    });

    const labelFrontend = await tx.label.upsert({
      where: {
        labels_org_name_unique: {
          organizationId: IDS.orgs.primary,
          name: "Frontend",
        },
      },
      update: { color: "#10b981" },
      create: {
        organizationId: IDS.orgs.primary,
        name: "Frontend",
        color: "#10b981",
      },
    });

    const labelClient = await tx.label.upsert({
      where: {
        labels_org_name_unique: {
          organizationId: IDS.orgs.primary,
          name: "Client Review",
        },
      },
      update: { color: "#f59e0b" },
      create: {
        organizationId: IDS.orgs.primary,
        name: "Client Review",
        color: "#f59e0b",
      },
    });

    // 8. Tasks across all Kanban statuses (including overdue & upcoming)
    const tasksSeed = [
      {
        id: IDS.tasks.t1,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        title: "Harden PostgreSQL RLS session context",
        description:
          "Ensure tenant-scoped queries validate app.current_org_id cleanly across background workers.",
        status: TaskStatus.DONE,
        priority: TaskPriority.HIGH,
        assigneeId: IDS.users.teamMember,
        createdBy: IDS.users.pm,
        startDate: daysFromNow(-18),
        dueDate: daysFromNow(-5),
        completedAt: daysFromNow(-6),
        position: 0,
      },
      {
        id: IDS.tasks.t2,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        title: "Implement Stripe subscription webhook sync",
        description:
          "Verify Stripe webhook signatures and update organization plan limits on checkout completion.",
        status: TaskStatus.INTERNAL_REVIEW,
        priority: TaskPriority.URGENT,
        assigneeId: IDS.users.teamMember,
        createdBy: IDS.users.orgOwner,
        startDate: daysFromNow(-10),
        dueDate: daysFromNow(-2), // Overdue task
        completedAt: null,
        position: 0,
      },
      {
        id: IDS.tasks.t3,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        title: "Build Kanban drag-and-drop optimistic locking",
        description:
          "Detect version conflicts when two teammates move the same task simultaneously.",
        status: TaskStatus.IN_PROGRESS,
        priority: TaskPriority.HIGH,
        assigneeId: IDS.users.teamMember,
        createdBy: IDS.users.pm,
        startDate: daysFromNow(-6),
        dueDate: daysFromNow(3),
        completedAt: null,
        position: 0,
      },
      {
        id: IDS.tasks.t4,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        title: "Add Team Capacity weekly utilization chart",
        description:
          "Aggregate billable vs non-billable time entries per member for the capacity dashboard.",
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        assigneeId: IDS.users.orgMember,
        createdBy: IDS.users.pm,
        startDate: daysFromNow(0),
        dueDate: daysFromNow(7),
        completedAt: null,
        position: 0,
      },
      {
        id: IDS.tasks.t5,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        title: "Benchmark Redis cache TTL for AI task drafts",
        description:
          "Measure token savings and cache hit rates for 15-minute SHA-256 brief caches.",
        status: TaskStatus.BACKLOG,
        priority: TaskPriority.LOW,
        assigneeId: IDS.users.pm,
        createdBy: IDS.users.orgOwner,
        startDate: daysFromNow(2),
        dueDate: daysFromNow(14),
        completedAt: null,
        position: 0,
      },
      {
        id: IDS.tasks.t6,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        title: "Design interactive brand guidelines PDF",
        description:
          "Prepare typography, color tokens, and dark mode contrast specs for Sterling review.",
        status: TaskStatus.CLIENT_REVIEW,
        priority: TaskPriority.HIGH,
        assigneeId: IDS.users.teamMember,
        createdBy: IDS.users.pm,
        startDate: daysFromNow(-12),
        dueDate: daysFromNow(-1), // Overdue task
        completedAt: null,
        position: 0,
      },
      {
        id: IDS.tasks.t7,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        title: "Refine client portal approval notification emails",
        description:
          "Include direct deliverable version links and feedback summary in client notifications.",
        status: TaskStatus.IN_PROGRESS,
        priority: TaskPriority.MEDIUM,
        assigneeId: IDS.users.orgMember,
        createdBy: IDS.users.pm,
        startDate: daysFromNow(-3),
        dueDate: daysFromNow(5),
        completedAt: null,
        position: 1,
      },
      {
        id: IDS.tasks.t8,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        title: "QA responsive header and mobile navigation",
        description:
          "Verify tablet and mobile breakpoint spacing across portal and deliverables pages.",
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        assigneeId: IDS.users.teamMember,
        createdBy: IDS.users.pm,
        startDate: daysFromNow(1),
        dueDate: daysFromNow(9),
        completedAt: null,
        position: 1,
      },
      {
        id: IDS.tasks.t9,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        title: "Initial discovery & stakeholder kickoff",
        description: "Completed kickoff workshop and finalized Q1 milestone schedule.",
        status: TaskStatus.DONE,
        priority: TaskPriority.LOW,
        assigneeId: IDS.users.pm,
        createdBy: IDS.users.orgOwner,
        startDate: daysFromNow(-20),
        dueDate: daysFromNow(-12),
        completedAt: daysFromNow(-13),
        position: 1,
      },
      {
        id: IDS.tasks.acmeT1,
        organizationId: IDS.orgs.secondary,
        projectId: IDS.projects.acmeMobile,
        title: "Scaffold Acme offline sync engine",
        description: "Secondary organization task to validate tenant isolation.",
        status: TaskStatus.TODO,
        priority: TaskPriority.HIGH,
        assigneeId: IDS.users.acmeMember,
        createdBy: IDS.users.acmeAdmin,
        startDate: daysFromNow(0),
        dueDate: daysFromNow(10),
        completedAt: null,
        position: 0,
      },
    ];

    for (const t of tasksSeed) {
      await tx.task.upsert({
        where: { id: t.id },
        update: {
          title: t.title,
          status: t.status,
          priority: t.priority,
          assigneeId: t.assigneeId,
          dueDate: t.dueDate,
        },
        create: t,
      });
    }

    // TaskLabels
    const taskLabels = [
      {
        taskId: IDS.tasks.t1,
        labelId: labelBackend.id,
        organizationId: IDS.orgs.primary,
      },
      {
        taskId: IDS.tasks.t2,
        labelId: labelBackend.id,
        organizationId: IDS.orgs.primary,
      },
      {
        taskId: IDS.tasks.t3,
        labelId: labelFrontend.id,
        organizationId: IDS.orgs.primary,
      },
      {
        taskId: IDS.tasks.t6,
        labelId: labelClient.id,
        organizationId: IDS.orgs.primary,
      },
    ];

    for (const tl of taskLabels) {
      await tx.taskLabel.upsert({
        where: {
          taskId_labelId: { taskId: tl.taskId, labelId: tl.labelId },
        },
        update: {},
        create: tl,
      });
    }

    // Task Dependency
    await tx.taskDependency.upsert({
      where: {
        task_dependencies_unique: {
          taskId: IDS.tasks.t4,
          dependsOnTaskId: IDS.tasks.t3,
        },
      },
      update: {},
      create: {
        taskId: IDS.tasks.t4,
        dependsOnTaskId: IDS.tasks.t3,
        dependencyType: DependencyType.FINISH_TO_START,
      },
    });

    // SubTasks
    const subtasksSeed = [
      {
        id: IDS.subtasks.s1,
        taskId: IDS.tasks.t3,
        title: "Add version check in moveTask Prisma transaction",
        isCompleted: true,
        assigneeId: IDS.users.teamMember,
        position: 0,
      },
      {
        id: IDS.subtasks.s2,
        taskId: IDS.tasks.t3,
        title: "Show conflict toast and refetch board on 409",
        isCompleted: false,
        assigneeId: IDS.users.teamMember,
        position: 1,
      },
      {
        id: IDS.subtasks.s3,
        taskId: IDS.tasks.t4,
        title: "Create capacity aggregation query endpoint",
        isCompleted: true,
        assigneeId: IDS.users.orgMember,
        position: 0,
      },
      {
        id: IDS.subtasks.s4,
        taskId: IDS.tasks.t4,
        title: "Render weekly hours bar chart in Recharts",
        isCompleted: false,
        assigneeId: IDS.users.orgMember,
        position: 1,
      },
      {
        id: IDS.subtasks.s5,
        taskId: IDS.tasks.t6,
        title: "Export high-DPI Figma artboards",
        isCompleted: true,
        assigneeId: IDS.users.teamMember,
        position: 0,
      },
    ];

    for (const st of subtasksSeed) {
      await tx.subTask.upsert({
        where: { id: st.id },
        update: { title: st.title, isCompleted: st.isCompleted },
        create: st,
      });
    }

    // 9. Deliverables, Versions & Approvals
    await tx.deliverable.upsert({
      where: { id: IDS.deliverables.d1 },
      update: { status: DeliverableStatus.APPROVED },
      create: {
        id: IDS.deliverables.d1,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        title: "Q1 Architecture & Discovery Brief",
        description: "Signed-off scope document and technical milestone roadmap.",
        status: DeliverableStatus.APPROVED,
        createdBy: IDS.users.pm,
      },
    });

    await tx.deliverable.upsert({
      where: { id: IDS.deliverables.d2 },
      update: { status: DeliverableStatus.IN_REVIEW },
      create: {
        id: IDS.deliverables.d2,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        title: "Sterling Brand Design System v2",
        description: "Updated color tokens, typography scale, and portal UI kit.",
        status: DeliverableStatus.IN_REVIEW,
        createdBy: IDS.users.teamMember,
      },
    });

    await tx.deliverable.upsert({
      where: { id: IDS.deliverables.d3 },
      update: { status: DeliverableStatus.CHANGES_REQUESTED },
      create: {
        id: IDS.deliverables.d3,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        title: "Client Portal Onboarding Walkthrough",
        description: "Interactive onboarding flow and welcome email templates.",
        status: DeliverableStatus.CHANGES_REQUESTED,
        createdBy: IDS.users.orgMember,
      },
    });

    const versionsSeed = [
      {
        id: IDS.versions.v1,
        deliverableId: IDS.deliverables.d1,
        versionNumber: 1,
        fileUrl: "https://cdn.orbitflow.dev/demo/discovery-brief-v1.pdf",
        fileName: "discovery-brief-v1.pdf",
        changeNote: "Initial discovery and architecture scope.",
        uploadedBy: IDS.users.pm,
      },
      {
        id: IDS.versions.v2,
        deliverableId: IDS.deliverables.d2,
        versionNumber: 1,
        fileUrl: "https://cdn.orbitflow.dev/demo/sterling-design-system-v1.pdf",
        fileName: "sterling-design-system-v1.pdf",
        changeNote: "Initial light mode tokens.",
        uploadedBy: IDS.users.teamMember,
      },
      {
        id: IDS.versions.v3,
        deliverableId: IDS.deliverables.d2,
        versionNumber: 2,
        fileUrl: "https://cdn.orbitflow.dev/demo/sterling-design-system-v2.pdf",
        fileName: "sterling-design-system-v2.pdf",
        changeNote: "Added dark mode tokens and accessible badge palette.",
        uploadedBy: IDS.users.teamMember,
      },
      {
        id: IDS.versions.v4,
        deliverableId: IDS.deliverables.d3,
        versionNumber: 1,
        fileUrl: "https://cdn.orbitflow.dev/demo/portal-onboarding-v1.pdf",
        fileName: "portal-onboarding-v1.pdf",
        changeNote: "First draft of onboarding slides.",
        uploadedBy: IDS.users.orgMember,
      },
    ];

    for (const v of versionsSeed) {
      await tx.deliverableVersion.upsert({
        where: { id: v.id },
        update: { fileUrl: v.fileUrl },
        create: v,
      });
    }

    await tx.approval.upsert({
      where: { id: "62000000-0000-4000-8000-000000000001" },
      update: { status: ApprovalStatus.APPROVED },
      create: {
        id: "62000000-0000-4000-8000-000000000001",
        deliverableId: IDS.deliverables.d1,
        versionId: IDS.versions.v1,
        reviewedBy: IDS.users.clientApprover,
        status: ApprovalStatus.APPROVED,
        feedback: "Looks solid. Approved to proceed with Phase 2 implementation.",
        reviewedAt: daysFromNow(-10),
      },
    });

    await tx.approval.upsert({
      where: { id: "62000000-0000-4000-8000-000000000002" },
      update: { status: ApprovalStatus.CHANGES_REQUESTED },
      create: {
        id: "62000000-0000-4000-8000-000000000002",
        deliverableId: IDS.deliverables.d3,
        versionId: IDS.versions.v4,
        reviewedBy: IDS.users.clientApprover,
        status: ApprovalStatus.CHANGES_REQUESTED,
        feedback: "Please add a dedicated slide for role permissions.",
        reviewedAt: daysFromNow(-2),
      },
    });

    // 10. Comments, Mentions & Attachments
    await tx.comment.upsert({
      where: { id: IDS.comments.c1 },
      update: { content: "Optimistic locking check is ready for code review." },
      create: {
        id: IDS.comments.c1,
        organizationId: IDS.orgs.primary,
        taskId: IDS.tasks.t3,
        projectId: IDS.projects.platformV2,
        userId: IDS.users.teamMember,
        content: "Optimistic locking check is ready for code review.",
        visibility: CommentVisibility.INTERNAL,
      },
    });

    await tx.comment.upsert({
      where: { id: IDS.comments.c2 },
      update: { content: "Thanks @Noah Chen — reviewing the PR this afternoon." },
      create: {
        id: IDS.comments.c2,
        organizationId: IDS.orgs.primary,
        taskId: IDS.tasks.t3,
        projectId: IDS.projects.platformV2,
        userId: IDS.users.pm,
        parentId: IDS.comments.c1,
        content: "Thanks @Noah Chen — reviewing the PR this afternoon.",
        visibility: CommentVisibility.INTERNAL,
      },
    });

    await tx.comment.upsert({
      where: { id: IDS.comments.c3 },
      update: {
        content:
          "Design System v2 is uploaded in the Deliverables tab for your review.",
      },
      create: {
        id: IDS.comments.c3,
        organizationId: IDS.orgs.primary,
        taskId: IDS.tasks.t6,
        projectId: IDS.projects.brandPortal,
        userId: IDS.users.pm,
        content:
          "Design System v2 is uploaded in the Deliverables tab for your review.",
        visibility: CommentVisibility.CLIENT_VISIBLE,
      },
    });

    await tx.comment.upsert({
      where: { id: IDS.comments.c4 },
      update: {
        content:
          "Internal note: keep client portal contrast AA compliant before final export.",
      },
      create: {
        id: IDS.comments.c4,
        organizationId: IDS.orgs.primary,
        taskId: IDS.tasks.t6,
        projectId: IDS.projects.brandPortal,
        userId: IDS.users.teamMember,
        content:
          "Internal note: keep client portal contrast AA compliant before final export.",
        visibility: CommentVisibility.INTERNAL,
      },
    });

    await tx.commentMention.upsert({
      where: {
        comment_mentions_unique: {
          commentId: IDS.comments.c2,
          mentionedUserId: IDS.users.teamMember,
        },
      },
      update: {},
      create: {
        organizationId: IDS.orgs.primary,
        commentId: IDS.comments.c2,
        mentionedUserId: IDS.users.teamMember,
      },
    });

    await tx.attachment.upsert({
      where: { id: IDS.attachments.a1 },
      update: {},
      create: {
        id: IDS.attachments.a1,
        organizationId: IDS.orgs.primary,
        taskId: IDS.tasks.t3,
        uploadedBy: IDS.users.teamMember,
        fileName: "kanban-locking-sequence.png",
        fileUrl: "https://cdn.orbitflow.dev/demo/kanban-locking-sequence.png",
        mimeType: "image/png",
        size: BigInt(184320),
        visibility: CommentVisibility.INTERNAL,
      },
    });

    await tx.attachment.upsert({
      where: { id: IDS.attachments.a2 },
      update: {},
      create: {
        id: IDS.attachments.a2,
        organizationId: IDS.orgs.primary,
        taskId: IDS.tasks.t6,
        uploadedBy: IDS.users.pm,
        fileName: "sterling-palette-preview.png",
        fileUrl: "https://cdn.orbitflow.dev/demo/sterling-palette-preview.png",
        mimeType: "image/png",
        size: BigInt(245760),
        visibility: CommentVisibility.CLIENT_VISIBLE,
      },
    });

    // 11. Client Updates
    await tx.clientUpdate.upsert({
      where: { id: IDS.clientUpdates.u1 },
      update: {},
      create: {
        id: IDS.clientUpdates.u1,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        createdBy: IDS.users.pm,
        title: "Sprint 2 Progress & Design System v2 Ready",
        content:
          "Completed the dark-mode token architecture and uploaded v2 of the Sterling Brand Design System for client approval.",
        progressPercent: 68.5,
        visibility: ActivityVisibility.CLIENT_VISIBLE,
        publishedAt: daysFromNow(-1),
      },
    });

    await tx.clientUpdate.upsert({
      where: { id: IDS.clientUpdates.u2 },
      update: {},
      create: {
        id: IDS.clientUpdates.u2,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        createdBy: IDS.users.pm,
        title: "Internal Architecture Milestone",
        content: "RLS and webhook hardening complete ahead of QA.",
        progressPercent: 55.0,
        visibility: ActivityVisibility.INTERNAL,
        publishedAt: daysFromNow(-3),
      },
    });

    // 12. Time Entries (Team Capacity & Task Time views)
    const timeEntriesSeed = [
      {
        id: IDS.timeEntries.te1,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        taskId: IDS.tasks.t1,
        userId: IDS.users.teamMember,
        description: "Implemented RLS bypass and tenant context helper",
        startedAt: daysFromNow(-6),
        endedAt: new Date(daysFromNow(-6).getTime() + 4 * 3600 * 1000),
        durationSeconds: 4 * 3600,
        isManual: true,
        isBillable: true,
      },
      {
        id: IDS.timeEntries.te2,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        taskId: IDS.tasks.t2,
        userId: IDS.users.teamMember,
        description: "Stripe webhook verification and subscription state sync",
        startedAt: daysFromNow(-3),
        endedAt: new Date(daysFromNow(-3).getTime() + 5.5 * 3600 * 1000),
        durationSeconds: 19800,
        isManual: false,
        isBillable: true,
      },
      {
        id: IDS.timeEntries.te3,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        taskId: IDS.tasks.t3,
        userId: IDS.users.teamMember,
        description: "Kanban optimistic locking & conflict modal",
        startedAt: daysFromNow(-1),
        endedAt: new Date(daysFromNow(-1).getTime() + 3 * 3600 * 1000),
        durationSeconds: 10800,
        isManual: false,
        isBillable: true,
      },
      {
        id: IDS.timeEntries.te4,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        taskId: IDS.tasks.t4,
        userId: IDS.users.orgMember,
        description: "Capacity dashboard aggregation API",
        startedAt: daysFromNow(-1),
        endedAt: new Date(daysFromNow(-1).getTime() + 3.5 * 3600 * 1000),
        durationSeconds: 12600,
        isManual: true,
        isBillable: false,
      },
      {
        id: IDS.timeEntries.te5,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        taskId: IDS.tasks.t6,
        userId: IDS.users.pm,
        description: "Client review prep & deliverable checklist",
        startedAt: daysFromNow(-2),
        endedAt: new Date(daysFromNow(-2).getTime() + 2 * 3600 * 1000),
        durationSeconds: 7200,
        isManual: true,
        isBillable: true,
      },
    ];

    for (const te of timeEntriesSeed) {
      await tx.timeEntry.upsert({
        where: { id: te.id },
        update: { durationSeconds: te.durationSeconds },
        create: te,
      });
    }

    // 13. Automation Rules & Runs
    await tx.automationRule.upsert({
      where: { id: IDS.automations.r1 },
      update: { isActive: true },
      create: {
        id: IDS.automations.r1,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        createdBy: IDS.users.pm,
        name: "Notify PM when task moves to Internal Review",
        description: "Sends an instant notification when a task enters INTERNAL_REVIEW.",
        triggerEvent: "TASK_MOVED",
        conditions: { toStatus: "INTERNAL_REVIEW" },
        actions: [
          {
            type: "SEND_NOTIFICATION",
            userId: IDS.users.pm,
            title: "Task ready for review",
            message: "A task moved to Internal Review.",
          },
        ],
        isActive: true,
      },
    });

    await tx.automationRule.upsert({
      where: { id: IDS.automations.r2 },
      update: { isActive: true },
      create: {
        id: IDS.automations.r2,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        createdBy: IDS.users.orgOwner,
        name: "Alert on Deliverable Approval",
        description: "Notifies project lead when client approves a deliverable.",
        triggerEvent: "DELIVERABLE_APPROVED",
        conditions: {},
        actions: [
          {
            type: "SEND_NOTIFICATION",
            userId: IDS.users.pm,
            title: "Deliverable approved",
            message: "Client approved a deliverable version.",
          },
        ],
        isActive: true,
      },
    });

    await tx.automationRun.upsert({
      where: { id: IDS.automations.run1 },
      update: {},
      create: {
        id: IDS.automations.run1,
        organizationId: IDS.orgs.primary,
        automationRuleId: IDS.automations.r1,
        triggeredBy: IDS.users.teamMember,
        triggerEvent: "TASK_MOVED",
        entityType: "TASK",
        entityId: IDS.tasks.t2,
        status: "SUCCESS",
        executionLog: { notifiedUserId: IDS.users.pm },
        completedAt: daysFromNow(-2),
      },
    });

    // 14. Notifications & Activity Logs & Sample Invitation
    const notificationsSeed = [
      {
        id: IDS.notifications.n1,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.teamMember,
        actorId: IDS.users.pm,
        type: "COMMENT_MENTION",
        title: "You were mentioned in a comment",
        message: "Elena Rostova mentioned you on 'Build Kanban drag-and-drop optimistic locking'.",
        entityType: "TASK",
        entityId: IDS.tasks.t3,
        isRead: false,
      },
      {
        id: IDS.notifications.n2,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.pm,
        actorId: IDS.users.teamMember,
        type: "TASK_MOVED",
        title: "Task ready for review",
        message: "Noah Chen moved 'Implement Stripe subscription webhook sync' to Internal Review.",
        entityType: "TASK",
        entityId: IDS.tasks.t2,
        isRead: false,
      },
      {
        id: IDS.notifications.n3,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.clientApprover,
        actorId: IDS.users.teamMember,
        type: "DELIVERABLE_SUBMITTED",
        title: "New deliverable version ready",
        message: "Sterling Brand Design System v2 (v2) is awaiting your approval.",
        entityType: "DELIVERABLE",
        entityId: IDS.deliverables.d2,
        isRead: false,
      },
      {
        id: IDS.notifications.n4,
        organizationId: IDS.orgs.primary,
        userId: IDS.users.orgOwner,
        actorId: IDS.users.clientApprover,
        type: "DELIVERABLE_APPROVED",
        title: "Deliverable approved",
        message: "Marcus Sterling approved 'Q1 Architecture & Discovery Brief'.",
        entityType: "DELIVERABLE",
        entityId: IDS.deliverables.d1,
        isRead: true,
        readAt: daysFromNow(-9),
      },
    ];

    for (const n of notificationsSeed) {
      await tx.notification.upsert({
        where: { id: n.id },
        update: { title: n.title, message: n.message },
        create: n,
      });
    }

    const activitySeed = [
      {
        id: IDS.activityLogs.al1,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.platformV2,
        userId: IDS.users.pm,
        action: "PROJECT.CREATED",
        entityType: "PROJECT",
        entityId: IDS.projects.platformV2,
        description: "Created OrbitFlow Platform v2.0 project.",
        visibility: ActivityVisibility.INTERNAL,
      },
      {
        id: IDS.activityLogs.al2,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        userId: IDS.users.clientApprover,
        action: "DELIVERABLE.APPROVED",
        entityType: "DELIVERABLE",
        entityId: IDS.deliverables.d1,
        description: "Approved Q1 Architecture & Discovery Brief v1.",
        visibility: ActivityVisibility.CLIENT_VISIBLE,
      },
      {
        id: IDS.activityLogs.al3,
        organizationId: IDS.orgs.primary,
        projectId: IDS.projects.brandPortal,
        userId: IDS.users.teamMember,
        action: "DELIVERABLE.VERSION_UPLOADED",
        entityType: "DELIVERABLE",
        entityId: IDS.deliverables.d2,
        description: "Uploaded Sterling Brand Design System v2.",
        visibility: ActivityVisibility.CLIENT_VISIBLE,
      },
    ];

    for (const al of activitySeed) {
      await tx.activityLog.upsert({
        where: { id: al.id },
        update: {},
        create: al,
      });
    }

    const sampleInviteTokenHash = crypto
      .createHash("sha256")
      .update("demo-pending-invitation-token")
      .digest("hex");

    await tx.invitation.upsert({
      where: { tokenHash: sampleInviteTokenHash },
      update: {},
      create: {
        id: IDS.invitations.inv1,
        organizationId: IDS.orgs.primary,
        workspaceId: IDS.workspaces.internal,
        email: "new.designer@orbitflow.dev",
        role: OrganizationRole.TEAM_MEMBER,
        invitationType: InvitationType.MEMBER,
        status: InvitationStatus.PENDING,
        tokenHash: sampleInviteTokenHash,
        invitedBy: IDS.users.orgOwner,
        expiresAt: daysFromNow(7),
      },
    });
    },
    { maxWait: 20000, timeout: 120000 },
  );

  // Verify counts (outside transaction? Wait: RLS is enabled on tenant tables, so use a bypass_rls transaction for counting too!)
  const counts = await prisma.$transaction(
    async (tx) => {
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.bypass_rls', 'true', true)",
    );
    return {
      users: await tx.user.count(),
      authAccounts: await tx.authAccount.count(),
      organizations: await tx.organization.count(),
      subscriptions: await tx.subscription.count(),
      organizationMembers: await tx.organizationMember.count(),
      workspaces: await tx.workspace.count(),
      workspaceMembers: await tx.workspaceMember.count(),
      projects: await tx.project.count(),
      projectMembers: await tx.projectMember.count(),
      labels: await tx.label.count(),
      tasks: await tx.task.count(),
      taskLabels: await tx.taskLabel.count(),
      taskDependencies: await tx.taskDependency.count(),
      subtasks: await tx.subTask.count(),
      deliverables: await tx.deliverable.count(),
      deliverableVersions: await tx.deliverableVersion.count(),
      approvals: await tx.approval.count(),
      comments: await tx.comment.count(),
      commentMentions: await tx.commentMention.count(),
      attachments: await tx.attachment.count(),
      clientUpdates: await tx.clientUpdate.count(),
      timeEntries: await tx.timeEntry.count(),
      automationRules: await tx.automationRule.count(),
      automationRuns: await tx.automationRun.count(),
      notifications: await tx.notification.count(),
      activityLogs: await tx.activityLog.count(),
      invitations: await tx.invitation.count(),
    };
    },
    { maxWait: 20000, timeout: 120000 },
  );

  console.log("\n✅ OrbitFlow seed completed successfully!");
  console.log("\n📊 Record counts:");
  console.table(counts);

  console.log("\n🔐 Seeded Demo Accounts (Password for all: Password123!):");
  console.table(
    usersSeed.map((u) => ({
      Name: u.name,
      Email: u.email,
      Role: u.orgRole,
      Password: DEMO_PASSWORD,
    })),
  );
}

main()
  .catch((err) => {
    console.error("❌ Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
