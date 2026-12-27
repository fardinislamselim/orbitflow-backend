import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { ActivityLogServices } from "@/app/modules/activity-logs/activity-logs.service";
import { emitToOrg, emitToProject } from "@/app/socket";
import { NotificationServices } from "../notifications/notifications.service";
import { triggerAutomations } from "../automations/automations.engine";
import AppError from "@/app/utils/AppError";
import type { Prisma } from "@/generated/prisma/client";
import {
  MemberStatus,
  type OrganizationRole,
  ProjectRole,
  TaskStatus,
  WorkspaceType,
} from "@/generated/prisma/enums";
import type {
  ICreateSubtaskPayload,
  ICreateTaskPayload,
  IMoveTaskPayload,
  ITaskListQuery,
  ITaskUser,
  IUpdateSubtaskPayload,
  IUpdateTaskPayload,
} from "./tasks.interface";

// TODO: Pending Prisma schema additions (do not implement until schema is updated):
// - Task.version (optimistic locking on task updates)
// - Task.columnId (custom Kanban column foreign key)
// - Multi-assignee & watcher join tables
// - TimeLog model for modules/timelogs/

const CLIENT_ORG_ROLES: OrganizationRole[] = [
  "CLIENT_APPROVER",
  "CLIENT_VIEWER",
];

const userSummarySelect = {
  id: true,
  name: true,
  email: true,
  avatar: true,
} satisfies Prisma.UserSelect;

const taskListSelect = {
  id: true,
  organizationId: true,
  projectId: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  assigneeId: true,
  createdBy: true,
  startDate: true,
  dueDate: true,
  completedAt: true,
  position: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: userSummarySelect },
  creator: { select: { id: true, name: true } },
  _count: { select: { subtasks: true, dependencies: true, dependents: true } },
} satisfies Prisma.TaskSelect;

const subtaskSelect = {
  id: true,
  taskId: true,
  title: true,
  description: true,
  isCompleted: true,
  assigneeId: true,
  position: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: userSummarySelect },
} satisfies Prisma.SubTaskSelect;

const taskDetailSelect = {
  ...taskListSelect,
  project: {
    select: {
      id: true,
      name: true,
      workspaceId: true,
      workspace: { select: { id: true, name: true, type: true } },
    },
  },
  subtasks: {
    select: subtaskSelect,
    orderBy: { position: "asc" },
  },
  dependencies: {
    select: {
      id: true,
      dependsOnTaskId: true,
      dependencyType: true,
      dependsOnTask: { select: { id: true, title: true, status: true } },
    },
  },
  dependents: {
    select: {
      id: true,
      taskId: true,
      dependencyType: true,
      task: { select: { id: true, title: true, status: true } },
    },
  },
} satisfies Prisma.TaskSelect;

const notFound = () =>
  new AppError(
    httpStatus.NOT_FOUND,
    MESSAGES.COMMON.NOT_FOUND,
    ERROR_CODES.NOT_FOUND,
  );

const invalidField = (field: string, issue: string) =>
  new AppError(
    httpStatus.BAD_REQUEST,
    MESSAGES.COMMON.VALIDATION_FAILED,
    ERROR_CODES.VALIDATION_ERROR,
    [{ field, issue }],
  );

const toDate = (value?: string | null) => {
  if (value === undefined) return undefined;
  return value === null ? null : new Date(value);
};

const assertDateOrder = (startDate?: Date | null, dueDate?: Date | null) => {
  if (startDate && dueDate && dueDate < startDate) {
    throw invalidField("dueDate", "dueDate cannot be before startDate");
  }
};

const buildTaskVisibilityScope = (user: ITaskUser): Prisma.TaskWhereInput => {
  if (CLIENT_ORG_ROLES.includes(user.role)) {
    return {
      project: {
        deletedAt: null,
        workspace: { type: WorkspaceType.CLIENT },
        members: { some: { userId: user.id } },
      },
    };
  }
  if (user.role === "TEAM_MEMBER" || user.role === "ORG_MEMBER") {
    return {
      project: {
        deletedAt: null,
        members: { some: { userId: user.id } },
      },
    };
  }
  return {
    project: { deletedAt: null },
  };
};

