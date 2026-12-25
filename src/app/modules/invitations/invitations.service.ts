import crypto from "node:crypto";
import httpStatus from "http-status";
import config from "@/app/config";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import logger from "@/app/lib/logger";
import prisma from "@/app/lib/prisma";
import { ActivityLogServices } from "@/app/modules/activity-logs/activity-logs.service";
import { NotificationServices } from "@/app/modules/notifications/notifications.service";
import AppError from "@/app/utils/AppError";
import { formatTimestamp } from "@/app/utils/formatTimestamp";
import { generateToken } from "@/app/utils/jwt";
import { generateHashPassword } from "@/app/utils/password";
import { sentEmail } from "@/app/utils/sentEmail";
import {
  AuthProvider,
  InvitationStatus,
  InvitationType,
  MemberStatus,
  OrganizationRole,
  type Prisma,
  WorkspaceType,
} from "@/generated/prisma/client";
import type {
  IAcceptInvitationPayload,
  IListInvitationsQuery,
  ISendInvitationPayload,
} from "./invitations.validation";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CLIENT_ROLES: OrganizationRole[] = [
  OrganizationRole.CLIENT_APPROVER,
  OrganizationRole.CLIENT_VIEWER,
];

// Never expose tokenHash in API responses
const invitationSelect = {
  id: true,
  organizationId: true,
  workspaceId: true,
  email: true,
  role: true,
  invitationType: true,
  status: true,
  invitedBy: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
  createdAt: true,
  updatedAt: true,
  organization: {
    select: { id: true, name: true, slug: true },
  },
  workspace: {
    select: { id: true, name: true, type: true },
  },
  inviter: {
    select: { id: true, name: true, email: true },
  },
} satisfies Prisma.InvitationSelect;

const hashToken = (rawToken: string): string =>
  crypto.createHash("sha256").update(rawToken).digest("hex");

const generateInvitationToken = () => {
  const rawToken = crypto.randomBytes(32).toString("hex");
  return {
    rawToken,
    tokenHash: hashToken(rawToken),
  };
};

const sendInvitationEmailSafely = async (params: {
  to: string;
  inviterName: string;
  organizationName: string;
  workspaceName?: string | null;
  role: OrganizationRole;
  rawToken: string;
  expiresAt: Date;
}) => {
  const acceptUrl = `${config.frontendUrl}/accept-invitation?token=${params.rawToken}`;
  try {
    await sentEmail(
      "invitationSent.ejs",
      {
        inviterName: params.inviterName,
        organizationName: params.organizationName,
        workspaceName: params.workspaceName ?? null,
        role: params.role,
        acceptUrl,
        expiresAt: formatTimestamp(params.expiresAt),
      },
      params.to,
      `You're invited to join ${params.organizationName} on OrbitFlow`,
    );
  } catch (error) {
    logger.warn(`Failed to send invitation email to ${params.to}:`, error);
  }
};

