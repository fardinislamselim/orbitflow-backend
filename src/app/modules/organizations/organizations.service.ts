import httpStatus from "http-status";
import {
	MemberStatus,
	OrganizationRole,
	Prisma,
} from "@/generated/prisma/client";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import logger from "@/app/lib/logger";
import { sendEmail } from "@/app/lib/mailer";
import prisma from "@/app/lib/prisma";
import AppError from "@/app/utils/AppError";
import { uploadCloudinary } from "@/app/utils/cloudinaryUtils";
import type {
	CreateOrganizationInput,
	UpdateOrganizationInput,
} from "./organizations.interface";

const organizationSelect = {
	id: true,
	name: true,
	logo: true,
	description: true,
	createdBy: true,
	createdAt: true,
	updatedAt: true,
} satisfies Prisma.OrganizationSelect;

// Non-blocking notification helper so SMTP issues never fail membership mutations
const notifyMemberSafely = async (
	email: string,
	subject: string,
	html: string,
): Promise<void> => {
	try {
		await sendEmail(email, subject, html);
	} catch (error) {
		logger.warn(`Failed to send organization notification to ${email}:`, error);
	}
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
	logoBuffer?: Buffer,
) => {
	let logoUrl = input.logo ?? null;
	if (logoBuffer) {
		const uploaded = await uploadCloudinary(logoBuffer);
		logoUrl = uploaded.secure_url;
	}

	return prisma.$transaction(async (tx) => {
		return tx.organization.create({
			data: {
				name: input.name,
				description: input.description,
				logo: logoUrl,
				createdBy: userId,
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
	});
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
				select: { role: true, status: true, joinedAt: true },
			},
		},
	});

	return organizations.map(({ members, ...organization }) => ({
		...organization,
		role: members[0]?.role,
		membership: members[0],
	}));
};

export const updateOrganization = async (
	organizationId: string,
	userId: string,
	input: UpdateOrganizationInput,
	logoBuffer?: Buffer,
) => {
	await assertOrganizationAdmin(organizationId, userId);

	let logoUrl = input.logo;
	if (logoBuffer) {
		const uploaded = await uploadCloudinary(logoBuffer);
		logoUrl = uploaded.secure_url;
	}

	const data: Prisma.OrganizationUpdateInput = {
		...(input.name !== undefined && { name: input.name }),
		...(input.description !== undefined && { description: input.description }),
		...(logoUrl !== undefined && { logo: logoUrl }),
	};

	if (Object.keys(data).length === 0) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"At least one organization field or logo must be provided.",
			ERROR_CODES.VALIDATION_ERROR,
		);
	}

	return prisma.organization.update({
		where: { id: organizationId },
		data,
		select: organizationSelect,
	});
};

export const updateMemberRole = async (
	organizationId: string,
	actingUserId: string,
	targetUserId: string,
	role: OrganizationRole,
) => {
	const updated = await runMembershipTransaction(async (tx) => {
		const organization = await tx.organization.findUnique({
			where: { id: organizationId },
			select: { id: true, name: true },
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
			select: {
				role: true,
				status: true,
				user: { select: { email: true, name: true } },
			},
		});
		if (!targetMember) {
			throw new AppError(
				httpStatus.NOT_FOUND,
				"Organization member not found.",
				ERROR_CODES.NOT_FOUND,
			);
		}

		// Prevent demoting the last active ORG_ADMIN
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

		const membership = await tx.organizationMember.update({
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

		return {
			membership,
			organizationName: organization.name,
			targetUser: targetMember.user,
		};
	});

	await notifyMemberSafely(
		updated.targetUser.email,
		`Your role in ${updated.organizationName} was updated`,
		`<p>Hello ${updated.targetUser.name},</p><p>Your role in <strong>${updated.organizationName}</strong> has been updated to <strong>${role}</strong>.</p>`,
	);

	return updated.membership;
};

export const removeOrganizationMember = async (
	organizationId: string,
	actingUserId: string,
	targetUserId: string,
) => {
	const removed = await runMembershipTransaction(async (tx) => {
		const organization = await tx.organization.findUnique({
			where: { id: organizationId },
			select: { id: true, name: true },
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
			select: {
				role: true,
				status: true,
				user: { select: { email: true, name: true } },
			},
		});
		if (!targetMember) {
			throw new AppError(
				httpStatus.NOT_FOUND,
				"Organization member not found.",
				ERROR_CODES.NOT_FOUND,
			);
		}

		// Prevent removing the last active ORG_ADMIN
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

		const membership = await tx.organizationMember.delete({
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

		return {
			membership,
			organizationName: organization.name,
			targetUser: targetMember.user,
		};
	});

	await notifyMemberSafely(
		removed.targetUser.email,
		`Removed from ${removed.organizationName}`,
		`<p>Hello ${removed.targetUser.name},</p><p>You have been removed from <strong>${removed.organizationName}</strong>.</p>`,
	);

	return removed.membership;
};

export const organizationsServices = {
	createOrganization,
	getMyOrganizations,
	updateOrganization,
	updateMemberRole,
	removeOrganizationMember,
};