const assertActiveOrgMember = async (
  organizationId: string,
  userId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma,
) => {
  const membership = await client.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { status: true },
  });
  if (!membership || membership.status !== MemberStatus.ACTIVE) {
    throw invalidField(
      "assigneeId",
      "assignee must be an active member of this organization",
    );
  }
};

const ensureProjectMember = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  projectId: string,
  userId: string,
) => {
  await assertActiveOrgMember(organizationId, userId, tx);

  await tx.projectMember.upsert({
    where: {
      project_members_project_user_unique: { projectId, userId },
    },
    create: {
      projectId,
      userId,
      role: ProjectRole.MEMBER,
    },
    update: {},
  });
};

const createTask = async (
  user: ITaskUser,
  organizationId: string,
  payload: ICreateTaskPayload,
) => {
  const startDate = toDate(payload.startDate);
  const dueDate = toDate(payload.dueDate);
  assertDateOrder(startDate, dueDate);

  const created = await prisma.$transaction(async (tx) => {
    const isRestrictedMember =
      user.role === "TEAM_MEMBER" || user.role === "ORG_MEMBER";
    const isClient = CLIENT_ORG_ROLES.includes(user.role);
    const project = await tx.project.findFirst({
      where: {
        id: payload.projectId,
        organizationId,
        deletedAt: null,
        ...(isClient && {
          workspace: { type: WorkspaceType.CLIENT },
          members: { some: { userId: user.id } },
        }),
        ...(isRestrictedMember && {
          members: { some: { userId: user.id } },
        }),
      },
      select: { id: true },
    });
    if (!project) throw notFound();

    if (payload.assigneeId) {
      await ensureProjectMember(
        tx,
        organizationId,
        payload.projectId,
        payload.assigneeId,
      );
    }

    const position =
      payload.position ??
      ((
        await tx.task.aggregate({
          where: {
            projectId: payload.projectId,
            organizationId,
            status: payload.status,
            deletedAt: null,
          },
          _max: { position: true },
        })
      )._max.position ?? -1) + 1;

    return tx.task.create({
      data: {
        organizationId,
        projectId: payload.projectId,
        title: payload.title,
        description: payload.description,
        status: payload.status,
        priority: payload.priority,
        assigneeId: payload.assigneeId,
        createdBy: user.id,
        startDate,
        dueDate,
        completedAt: payload.status === TaskStatus.DONE ? new Date() : null,
        position,
      },
      select: taskListSelect,
    });
  });

  emitToProject(created.projectId, "task:created", created);
  emitToOrg(organizationId, "task:created", created);

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: created.projectId,
    userId: user.id,
    action: "TASK.CREATED",
    entityType: "TASK",
    entityId: created.id,
    description: `Created task "${created.title}"`,
    metadata: {
      status: created.status,
      priority: created.priority,
      assigneeId: created.assigneeId,
    },
  });

  if (created.assigneeId) {
    await NotificationServices.createAndEmitNotifications({
      organizationId,
      recipientIds: [created.assigneeId],
      actorId: user.id,
      type: "TASK_ASSIGNED",
      title: "New task assigned",
      message: `You were assigned to "${created.title}".`,
      entityType: "TASK",
      entityId: created.id,
    });
  }

  void triggerAutomations({
    organizationId,
    projectId: created.projectId,
    triggerEvent: "TASK_CREATED",
    entityType: "TASK",
    entityId: created.id,
    actorId: user.id,
    entityData: {
      status: created.status,
      priority: created.priority,
      assigneeId: created.assigneeId,
    },
  });

  return created;
};

