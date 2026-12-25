import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { ActivityLogServices } from "@/app/modules/activity-logs/activity-logs.service";
import { emitToOrg, emitToProject } from "@/app/socket";
import { NotificationServices } from "../notifications/notifications.service";
import { triggerAutomations } from "../automations/automations.engine";
import AppError from "@/app/utils/AppError";
import { uploadCloudinary } from "@/app/utils/cloudinaryUtils";
import type { Prisma } from "@/generated/prisma/client";
import {
  ActivityVisibility,
  DeliverableStatus,
  type OrganizationRole,
  WorkspaceType,
} from "@/generated/prisma/enums";
import type {
  IDeliverableListQuery,
  IDeliverableUser,
  IReviewDeliverablePayload,
  ISubmitDeliverablePayload,
  IUploadDeliverableVersionPayload,
} from "./deliverables.interface";

const CLIENT_ORG_ROLES: OrganizationRole[] = [
  "CLIENT_APPROVER",
  "CLIENT_VIEWER",
];

const deliverableSelect = {
  id: true,
  organizationId: true,
  projectId: true,
  title: true,
  description: true,
  status: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  creator: { select: { id: true, name: true, avatar: true } },
  project: {
    select: {
      id: true,
      name: true,
      workspace: { select: { id: true, name: true, type: true } },
    },
  },
  versions: {
    orderBy: { versionNumber: "desc" },
    select: {
      id: true,
      versionNumber: true,
      fileUrl: true,
      fileName: true,
      changeNote: true,
      uploadedBy: true,
      createdAt: true,
      approvals: {
        orderBy: { reviewedAt: "desc" },
        select: {
          id: true,
          status: true,
          feedback: true,
          reviewedAt: true,
          reviewer: { select: { id: true, name: true, email: true } },
        },
      },
    },
  },
} satisfies Prisma.DeliverableSelect;

const notFound = () =>
  new AppError(
    httpStatus.NOT_FOUND,
    MESSAGES.COMMON.NOT_FOUND,
    ERROR_CODES.NOT_FOUND,
  );

const forbidden = (message?: string) =>
  new AppError(
    httpStatus.FORBIDDEN,
    message ?? MESSAGES.COMMON.FORBIDDEN,
    ERROR_CODES.FORBIDDEN,
  );

const resolveFileMetadata = async (
  file?: Express.Multer.File,
  fileUrl?: string,
  fileName?: string,
) => {
  if (file) {
    const uploaded = await uploadCloudinary(file.buffer);
    return {
      fileUrl: uploaded.secure_url,
      fileName: fileName ?? file.originalname,
    };
  }

  if (fileUrl && fileName) {
    return { fileUrl, fileName };
  }

  throw new AppError(
    httpStatus.BAD_REQUEST,
    "Either an uploaded file or both fileUrl and fileName are required.",
    ERROR_CODES.VALIDATION_ERROR,
  );
};

const buildVisibilityScope = (
  user: IDeliverableUser,
): Prisma.DeliverableWhereInput => {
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
  return { project: { deletedAt: null } };
};

const getDeliverableRecipientIds = async (
  organizationId: string,
  projectId: string,
): Promise<string[]> => {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId, deletedAt: null },
    select: {
      workspace: { select: { type: true } },
      members: { select: { userId: true, role: true } },
    },
  });
  if (!project) return [];

  const isClientWorkspace = project.workspace.type === WorkspaceType.CLIENT;
  const projectRecipients = project.members
    .filter((m) => {
      const isClientMember =
        m.role === "CLIENT_APPROVER" || m.role === "CLIENT_VIEWER";
      if (!isClientWorkspace && isClientMember) return false;
      return (
        m.role === "PROJECT_MANAGER" ||
        (isClientWorkspace && m.role === "CLIENT_APPROVER")
      );
    })
    .map((m) => m.userId);

  const orgManagers = await prisma.organizationMember.findMany({
    where: {
      organizationId,
      status: "ACTIVE",
      role: { in: ["ORG_ADMIN", "PROJECT_MANAGER"] },
    },
    select: { userId: true },
  });

  return [...projectRecipients, ...orgManagers.map((m) => m.userId)];
};