const sendInvitation = async (
  organizationId: string,
  inviterId: string,
  inviterOrgRole: OrganizationRole | undefined,
  payload: ISendInvitationPayload,
) => {
  if (
    inviterOrgRole !== OrganizationRole.ORG_ADMIN &&
    payload.role === OrganizationRole.ORG_ADMIN
  ) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Only organization administrators can invite another ORG_ADMIN.",
      ERROR_CODES.FORBIDDEN,
    );
  }

  const normalizedEmail = payload.email.toLowerCase().trim();

  const [organization, inviter, existingUser, workspace] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, name: true },
    }),
    prisma.user.findUnique({
      where: { id: inviterId },
      select: { id: true, name: true },
    }),
    prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    }),
    payload.workspaceId
      ? prisma.workspace.findFirst({
          where: { id: payload.workspaceId, organizationId },
          select: { id: true, name: true, type: true },
        })
      : Promise.resolve(null),
  ]);

  if (!organization || !inviter) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      MESSAGES.COMMON.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
    );
  }

  if (payload.workspaceId && !workspace) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "Target workspace not found in this organization.",
      ERROR_CODES.NOT_FOUND,
    );
  }

  if (
    workspace?.type === WorkspaceType.INTERNAL &&
    CLIENT_ROLES.includes(payload.role)
  ) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Client-role invitations cannot target an INTERNAL workspace.",
      ERROR_CODES.CLIENT_SCOPE_DENIED,
    );
  }

  if (existingUser) {
    const existingMember = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId,
          userId: existingUser.id,
        },
      },
      select: { status: true },
    });
    if (existingMember?.status === MemberStatus.ACTIVE) {
      throw new AppError(
        httpStatus.CONFLICT,
        "User is already an active member of this organization.",
        ERROR_CODES.DUPLICATE_ENTRY,
      );
    }
  }

  const existingPending = await prisma.invitation.findFirst({
    where: {
      organizationId,
      email: normalizedEmail,
      status: InvitationStatus.PENDING,
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });
  if (existingPending) {
    throw new AppError(
      httpStatus.CONFLICT,
      "An active pending invitation already exists for this email.",
      ERROR_CODES.DUPLICATE_ENTRY,
    );
  }

  const { rawToken, tokenHash } = generateInvitationToken();
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
  const invitationType = CLIENT_ROLES.includes(payload.role)
    ? InvitationType.CLIENT
    : InvitationType.MEMBER;

  const invitation = await prisma.invitation.create({
    data: {
      organizationId,
      workspaceId: payload.workspaceId,
      email: normalizedEmail,
      role: payload.role,
      invitationType,
      status: InvitationStatus.PENDING,
      tokenHash,
      invitedBy: inviterId,
      expiresAt,
    },
    select: invitationSelect,
  });

  await sendInvitationEmailSafely({
    to: normalizedEmail,
    inviterName: inviter.name,
    organizationName: organization.name,
    workspaceName: workspace?.name,
    role: payload.role,
    rawToken,
    expiresAt,
  });

  await ActivityLogServices.recordActivity({
    organizationId,
    userId: inviterId,
    action: "INVITATION.SENT",
    entityType: "INVITATION",
    entityId: invitation.id,
    description: `Invited ${normalizedEmail} as ${payload.role}`,
    metadata: {
      email: normalizedEmail,
      role: payload.role,
      workspaceId: payload.workspaceId ?? null,
      invitationType,
    },
  });

  const existingInvitedUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });
  if (existingInvitedUser) {
    await NotificationServices.createAndEmitNotifications({
      organizationId,
      recipientIds: [existingInvitedUser.id],
      actorId: inviterId,
      type: "INVITATION_RECEIVED",
      title: `Invited to ${organization.name}`,
      message: `${inviter.name} invited you to join ${organization.name} as ${payload.role}.`,
      entityType: "INVITATION",
      entityId: invitation.id,
    });
  }

  return invitation;
};

const listInvitations = async (
  organizationId: string,
  query: IListInvitationsQuery,
) => {
  const where: Prisma.InvitationWhereInput = {
    organizationId,
    ...(query.status && { status: query.status }),
  };

  const [data, total] = await Promise.all([
    prisma.invitation.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { createdAt: "desc" },
      select: invitationSelect,
    }),
    prisma.invitation.count({ where }),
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

const assertInvitationUsable = (invitation: {
  status: InvitationStatus;
  expiresAt: Date;
  revokedAt: Date | null;
  acceptedAt: Date | null;
}) => {
  if (invitation.status === InvitationStatus.REVOKED || invitation.revokedAt) {
    throw new AppError(
      httpStatus.GONE,
      "This invitation has been revoked by an administrator.",
      ERROR_CODES.INVALID_TOKEN,
    );
  }
  if (
    invitation.status === InvitationStatus.ACCEPTED ||
    invitation.acceptedAt
  ) {
    throw new AppError(
      httpStatus.CONFLICT,
      "This invitation has already been accepted.",
      ERROR_CODES.DUPLICATE_ENTRY,
    );
  }
  if (
    invitation.status === InvitationStatus.EXPIRED ||
    invitation.expiresAt <= new Date()
  ) {
    throw new AppError(
      httpStatus.GONE,
      "This invitation has expired. Please request a new one.",
      ERROR_CODES.TOKEN_EXPIRED,
    );
  }
};

const verifyInvitationToken = async (rawToken: string) => {
  const tokenHash = hashToken(rawToken);
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash },
    select: invitationSelect,
  });

  if (!invitation) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "Invitation not found or invalid link.",
      ERROR_CODES.NOT_FOUND,
    );
  }

  assertInvitationUsable(invitation);

  const existingAccount = await prisma.user.findUnique({
    where: { email: invitation.email },
    select: { id: true },
  });

  const userExists = Boolean(existingAccount);

  return {
    ...invitation,
    organizationName: invitation.organization.name,
    inviterName: invitation.inviter?.name ?? null,
    userExists,
    accountExists: userExists,
  };
};