const getTasks = async (
  user: ITaskUser,
  organizationId: string,
  query: ITaskListQuery,
) => {
  const dueDateFilter = query.dueDate
    ? { lte: new Date(query.dueDate) }
    : undefined;

  const where: Prisma.TaskWhereInput = {
    organizationId,
    deletedAt: null,
    ...buildTaskVisibilityScope(user),
    ...(query.projectId && { projectId: query.projectId }),
    ...(query.status && { status: query.status }),
    ...(query.priority && { priority: query.priority }),
    ...(query.assigneeId && { assigneeId: query.assigneeId }),
    ...(dueDateFilter && { dueDate: dueDateFilter }),
    ...(query.searchTerm && {
      OR: [
        { title: { contains: query.searchTerm, mode: "insensitive" } },
        { description: { contains: query.searchTerm, mode: "insensitive" } },
      ],
    }),
  };

  const [tasks, total] = await Promise.all([
    prisma.task.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: [{ [query.sortBy]: query.sortOrder }, { id: "asc" }],
      select: taskListSelect,
    }),
    prisma.task.count({ where }),
  ]);

  return {
    data: tasks,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPage: Math.ceil(total / query.limit),
    },
  };
};

const getTaskById = async (
  user: ITaskUser,
  organizationId: string,
  taskId: string,
) => {
  const task = await prisma.task.findFirst({
    where: {
      id: taskId,
      organizationId,
      deletedAt: null,
      ...buildTaskVisibilityScope(user),
    },
    select: taskDetailSelect,
  });
  if (!task) throw notFound();

  return task;
};

const updateTask = async (
  organizationId: string,
  taskId: string,
  payload: IUpdateTaskPayload,
  actorId?: string,
  user?: ITaskUser,
) => {
  if (!Object.keys(payload).length) {
    throw invalidField("body", "provide at least one field to update");
  }

  const existing = await prisma.task.findFirst({
    where: {
      id: taskId,
      organizationId,
      deletedAt: null,
      ...(user && buildTaskVisibilityScope(user)),
    },
    select: {
      id: true,
      projectId: true,
      status: true,
      priority: true,
      assigneeId: true,
      createdBy: true,
      startDate: true,
      dueDate: true,
    },
  });
  if (!existing) throw notFound();

  const startDate = toDate(payload.startDate);
  const dueDate = toDate(payload.dueDate);
  assertDateOrder(
    startDate === undefined ? existing.startDate : startDate,
    dueDate === undefined ? existing.dueDate : dueDate,
  );

  let completedAt: Date | null | undefined;
  if (payload.status !== undefined && payload.status !== existing.status) {
    completedAt = payload.status === TaskStatus.DONE ? new Date() : null;
  }

  const updateData: Prisma.TaskUpdateManyMutationInput = {
    ...(payload.title !== undefined && { title: payload.title }),
    ...(payload.description !== undefined && {
      description: payload.description,
    }),
    ...(payload.status !== undefined && { status: payload.status }),
    ...(payload.priority !== undefined && { priority: payload.priority }),
    ...(payload.assigneeId !== undefined && {
      assigneeId: payload.assigneeId,
    }),
    ...(startDate !== undefined && { startDate }),
    ...(dueDate !== undefined && { dueDate }),
    ...(completedAt !== undefined && { completedAt }),
    version: { increment: 1 },
  };

  const updated = await prisma.$transaction(async (tx) => {
    if (payload.assigneeId) {
      await ensureProjectMember(
        tx,
        organizationId,
        existing.projectId,
        payload.assigneeId,
      );
    }

    const result = await tx.task.updateMany({
      where: {
        id: taskId,
        organizationId,
        deletedAt: null,
        ...(payload.version !== undefined && { version: payload.version }),
      },
      data: updateData,
    });

    if (result.count === 0) {
      const stillExists = await tx.task.findFirst({
        where: { id: taskId, organizationId, deletedAt: null },
        select: { id: true },
      });
      if (stillExists) {
        throw new AppError(
          httpStatus.CONFLICT,
          "This task was modified by another teammate. Please refresh and try again.",
          ERROR_CODES.VERSION_CONFLICT,
        );
      }
      throw notFound();
    }

    const row = await tx.task.findUnique({
      where: { id: taskId },
      select: taskListSelect,
    });
    if (!row) throw notFound();
    return row;
  });

  emitToProject(updated.projectId, "task:updated", updated);
  emitToOrg(organizationId, "task:updated", updated);

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: updated.projectId,
    userId: actorId ?? null,
    action: "TASK.UPDATED",
    entityType: "TASK",
    entityId: updated.id,
    description: `Updated task "${updated.title}"`,
    metadata: {
      updatedFields: Object.keys(payload),
      status: updated.status,
    },
  });

  if (
    payload.assigneeId &&
    payload.assigneeId !== existing.assigneeId
  ) {
    await NotificationServices.createAndEmitNotifications({
      organizationId,
      recipientIds: [payload.assigneeId],
      actorId,
      type: "TASK_ASSIGNED",
      title: "Task assigned to you",
      message: `You were assigned to "${updated.title}".`,
      entityType: "TASK",
      entityId: updated.id,
    });

    void triggerAutomations({
      organizationId,
      projectId: updated.projectId,
      triggerEvent: "TASK_ASSIGNED",
      entityType: "TASK",
      entityId: updated.id,
      actorId,
      entityData: {
        status: updated.status,
        priority: updated.priority,
        assigneeId: updated.assigneeId,
      },
    });
  }

  if (
    (payload.status !== undefined && payload.status !== existing.status) ||
    (payload.priority !== undefined && payload.priority !== existing.priority)
  ) {
    const projectManagers = await prisma.projectMember.findMany({
      where: { projectId: updated.projectId, role: "PROJECT_MANAGER" },
      select: { userId: true },
    });
    await NotificationServices.notifyMany({
      organizationId,
      recipientIds: [
        updated.assigneeId,
        existing.createdBy,
        ...projectManagers.map((m) => m.userId),
      ],
      actorId,
      type:
        updated.status === TaskStatus.DONE ? "TASK_COMPLETED" : "TASK_UPDATED",
      title:
        updated.status === TaskStatus.DONE ? "Task completed" : "Task updated",
      message: `"${updated.title}" was updated (${updated.status} · ${updated.priority}).`,
      entityType: "TASK",
      entityId: updated.id,
      link: `/projects/${updated.projectId}/tasks/${updated.id}`,
    });
  }

  return updated;
};

