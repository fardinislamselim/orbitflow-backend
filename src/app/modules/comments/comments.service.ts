import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { emitToOrg, emitToProject, emitToProjectInternal } from "@/app/socket";
import { NotificationServices } from "../notifications/notifications.service";
import AppError from "@/app/utils/AppError";
import type { Prisma } from "@/generated/prisma/client";
import {
  CommentVisibility,
  type OrganizationRole,
  WorkspaceType,
} from "@/generated/prisma/enums";
import type {
  ICommentListQuery,
  ICommentUser,
  ICreateCommentPayload,
  IToggleCommentVisibilityPayload,
  IUpdateCommentPayload,
} from "./comments.interface";

const CLIENT_ORG_ROLES: OrganizationRole[] = [
  "CLIENT_APPROVER",
  "CLIENT_VIEWER",
];
const MANAGER_ROLES: OrganizationRole[] = ["ORG_ADMIN", "PROJECT_MANAGER"];

const commentSelect = {
  id: true,
  organizationId: true,
  taskId: true,
  projectId: true,
  userId: true,
  parentId: true,
  content: true,
  visibility: true,
  editedAt: true,
  createdAt: true,
  updatedAt: true,
  author: { select: { id: true, name: true, email: true, avatar: true } },
} satisfies Prisma.CommentSelect;

const notFound = () =>
  new AppError(
    httpStatus.NOT_FOUND,
    MESSAGES.COMMON.NOT_FOUND,
    ERROR_CODES.NOT_FOUND,
  );

const assertTargetExists = async (
  user: ICommentUser,
  organizationId: string,
  taskId?: string,
  projectId?: string,
) => {
  const isClient = CLIENT_ORG_ROLES.includes(user.role);
  const isMember = user.role === "TEAM_MEMBER" || user.role === "ORG_MEMBER";

  if (taskId) {
    const task = await prisma.task.findFirst({
      where: {
        id: taskId,
        organizationId,
        deletedAt: null,
        project: {
          deletedAt: null,
          ...(isClient && {
            workspace: { type: WorkspaceType.CLIENT },
            members: { some: { userId: user.id } },
          }),
          ...(isMember && {
            members: { some: { userId: user.id } },
          }),
        },
      },
      select: { id: true, projectId: true },
    });
    if (!task) throw notFound();
    if (projectId && projectId !== task.projectId) {
      throw notFound();
    }
    return { projectId: task.projectId };
  }

  if (projectId) {
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        organizationId,
        deletedAt: null,
        ...(isClient && {
          workspace: { type: WorkspaceType.CLIENT },
          members: { some: { userId: user.id } },
        }),
        ...(isMember && {
          members: { some: { userId: user.id } },
        }),
      },
      select: { id: true },
    });
    if (!project) throw notFound();
  }

  return { projectId };
};

const createComment = async (
  user: ICommentUser,
  organizationId: string,
  payload: ICreateCommentPayload,
) => {
  const { projectId } = await assertTargetExists(
    user,
    organizationId,
    payload.taskId,
    payload.projectId,
  );

  // Client roles can only post CLIENT_VISIBLE comments
  const visibility = CLIENT_ORG_ROLES.includes(user.role)
    ? CommentVisibility.CLIENT_VISIBLE
    : payload.visibility;

  if (payload.parentId) {
    const isClient = CLIENT_ORG_ROLES.includes(user.role);
    const parent = await prisma.comment.findFirst({
      where: {
        id: payload.parentId,
        organizationId,
        deletedAt: null,
        projectId: projectId ?? null,
        taskId: payload.taskId ?? null,
        ...(isClient && { visibility: CommentVisibility.CLIENT_VISIBLE }),
      },
      select: { id: true },
    });
    if (!parent) throw notFound();
  }

  const created = await prisma.comment.create({
    data: {
      organizationId,
      taskId: payload.taskId,
      projectId,
      userId: user.id,
      parentId: payload.parentId,
      content: payload.content,
      visibility,
    },
    select: commentSelect,
  });

  if (created.visibility === CommentVisibility.INTERNAL) {
    if (created.projectId) {
      emitToProjectInternal(created.projectId, "comment:created", created);
    }
  } else {
    emitToOrg(organizationId, "comment:created", created);
    if (created.projectId) {
      emitToProject(created.projectId, "comment:created", created);
    }
  }

  // Extract @mentions and notify matched active org members (never notify CLIENT users for INTERNAL comments)
  if (payload.content.includes("@")) {
    const members = await prisma.organizationMember.findMany({
      where: { organizationId, status: "ACTIVE" },
      select: {
        userId: true,
        role: true,
        user: { select: { name: true } },
      },
    });
    const lowerContent = payload.content.toLowerCase();
    const mentionedIds = members
      .filter((m) => {
        if (
          created.visibility === CommentVisibility.INTERNAL &&
          CLIENT_ORG_ROLES.includes(m.role)
        ) {
          return false;
        }
        return lowerContent.includes(`@${m.user.name.toLowerCase()}`);
      })
      .map((m) => m.userId);

    if (mentionedIds.length > 0) {
      await NotificationServices.createAndEmitNotifications({
        organizationId,
        recipientIds: mentionedIds,
        actorId: user.id,
        type: "COMMENT_MENTION",
        title: "You were mentioned in a comment",
        message: `${created.author.name} mentioned you in a comment.`,
        entityType: "COMMENT",
        entityId: created.id,
      });
    }
  }

  return created;
};