const submitDeliverable = async (
  user: IDeliverableUser,
  organizationId: string,
  payload: ISubmitDeliverablePayload,
  file?: Express.Multer.File,
) => {
  const project = await prisma.project.findFirst({
    where: { id: payload.projectId, organizationId, deletedAt: null },
    select: { id: true },
  });
  if (!project) throw notFound();

  const resolvedFile = await resolveFileMetadata(
    file,
    payload.fileUrl,
    payload.fileName,
  );

  const deliverable = await prisma.$transaction(async (tx) => {
    return tx.deliverable.create({
      data: {
        organizationId,
        projectId: payload.projectId,
        title: payload.title,
        description: payload.description,
        status: DeliverableStatus.SUBMITTED,
        createdBy: user.id,
        versions: {
          create: {
            versionNumber: 1,
            fileUrl: resolvedFile.fileUrl,
            fileName: resolvedFile.fileName,
            changeNote: payload.changeNote,
            uploadedBy: user.id,
          },
        },
      },
      select: deliverableSelect,
    });
  });

  emitToOrg(organizationId, "deliverable:updated", deliverable);
  emitToProject(deliverable.projectId, "deliverable:updated", deliverable);

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: deliverable.projectId,
    userId: user.id,
    action: "DELIVERABLE.SUBMITTED",
    entityType: "DELIVERABLE",
    entityId: deliverable.id,
    description: `Submitted deliverable "${deliverable.title}" (v1)`,
    metadata: {
      versionNumber: 1,
      fileName: resolvedFile.fileName,
    },
    visibility: ActivityVisibility.CLIENT_VISIBLE,
  });

  const recipientIds = await getDeliverableRecipientIds(
    organizationId,
    deliverable.projectId,
  );
  await NotificationServices.createAndEmitNotifications({
    organizationId,
    recipientIds,
    actorId: user.id,
    type: "DELIVERABLE_SUBMITTED",
    title: "Deliverable submitted",
    message: `"${deliverable.title}" (v1) was submitted for review.`,
    entityType: "DELIVERABLE",
    entityId: deliverable.id,
  });

  void triggerAutomations({
    organizationId,
    projectId: deliverable.projectId,
    triggerEvent: "DELIVERABLE_SUBMITTED",
    entityType: "DELIVERABLE",
    entityId: deliverable.id,
    actorId: user.id,
    entityData: {
      status: deliverable.status,
    },
  });

  return deliverable;
};