const deleteTask = async (
  organizationId: string,
  taskId: string,
  actorId?: string,
  user?: ITaskUser,
) => {
  const existing = await prisma.task.findFirst({
    where: {
      id: taskId,
      organizationId,
      deletedAt: null,
      ...(user && buildTaskVisibilityScope(user)),
    },
    select: { id: true, projectId: true, title: true },
  });
  if (!existing) throw notFound();

  const deletedAt = new Date();
  const deleted = await prisma.task.updateMany({
    where: { id: taskId, organizationId, deletedAt: null },
    data: { deletedAt },
  });
  if (deleted.count === 0) throw notFound();

  const socketPayload = { id: taskId, projectId: existing.projectId, deletedAt };
  emitToProject(existing.projectId, "task:deleted", socketPayload);
  emitToOrg(organizationId, "task:deleted", socketPayload);

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: existing.projectId,
    userId: actorId ?? null,
    action: "TASK.DELETED",
    entityType: "TASK",
    entityId: taskId,
    description: `Deleted task "${existing.title}"`,
  });

  return { id: taskId, deletedAt };
};

// Move a task across Kanban statuses and positions atomically
const moveTask = async (
  organizationId: string,
  taskId: string,
  payload: IMoveTaskPayload,
  actorId?: string,
  user?: ITaskUser,
) => {
  let previousStatus: TaskStatus | undefined;
  const moved = await prisma.$transaction(async (tx) => {
    const task = await tx.task.findFirst({
      where: {
        id: taskId,
        organizationId,
        deletedAt: null,
        ...(user && buildTaskVisibilityScope(user)),
      },
      select: {
        id: true,
        projectId: true,
        status: true,
        position: true,
        version: true,
        assigneeId: true,
      },
    });
    if (!task) throw notFound();
    previousStatus = task.status;
    if (payload.version !== undefined && task.version !== payload.version) {
      throw new AppError(
        httpStatus.CONFLICT,
        "This task was modified by another teammate. Please refresh and try again.",
        ERROR_CODES.VERSION_CONFLICT,
      );
    }
    if (user?.role === "TEAM_MEMBER") {
      if (task.assigneeId !== user.id) {
        throw new AppError(
          httpStatus.FORBIDDEN,
          "Team members can only submit tasks assigned to them.",
          ERROR_CODES.FORBIDDEN,
        );
      }
      if (
        payload.status !== TaskStatus.INTERNAL_REVIEW &&
        payload.status !== TaskStatus.CLIENT_REVIEW
      ) {
        throw new AppError(
          httpStatus.FORBIDDEN,
          "Team members can only submit tasks for internal or client review.",
          ERROR_CODES.FORBIDDEN,
        );
      }
    }

    const targetSiblings = await tx.task.findMany({
      where: {
        projectId: task.projectId,
        organizationId,
        status: payload.status,
        deletedAt: null,
        id: { not: taskId },
      },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    });

    const clampedPos = Math.min(payload.position, targetSiblings.length);
    const orderedTargetIds = [
      ...targetSiblings.slice(0, clampedPos).map((t) => t.id),
      taskId,
      ...targetSiblings.slice(clampedPos).map((t) => t.id),
    ];

    // Compact source column if task changed status
    if (task.status !== payload.status) {
      const sourceSiblings = await tx.task.findMany({
        where: {
          projectId: task.projectId,
          organizationId,
          status: task.status,
          deletedAt: null,
          id: { not: taskId },
        },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        select: { id: true },
      });
      await Promise.all(
        sourceSiblings.map((sibling, idx) =>
          tx.task.update({
            where: { id: sibling.id },
            data: { position: idx },
          }),
        ),
      );
    }

    await Promise.all(
      orderedTargetIds.map(async (id, idx) => {
        if (id === taskId) {
          const res = await tx.task.updateMany({
            where: {
              id: taskId,
              organizationId,
              deletedAt: null,
              ...(payload.version !== undefined && {
                version: payload.version,
              }),
            },
            data: {
              status: payload.status,
              position: idx,
              ...(task.status !== payload.status && {
                completedAt:
                  payload.status === TaskStatus.DONE ? new Date() : null,
              }),
              version: { increment: 1 },
            },
          });
          if (res.count === 0) {
            throw new AppError(
              httpStatus.CONFLICT,
              "This task was modified by another teammate. Please refresh and try again.",
              ERROR_CODES.VERSION_CONFLICT,
            );
          }
          return;
        }
        await tx.task.update({
          where: { id },
          data: { position: idx },
        });
      }),
    );

    const updatedTask = await tx.task.findUnique({
      where: { id: taskId },
      select: taskListSelect,
    });

    return { updatedTask, fromStatus: task.status };
  });

  if (moved.updatedTask) {
    emitToProject(moved.updatedTask.projectId, "task:moved", moved.updatedTask);
    emitToOrg(organizationId, "task:moved", moved.updatedTask);

    await ActivityLogServices.recordActivity({
      organizationId,
      projectId: moved.updatedTask.projectId,
      userId: actorId ?? null,
      action: "TASK.MOVED",
      entityType: "TASK",
      entityId: taskId,
      description: `Moved task "${moved.updatedTask.title}" from ${moved.fromStatus} to ${payload.status}`,
      metadata: {
        fromStatus: moved.fromStatus,
        toStatus: payload.status,
        position: payload.position,
      },
    });

    if (moved.fromStatus !== moved.updatedTask.status) {
      await NotificationServices.createAndEmitNotifications({
        organizationId,
        recipientIds: [moved.updatedTask.assigneeId, moved.updatedTask.createdBy],
        actorId,
        type: "TASK_MOVED",
        title: "Task status updated",
        message: `"${moved.updatedTask.title}" moved to ${moved.updatedTask.status.replace(/_/g, " ")}.`,
        entityType: "TASK",
        entityId: moved.updatedTask.id,
      });

      void triggerAutomations({
        organizationId,
        projectId: moved.updatedTask.projectId,
        triggerEvent: "TASK_MOVED",
        entityType: "TASK",
        entityId: moved.updatedTask.id,
        actorId,
        entityData: {
          status: moved.updatedTask.status,
          priority: moved.updatedTask.priority,
          assigneeId: moved.updatedTask.assigneeId,
        },
      });
    }
  }

  return moved.updatedTask;
};

