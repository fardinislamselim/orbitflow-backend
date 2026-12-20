import httpStatus from "http-status";
import {
  MemberStatus,
  OrganizationRole,
  Prisma,
} from "../../../generated/prisma/client";
import { ERROR_CODES, MESSAGES } from "../../constants";
import prisma from "../../lib/prisma";
import AppError from "../../utils/AppError";
import type {
  CreateOrganizationInput,
  UpdateOrganizationInput,
} from "./interface";

const organizationSelect = {
  id: true,
  name: true,
  slug: true,
  logo: true,
  description: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.OrganizationSelect;

const toSlug = (name: string): string => {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  return slug || "organization";
};

export const assertOrganizationAdmin = async (
  organizationId: string,
  userId: string,
) => {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });
  if (!organization) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      MESSAGES.COMMON.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
    );
  }

  const membership = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true, status: true },
  });
  if (!membership || membership.status !== MemberStatus.ACTIVE) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      MESSAGES.ORG.TENANT_ACCESS_DENIED,
      ERROR_CODES.TENANT_ACCESS_DENIED,
    );
  }
  if (membership.role !== OrganizationRole.ORG_ADMIN) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      MESSAGES.COMMON.FORBIDDEN,
      ERROR_CODES.FORBIDDEN,
    );
  }
};