const acceptInvitation = async (
  payload: IAcceptInvitationPayload,
  authenticatedEmail?: string,
) => {
  const tokenHash = hashToken(payload.token);

  const result = await prisma.$transaction(async (tx) => {
    const invitation = await tx.invitation.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        organizationId: true,
        workspaceId: true,
        email: true,
        role: true,
        invitedBy: true,
        status: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        organization: { select: { id: true, name: true, slug: true } },
        workspace: { select: { id: true, name: true, type: true } },
      },
    });

    if (!invitation) {
      throw new AppError(
        httpStatus.NOT_FOUND,
        "Invitation not found or invalid link.",
        ERROR_CODES.NOT_FOUND,
      );
    }

    assertInvitationUsable(invitation);

    if (
      authenticatedEmail &&
      authenticatedEmail.toLowerCase().trim() !== invitation.email.toLowerCase()
    ) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "This invitation was issued for a different email address.",
        ERROR_CODES.FORBIDDEN,
      );
    }

    let user = await tx.user.findUnique({
      where: { email: invitation.email },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        emailVerified: true,
        tokenVersion: true,
      },
    });

    let isNewUser = false;

    if (!user) {
      if (!payload.name || !payload.password) {
        throw new AppError(
          httpStatus.BAD_REQUEST,
          "Name and password are required to create your account.",
          ERROR_CODES.VALIDATION_ERROR,
        );
      }

      isNewUser = true;
      const hashedPassword = await generateHashPassword(payload.password);
      user = await tx.user.create({
        data: {
          name: payload.name,
          email: invitation.email,
          password: hashedPassword,
          emailVerified: true,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          emailVerified: true,
          tokenVersion: true,
        },
      });

      await tx.authAccount.create({
        data: {
          userId: user.id,
          provider: AuthProvider.CREDENTIALS,
          providerAccountId: user.id,
        },
      });
    }

    const existingOrgMember = await tx.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: invitation.organizationId,
          userId: user.id,
        },
      },
      select: { id: true, status: true },
    });

    if (!existingOrgMember || existingOrgMember.status !== MemberStatus.ACTIVE) {
      const [subscription, activeMemberCount] = await Promise.all([
        tx.subscription.findUnique({
          where: { organizationId: invitation.organizationId },
          select: { memberLimit: true },
        }),
        tx.organizationMember.count({
          where: {
            organizationId: invitation.organizationId,
            status: MemberStatus.ACTIVE,
          },
        }),
      ]);

      if (activeMemberCount >= (subscription?.memberLimit ?? 5)) {
        throw new AppError(
          httpStatus.FORBIDDEN,
          "Member limit reached",
          ERROR_CODES.PLAN_QUOTA_EXCEEDED,
        );
      }
    }

    if (existingOrgMember) {
      await tx.organizationMember.update({
        where: { id: existingOrgMember.id },
        data: { role: invitation.role, status: MemberStatus.ACTIVE },
      });
    } else {
      await tx.organizationMember.create({
        data: {
          organizationId: invitation.organizationId,
          userId: user.id,
          role: invitation.role,
          status: MemberStatus.ACTIVE,
        },
      });
    }

    if (invitation.workspaceId) {
      const existingWsMember = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: invitation.workspaceId,
            userId: user.id,
          },
        },
        select: { id: true },
      });
      if (!existingWsMember) {
        await tx.workspaceMember.create({
          data: {
            workspaceId: invitation.workspaceId,
            organizationId: invitation.organizationId,
            userId: user.id,
          },
        });
      }
    }

    await tx.invitation.update({
      where: { id: invitation.id },
      data: {
        status: InvitationStatus.ACCEPTED,
        acceptedAt: new Date(),
      },
    });

    return {
      user,
      isNewUser,
      role: invitation.role,
      invitedBy: invitation.invitedBy,
      organization: invitation.organization,
      workspace: invitation.workspace,
    };
  });

  await ActivityLogServices.recordActivity({
    organizationId: result.organization.id,
    userId: result.user.id,
    action: "INVITATION.ACCEPTED",
    entityType: "INVITATION",
    entityId: result.user.id,
    description: `${result.user.name} (${result.user.email}) accepted invitation as ${result.role}`,
    metadata: {
      email: result.user.email,
      role: result.role,
      workspaceId: result.workspace?.id ?? null,
    },
  });

  const orgAdmins = await prisma.organizationMember.findMany({
    where: {
      organizationId: result.organization.id,
      role: OrganizationRole.ORG_ADMIN,
      status: MemberStatus.ACTIVE,
    },
    select: { userId: true },
  });

  await Promise.all([
    NotificationServices.createAndEmitNotifications({
      organizationId: result.organization.id,
      recipientIds: [
        result.invitedBy,
        ...orgAdmins.map((admin) => admin.userId),
      ],
      actorId: result.user.id,
      type: "MEMBER_JOINED",
      title: "New member joined",
      message: `${result.user.name} (${result.user.email}) joined ${result.organization.name} as ${result.role}.`,
      entityType: "ORGANIZATION",
      entityId: result.organization.id,
    }),
    NotificationServices.createAndEmitNotifications({
      organizationId: result.organization.id,
      recipientIds: [result.user.id],
      actorId: result.invitedBy,
      type: "INVITATION_ACCEPTED",
      title: `Welcome to ${result.organization.name}`,
      message: `You joined ${result.organization.name} as ${result.role}.`,
      entityType: "ORGANIZATION",
      entityId: result.organization.id,
    }),
  ]);

  if (!result.isNewUser) {
    return {
      requiresLogin: true as const,
      role: result.role,
      organization: result.organization,
      workspace: result.workspace,
    };
  }

  const jwtPayload = {
    userId: result.user.id,
    email: result.user.email,
    name: result.user.name,
    role: result.user.role,
    tokenVersion: result.user.tokenVersion,
  };

  const [accessToken, refreshToken] = await Promise.all([
    generateToken(
      jwtPayload,
      config.jwt.accessSecret,
      config.jwt.accessExpiresIn,
    ),
    generateToken(
      { ...jwtPayload, jti: crypto.randomUUID() },
      config.jwt.refreshSecret,
      config.jwt.refreshExpiresIn,
    ),
  ]);

  return {
    accessToken,
    refreshToken,
    user: result.user,
    role: result.role,
    organization: result.organization,
    workspace: result.workspace,
  };
};