const uploadDeliverableVersion = async (
  user: IDeliverableUser,
  organizationId: string,
  deliverableId: string,
  payload: IUploadDeliverableVersionPayload,
  file?: Express.Multer.File,
) => {
  const existing = await prisma.deliverable.findFirst({
    where: { id: deliverableId, organizationId, project: { deletedAt: null } },
    select: { id: true },
  });
  if (!existing) throw notFound();

  const resolvedFile = await resolveFileMetadata(
    file,
    payload.fileUrl,
    payload.fileName,
  );

  const result = await prisma.$transaction(async (tx) => {
    const latest = await tx.deliverableVersion.aggregate({
      where: { deliverableId },
      _max: { versionNumber: true },
    });
    const nextVersion = (latest._max.versionNumber ?? 0) + 1;

    await tx.deliverableVersion.create({
      data: {
        deliverableId,
        versionNumber: nextVersion,
        fileUrl: resolvedFile.fileUrl,
        fileName: resolvedFile.fileName,
        changeNote: payload.changeNote,
        uploadedBy: user.id,
      },
    });

    const updated = await tx.deliverable.update({
      where: { id: deliverableId },
      data: { status: DeliverableStatus.SUBMITTED },
      select: deliverableSelect,
    });

    return { updated, nextVersion };
  });

  emitToOrg(organizationId, "deliverable:updated", result.updated);
  emitToProject(result.updated.projectId, "deliverable:updated", result.updated);

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: result.updated.projectId,
    userId: user.id,
    action: "DELIVERABLE.VERSION_UPLOADED",
    entityType: "DELIVERABLE",
    entityId: deliverableId,
    description: `Uploaded v${result.nextVersion} for deliverable "${result.updated.title}"`,
    metadata: {
      versionNumber: result.nextVersion,
      fileName: resolvedFile.fileName,
    },
    visibility: ActivityVisibility.CLIENT_VISIBLE,
  });

  const recipientIds = await getDeliverableRecipientIds(
    organizationId,
    result.updated.projectId,
  );
  await NotificationServices.createAndEmitNotifications({
    organizationId,
    recipientIds,
    actorId: user.id,
    type: "DELIVERABLE_SUBMITTED",
    title: "New deliverable version uploaded",
    message: `A new version of "${result.updated.title}" was submitted for review.`,
    entityType: "DELIVERABLE",
    entityId: result.updated.id,
  });

  return result.updated;
};