const createSubtask = async (
  organizationId: string,
  taskId: string,
  payload: ICreateSubtaskPayload,
  actorId?: string,
  user?: ITaskUser,
) => {
  const task = await prisma.task.findFirst({
    where: {
      id: taskId,
      organizationId,
      deletedAt: null,
      ...(user && buildTaskVisibilityScope(user)),
    },
    select: { id: true, projectId: true, title: true, assigneeId: true },
  });
  if (!task) throw notFound();

  if (payload.assigneeId) {
    await assertActiveOrgMember(organizationId, payload.assigneeId);
  }

  const position =
    payload.position ??
    ((
      await prisma.subTask.aggregate({
        where: { taskId },
        _max: { position: true },
      })
    )._max.position ?? -1) + 1;

  const subtask = await prisma.subTask.create({
    data: {
      taskId,
      title: payload.title,
      description: payload.description,
      assigneeId: payload.assigneeId,
      position,
    },
    select: subtaskSelect,
  });

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: task.projectId,
    userId: actorId ?? null,
    action: "TASK.SUBTASK_CREATED",
    entityType: "SUBTASK",
    entityId: subtask.id,
    description: `Added subtask "${subtask.title}"`,
    metadata: { taskId },
  });

  const projectManagers = await prisma.projectMember.findMany({
    where: { projectId: task.projectId, role: "PROJECT_MANAGER" },
    select: { userId: true },
  });
  await NotificationServices.notifyMany({
    organizationId,
    recipientIds: [
      subtask.assigneeId,
      task.assigneeId,
      ...projectManagers.map((m) => m.userId),
    ],
    actorId: actorId ?? null,
    type: "SUBTASK_CREATED",
    title: "New subtask added",
    message: `Subtask "${subtask.title}" was added to "${task.title}".`,
    entityType: "TASK",
    entityId: taskId,
    link: `/projects/${task.projectId}/tasks/${taskId}`,
  });

  return subtask;
};