const getComments = async (
  user: ICommentUser,
  organizationId: string,
  query: ICommentListQuery,
) => {
  await assertTargetExists(user, organizationId, query.taskId, query.projectId);

  const isClient = CLIENT_ORG_ROLES.includes(user.role);
  const where: Prisma.CommentWhereInput = {
    organizationId,
    deletedAt: null,
    ...(query.taskId && { taskId: query.taskId }),
    ...(query.projectId && { projectId: query.projectId }),
    // Server-side enforcement: never expose INTERNAL comments to client roles
    ...(isClient && { visibility: CommentVisibility.CLIENT_VISIBLE }),
  };

  const [data, total] = await Promise.all([
    prisma.comment.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { createdAt: "asc" },
      select: commentSelect,
    }),
    prisma.comment.count({ where }),
  ]);

  return {
    data,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPage: Math.ceil(total / query.limit),
    },
  };
};

const assertAuthorOrManager = (
  authorId: string,
  user: ICommentUser,
  errorMessage: string,
) => {
  if (authorId !== user.id && !MANAGER_ROLES.includes(user.role)) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      errorMessage,
      ERROR_CODES.FORBIDDEN,
    );
  }
};

const updateComment = async (
  user: ICommentUser,
  organizationId: string,
  commentId: string,
  payload: IUpdateCommentPayload,
) => {
  const comment = await prisma.comment.findFirst({
    where: { id: commentId, organizationId, deletedAt: null },
    select: { id: true, userId: true },
  });
  if (!comment) throw notFound();

  assertAuthorOrManager(comment.userId, user, MESSAGES.COMMENT.EDIT_FORBIDDEN);

  return prisma.comment.update({
    where: { id: commentId },
    data: {
      content: payload.content,
      editedAt: new Date(),
    },
    select: commentSelect,
  });
};

const toggleVisibility = async (
  organizationId: string,
  commentId: string,
  payload: IToggleCommentVisibilityPayload,
) => {
  const comment = await prisma.comment.findFirst({
    where: { id: commentId, organizationId, deletedAt: null },
    select: { id: true, visibility: true },
  });
  if (!comment) throw notFound();

  const nextVisibility =
    payload.visibility ??
    (comment.visibility === CommentVisibility.INTERNAL
      ? CommentVisibility.CLIENT_VISIBLE
      : CommentVisibility.INTERNAL);

  return prisma.comment.update({
    where: { id: commentId },
    data: { visibility: nextVisibility },
    select: commentSelect,
  });
};

const deleteComment = async (
  user: ICommentUser,
  organizationId: string,
  commentId: string,
) => {
  const comment = await prisma.comment.findFirst({
    where: { id: commentId, organizationId, deletedAt: null },
    select: { id: true, userId: true },
  });
  if (!comment) throw notFound();

  assertAuthorOrManager(comment.userId, user, MESSAGES.COMMENT.EDIT_FORBIDDEN);

  const deletedAt = new Date();
  await prisma.comment.update({
    where: { id: commentId },
    data: { deletedAt },
  });

  return { id: commentId, deletedAt };
};

export const CommentServices = {
  createComment,
  getComments,
  updateComment,
  toggleVisibility,
  deleteComment,
};