const getDeliverables = async (
  user: IDeliverableUser,
  organizationId: string,
  query: IDeliverableListQuery,
) => {
  const where: Prisma.DeliverableWhereInput = {
    organizationId,
    ...buildVisibilityScope(user),
    ...(query.projectId && { projectId: query.projectId }),
    ...(query.status && { status: query.status }),
  };

  const [data, total] = await Promise.all([
    prisma.deliverable.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { updatedAt: "desc" },
      select: deliverableSelect,
    }),
    prisma.deliverable.count({ where }),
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

const getDeliverableById = async (
  user: IDeliverableUser,
  organizationId: string,
  deliverableId: string,
) => {
  const deliverable = await prisma.deliverable.findFirst({
    where: {
      id: deliverableId,
      organizationId,
      ...buildVisibilityScope(user),
    },
    select: deliverableSelect,
  });
  if (!deliverable) throw notFound();

  return deliverable;
};

// Version lock: once a version has been reviewed, reject subsequent reviews on that version
const reviewDeliverable = async (
  user: IDeliverableUser,
  organizationId: string,
  deliverableId: string,
  payload: IReviewDeliverablePayload,
) => {
  const reviewResult = await prisma.$transaction(async (tx) => {
    const deliverable = await tx.deliverable.findFirst({
      where: {
        id: deliverableId,
        organizationId,
        ...buildVisibilityScope(user),
      },
      select: {
        id: true,
        createdBy: true,
        projectId: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          select: { id: true, versionNumber: true, uploadedBy: true },
        },
      },
    });
    if (!deliverable || deliverable.versions.length === 0) throw notFound();

    const targetVersion = payload.versionId
      ? deliverable.versions.find((v) => v.id === payload.versionId)
      : deliverable.versions[0];
    if (!targetVersion) throw notFound();

    if (targetVersion.id !== deliverable.versions[0].id) {
      throw new AppError(
        httpStatus.CONFLICT,
        "Review the latest version",
        ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    // Authors cannot approve or request changes on their own work
    if (
      deliverable.createdBy === user.id ||
      targetVersion.uploadedBy === user.id
    ) {
      throw forbidden("You cannot review your own deliverable.");
    }

    // Use the project-level role so an org CLIENT_APPROVER who is a project
    // CLIENT_VIEWER (or any non-approver) cannot approve deliverables.
    const projectMembership = await tx.projectMember.findUnique({
      where: {
        project_members_project_user_unique: {
          projectId: deliverable.projectId,
          userId: user.id,
        },
      },
      select: { role: true },
    });
    if (projectMembership?.role === "CLIENT_VIEWER") {
      throw forbidden("Client Viewers cannot review deliverables.");
    }
    const canReview =
      user.role === "ORG_ADMIN" ||
      projectMembership?.role === "CLIENT_APPROVER";
    if (!canReview) {
      throw forbidden("Only the project Client Approver can review deliverables.");
    }

    const existingApproval = await tx.approval.findFirst({
      where: { versionId: targetVersion.id },
      select: { id: true },
    });
    if (existingApproval) {
      throw new AppError(
        httpStatus.CONFLICT,
        MESSAGES.DELIVERABLE.ALREADY_DECIDED,
        ERROR_CODES.DELIVERABLE_ALREADY_DECIDED,
      );
    }

    await tx.approval.create({
      data: {
        deliverableId,
        versionId: targetVersion.id,
        reviewedBy: user.id,
        status: payload.status,
        feedback: payload.feedback,
      },
    });

    const nextDeliverableStatus =
      payload.status === "APPROVED"
        ? DeliverableStatus.APPROVED
        : DeliverableStatus.CHANGES_REQUESTED;

    const updated = await tx.deliverable.update({
      where: { id: deliverableId },
      data: { status: nextDeliverableStatus },
      select: deliverableSelect,
    });

    return { updated, targetVersion };
  });

  emitToOrg(organizationId, "deliverable:reviewed", reviewResult.updated);
  emitToProject(
    reviewResult.updated.projectId,
    "deliverable:reviewed",
    reviewResult.updated,
  );

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: reviewResult.updated.projectId,
    userId: user.id,
    action:
      payload.status === "APPROVED"
        ? "DELIVERABLE.APPROVED"
        : "DELIVERABLE.CHANGES_REQUESTED",
    entityType: "DELIVERABLE",
    entityId: deliverableId,
    description:
      payload.status === "APPROVED"
        ? `Approved deliverable "${reviewResult.updated.title}" (v${reviewResult.targetVersion.versionNumber})`
        : `Requested changes on deliverable "${reviewResult.updated.title}" (v${reviewResult.targetVersion.versionNumber})`,
    metadata: {
      versionId: reviewResult.targetVersion.id,
      versionNumber: reviewResult.targetVersion.versionNumber,
      status: payload.status,
    },
    visibility: ActivityVisibility.CLIENT_VISIBLE,
  });

  const isApproved = payload.status === "APPROVED";
  const projectMembers = await prisma.projectMember.findMany({
    where: {
      projectId: reviewResult.updated.projectId,
      role: { in: ["PROJECT_MANAGER", "MEMBER"] },
    },
    select: { userId: true },
  });

  await NotificationServices.notifyMany({
    organizationId,
    recipientIds: [
      reviewResult.updated.createdBy,
      ...projectMembers.map((m) => m.userId),
    ],
    actorId: user.id,
    type: isApproved
      ? "DELIVERABLE_APPROVED"
      : "DELIVERABLE_CHANGES_REQUESTED",
    title: isApproved
      ? "Deliverable approved"
      : "Changes requested on deliverable",
    message: isApproved
      ? `"${reviewResult.updated.title}" was approved.`
      : `"${reviewResult.updated.title}" requires changes.`,
    entityType: "DELIVERABLE",
    entityId: reviewResult.updated.id,
    link: `/projects/${reviewResult.updated.projectId}/deliverables`,
  });

  void triggerAutomations({
    organizationId,
    projectId: reviewResult.updated.projectId,
    triggerEvent: "DELIVERABLE_DECIDED",
    entityType: "DELIVERABLE",
    entityId: reviewResult.updated.id,
    actorId: user.id,
    entityData: {
      status: reviewResult.updated.status,
      decision: payload.status,
    },
  });

  return reviewResult.updated;
};

export const DeliverableServices = {
  submitDeliverable,
  uploadDeliverableVersion,
  getDeliverables,
  getDeliverableById,
  reviewDeliverable,
};