const updateSubtask = async (
  organizationId: string,
  taskId: string,
  subtaskId: string,
  payload: IUpdateSubtaskPayload,
  actorId?: string,
  user?: ITaskUser,
) => {
  if (!Object.keys(payload).length) {
    throw invalidField("body", "provide at least one field to update");
  }

  const subtask = await prisma.subTask.findFirst({
    where: {
      id: subtaskId,
      taskId,
      task: {
        organizationId,
        deletedAt: null,
        ...(user && buildTaskVisibilityScope(user)),
      },
    },
    select: {
      id: true,
      task: { select: { projectId: true, assigneeId: true } },
    },
  });
  if (!subtask) throw notFound();

  if (payload.assigneeId) {
    await assertActiveOrgMember(organizationId, payload.assigneeId);
  }

  const updated = await prisma.subTask.update({
    where: { id: subtaskId },
    data: {
      ...(payload.title !== undefined && { title: payload.title }),
      ...(payload.description !== undefined && {
        description: payload.description,
      }),
      ...(payload.isCompleted !== undefined && {
        isCompleted: payload.isCompleted,
      }),
      ...(payload.assigneeId !== undefined && {
        assigneeId: payload.assigneeId,
      }),
      ...(payload.position !== undefined && { position: payload.position }),
    },
    select: subtaskSelect,
  });

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: subtask.task.projectId,
    userId: actorId ?? null,
    action: "TASK.SUBTASK_UPDATED",
    entityType: "SUBTASK",
    entityId: subtaskId,
    description: `Updated subtask "${updated.title}"`,
    metadata: { taskId, updatedFields: Object.keys(payload) },
  });

  const projectManagers = await prisma.projectMember.findMany({
    where: { projectId: subtask.task.projectId, role: "PROJECT_MANAGER" },
    select: { userId: true },
  });
  await NotificationServices.notifyMany({
    organizationId,
    recipientIds: [
      updated.assigneeId,
      subtask.task.assigneeId,
      ...projectManagers.map((m) => m.userId),
    ],
    actorId: actorId ?? null,
    type: updated.isCompleted ? "SUBTASK_COMPLETED" : "SUBTASK_UPDATED",
    title: updated.isCompleted ? "Subtask completed" : "Subtask updated",
    message: `Subtask "${updated.title}" was updated.`,
    entityType: "TASK",
    entityId: taskId,
    link: `/projects/${subtask.task.projectId}/tasks/${taskId}`,
  });

  return updated;
};