const runMembershipTransaction = async <T>(
  callback: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> => {
  try {
    return await prisma.$transaction(callback, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      throw new AppError(
        httpStatus.CONFLICT,
        "The organization membership changed concurrently. Please retry.",
        ERROR_CODES.VERSION_CONFLICT,
      );
    }
    throw error;
  }
};

export const createOrganization = async (
  input: CreateOrganizationInput,
  userId: string,
) => {
  const baseSlug = toSlug(input.name);

  for (let suffix = 1; suffix <= 100; suffix += 1) {
    const slug = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
    try {
      return await prisma.organization.create({
        data: {
          ...input,
          slug,
          createdById: userId,
          members: {
            create: {
              userId,
              role: OrganizationRole.ORG_ADMIN,
              status: MemberStatus.ACTIVE,
            },
          },
        },
        select: organizationSelect,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        continue;
      }
      throw error;
    }
  }

  throw new AppError(
    httpStatus.CONFLICT,
    "Could not generate a unique organization slug.",
    ERROR_CODES.DUPLICATE_ENTRY,
  );
};

export const getMyOrganizations = async (userId: string) => {
  const organizations = await prisma.organization.findMany({
    where: {
      members: { some: { userId, status: MemberStatus.ACTIVE } },
    },
    orderBy: { createdAt: "asc" },
    select: {
      ...organizationSelect,
      members: {
        where: { userId, status: MemberStatus.ACTIVE },
        select: { role: true },
      },
    },
  });

  return organizations.map(({ members, ...organization }) => ({
    ...organization,
    role: members[0].role,
  }));
};

export const updateOrganization = async (
  organizationId: string,
  userId: string,
  input: UpdateOrganizationInput,
) => {
  await assertOrganizationAdmin(organizationId, userId);

  return prisma.organization.update({
    where: { id: organizationId },
    data: input,
    select: organizationSelect,
  });
};

export const updateMemberRole = async (
  organizationId: string,
  actingUserId: string,
  targetUserId: string,
  role: OrganizationRole,
) =>
  runMembershipTransaction(async (tx) => {
    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { id: true },
    });
    if (!organization) {
      throw new AppError(
        httpStatus.NOT_FOUND,
        MESSAGES.COMMON.NOT_FOUND,
        ERROR_CODES.NOT_FOUND,
      );
    }

    const actingMember = await tx.organizationMember.findUnique({
      where: {
        organizationId_userId: { organizationId, userId: actingUserId },
      },
      select: { role: true, status: true },
    });
    if (!actingMember || actingMember.status !== MemberStatus.ACTIVE) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        MESSAGES.ORG.TENANT_ACCESS_DENIED,
        ERROR_CODES.TENANT_ACCESS_DENIED,
      );
    }
    if (actingMember.role !== OrganizationRole.ORG_ADMIN) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        MESSAGES.COMMON.FORBIDDEN,
        ERROR_CODES.FORBIDDEN,
      );
    }

    const targetMember = await tx.organizationMember.findUnique({
      where: {
        organizationId_userId: { organizationId, userId: targetUserId },
      },
      select: { role: true, status: true },
    });
    if (!targetMember) {
      throw new AppError(
        httpStatus.NOT_FOUND,
        "Organization member not found.",
        ERROR_CODES.NOT_FOUND,
      );
    }

    if (
      targetMember.status === MemberStatus.ACTIVE &&
      targetMember.role === OrganizationRole.ORG_ADMIN &&
      role !== OrganizationRole.ORG_ADMIN
    ) {
      const adminCount = await tx.organizationMember.count({
        where: {
          organizationId,
          role: OrganizationRole.ORG_ADMIN,
          status: MemberStatus.ACTIVE,
        },
      });
      if (adminCount <= 1) {
        throw new AppError(
          httpStatus.CONFLICT,
          MESSAGES.ORG.LAST_ADMIN_ERROR,
          ERROR_CODES.LAST_ADMIN_PROTECTED,
        );
      }
    }

    return tx.organizationMember.update({
      where: {
        organizationId_userId: { organizationId, userId: targetUserId },
      },
      data: { role },
      select: {
        organizationId: true,
        userId: true,
        role: true,
        status: true,
        joinedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  });

export const removeOrganizationMember = async (
  organizationId: string,
  actingUserId: string,
  targetUserId: string,
) =>
  runMembershipTransaction(async (tx) => {
    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { id: true },
    });
    if (!organization) {
      throw new AppError(
        httpStatus.NOT_FOUND,
        MESSAGES.COMMON.NOT_FOUND,
        ERROR_CODES.NOT_FOUND,
      );
    }

    const actingMember = await tx.organizationMember.findUnique({
      where: {
        organizationId_userId: { organizationId, userId: actingUserId },
      },
      select: { role: true, status: true },
    });
    if (!actingMember || actingMember.status !== MemberStatus.ACTIVE) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        MESSAGES.ORG.TENANT_ACCESS_DENIED,
        ERROR_CODES.TENANT_ACCESS_DENIED,
      );
    }
    if (actingMember.role !== OrganizationRole.ORG_ADMIN) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        MESSAGES.COMMON.FORBIDDEN,
        ERROR_CODES.FORBIDDEN,
      );
    }

    const targetMember = await tx.organizationMember.findUnique({
      where: {
        organizationId_userId: { organizationId, userId: targetUserId },
      },
      select: { role: true, status: true },
    });
    if (!targetMember) {
      throw new AppError(
        httpStatus.NOT_FOUND,
        "Organization member not found.",
        ERROR_CODES.NOT_FOUND,
      );
    }

    if (
      targetMember.status === MemberStatus.ACTIVE &&
      targetMember.role === OrganizationRole.ORG_ADMIN
    ) {
      const adminCount = await tx.organizationMember.count({
        where: {
          organizationId,
          role: OrganizationRole.ORG_ADMIN,
          status: MemberStatus.ACTIVE,
        },
      });
      if (adminCount <= 1) {
        throw new AppError(
          httpStatus.CONFLICT,
          MESSAGES.ORG.LAST_ADMIN_ERROR,
          ERROR_CODES.LAST_ADMIN_PROTECTED,
        );
      }
    }

    return tx.organizationMember.delete({
      where: {
        organizationId_userId: { organizationId, userId: targetUserId },
      },
      select: {
        id: true,
        organizationId: true,
        userId: true,
        role: true,
        status: true,
        joinedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  });