const resendInvitation = async (
  organizationId: string,
  invitationId: string,
  actorId?: string,
) => {
  const existing = await prisma.invitation.findFirst({
    where: { id: invitationId, organizationId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      organization: { select: { name: true } },
      workspace: { select: { name: true } },
      inviter: { select: { name: true } },
    },
  });

  if (!existing) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      MESSAGES.COMMON.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
    );
  }
  if (existing.status === InvitationStatus.ACCEPTED) {
    throw new AppError(
      httpStatus.CONFLICT,
      "Cannot resend an already accepted invitation.",
      ERROR_CODES.DUPLICATE_ENTRY,
    );
  }
  if (existing.status === InvitationStatus.REVOKED) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Cannot resend a revoked invitation.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const { rawToken, tokenHash } = generateInvitationToken();
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

  const updated = await prisma.invitation.update({
    where: { id: invitationId },
    data: {
      tokenHash,
      expiresAt,
      status: InvitationStatus.PENDING,
    },
    select: invitationSelect,
  });

  await sendInvitationEmailSafely({
    to: existing.email,
    inviterName: existing.inviter.name,
    organizationName: existing.organization.name,
    workspaceName: existing.workspace?.name,
    role: existing.role,
    rawToken,
    expiresAt,
  });

  await ActivityLogServices.recordActivity({
    organizationId,
    userId: actorId ?? null,
    action: "INVITATION.RESENT",
    entityType: "INVITATION",
    entityId: updated.id,
    description: `Resent invitation to ${existing.email}`,
    metadata: {
      email: existing.email,
      role: existing.role,
    },
  });

  return updated;
};

const revokeInvitation = async (
  organizationId: string,
  invitationId: string,
  actorId?: string,
) => {
  const existing = await prisma.invitation.findFirst({
    where: { id: invitationId, organizationId },
    select: { id: true, email: true, role: true, status: true },
  });

  if (!existing) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      MESSAGES.COMMON.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
    );
  }
  if (existing.status === InvitationStatus.ACCEPTED) {
    throw new AppError(
      httpStatus.CONFLICT,
      "Cannot revoke an already accepted invitation.",
      ERROR_CODES.DUPLICATE_ENTRY,
    );
  }
  if (existing.status === InvitationStatus.REVOKED) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Invitation is already revoked.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const revoked = await prisma.invitation.update({
    where: { id: invitationId },
    data: {
      status: InvitationStatus.REVOKED,
      revokedAt: new Date(),
    },
    select: invitationSelect,
  });

  await ActivityLogServices.recordActivity({
    organizationId,
    userId: actorId ?? null,
    action: "INVITATION.REVOKED",
    entityType: "INVITATION",
    entityId: revoked.id,
    description: `Revoked invitation for ${existing.email}`,
    metadata: {
      email: existing.email,
      role: existing.role,
    },
  });

  return revoked;
};

export const invitationsServices = {
  sendInvitation,
  listInvitations,
  verifyInvitationToken,
  acceptInvitation,
  resendInvitation,
  revokeInvitation,
};