const toggleSubtask = async (
  organizationId: string,
  taskId: string,
  subtaskId: string,
  actorId?: string,
  user?: ITaskUser,
) => {
  const subtask = await prisma.subTask.findFirst({
    where: {
      id: subtaskId,
      taskId,
      task: {
        organizationId,
        deletedAt: null,
        ...(user && buildTaskVisibilityScope(user)),
      },
    },
    select: {
      id: true,
      title: true,
      isCompleted: true,
      assigneeId: true,
      task: { select: { projectId: true, assigneeId: true } },
    },
  });
  if (!subtask) throw notFound();

  const updated = await prisma.subTask.update({
    where: { id: subtaskId },
    data: { isCompleted: !subtask.isCompleted },
    select: subtaskSelect,
  });

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: subtask.task.projectId,
    userId: actorId ?? null,
    action: "TASK.SUBTASK_TOGGLED",
    entityType: "SUBTASK",
    entityId: subtaskId,
    description: `${updated.isCompleted ? "Completed" : "Reopened"} subtask "${subtask.title}"`,
    metadata: { taskId, isCompleted: updated.isCompleted },
  });

  const projectManagers = await prisma.projectMember.findMany({
    where: { projectId: subtask.task.projectId, role: "PROJECT_MANAGER" },
    select: { userId: true },
  });
  await NotificationServices.notifyMany({
    organizationId,
    recipientIds: [
      updated.assigneeId,
      subtask.task.assigneeId,
      ...projectManagers.map((m) => m.userId),
    ],
    actorId: actorId ?? null,
    type: updated.isCompleted ? "SUBTASK_COMPLETED" : "SUBTASK_UPDATED",
    title: updated.isCompleted ? "Subtask completed" : "Subtask reopened",
    message: `${updated.isCompleted ? "Completed" : "Reopened"} subtask "${subtask.title}".`,
    entityType: "TASK",
    entityId: taskId,
    link: `/projects/${subtask.task.projectId}/tasks/${taskId}`,
  });

  return updated;
};

const deleteSubtask = async (
  organizationId: string,
  taskId: string,
  subtaskId: string,
  actorId?: string,
  user?: ITaskUser,
) => {
  const existing = await prisma.subTask.findFirst({
    where: {
      id: subtaskId,
      taskId,
      task: {
        organizationId,
        deletedAt: null,
        ...(user && buildTaskVisibilityScope(user)),
      },
    },
    select: { id: true, title: true, task: { select: { projectId: true } } },
  });
  if (!existing) throw notFound();

  const removed = await prisma.subTask.deleteMany({
    where: {
      id: subtaskId,
      taskId,
      task: { organizationId, deletedAt: null },
    },
  });
  if (removed.count === 0) throw notFound();

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: existing.task.projectId,
    userId: actorId ?? null,
    action: "TASK.SUBTASK_DELETED",
    entityType: "SUBTASK",
    entityId: subtaskId,
    description: `Deleted subtask "${existing.title}"`,
    metadata: { taskId },
  });

  return { id: subtaskId };
};

export const TaskServices = {
  createTask,
  getTasks,
  getTaskById,
  updateTask,
  deleteTask,
  moveTask,
  createSubtask,
  updateSubtask,
  toggleSubtask,
  deleteSubtask,
};
