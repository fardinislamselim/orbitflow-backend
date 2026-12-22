import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import logger from "@/app/lib/logger";
import prisma from "@/app/lib/prisma";
import { NotificationServices } from "@/app/modules/notifications/notifications.service";
import { getIO } from "@/app/socket";
import AppError from "@/app/utils/AppError";
import {
	deletePreviousImage,
	uploadCloudinary,
} from "@/app/utils/cloudinaryUtils";
import { sentEmail } from "@/app/utils/sentEmail";
import {
	MemberStatus,
	OrganizationRole,
	Prisma,
} from "@/generated/prisma/client";
import type {
	CreateOrganizationInput,
	UpdateOrganizationInput,
} from "./organizations.interface";

const organizationSelect = {
	id: true,
	name: true,
	slug: true,
	logo: true,
	description: true,
	isArchived: true,
	createdBy: true,
	createdAt: true,
	updatedAt: true,
	_count: {
		select: {
			members: true,
			workspaces: true,
		},
	},
} satisfies Prisma.OrganizationSelect;

const toSlug = (value: string): string => {
	const slug = value
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

	return slug || "organization";
};

const sendEmailSafely = async (
	templateName: string,
	templateData: Record<string, unknown>,
	to: string,
	subject: string,
): Promise<void> => {
	try {
		await sentEmail(templateName, templateData, to, subject);
	} catch (error) {
		logger.warn(`Failed to send email (${templateName}) to ${to}:`, error);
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
	let logoPublicId: string | null = null;

	if (logoBuffer) {
		const uploaded = await uploadCloudinary(logoBuffer);
		logoUrl = uploaded.secure_url;
		logoPublicId = uploaded.public_id;
	}

	const baseSlug = toSlug(input.slug ?? input.name);

	let createdOrg:
		| (Prisma.OrganizationGetPayload<{ select: typeof organizationSelect }>)
		| null = null;

	for (let suffix = 1; suffix <= 100; suffix += 1) {
		const slug = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
		try {
			createdOrg = await prisma.$transaction(async (tx) => {
				return tx.organization.create({
					data: {
						name: input.name,
						slug,
						description: input.description,
						logo: logoUrl,
						logoPublicId,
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
			break;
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

	if (!createdOrg) {
		throw new AppError(
			httpStatus.CONFLICT,
			"Could not generate a unique organization slug.",
			ERROR_CODES.DUPLICATE_ENTRY,
		);
	}

	const creator = await prisma.user.findUnique({
		where: { id: userId },
		select: { name: true, email: true },
	});

	if (creator) {
		await sendEmailSafely(
			"organizationCreated.ejs",
			{
				username: creator.name,
				organizationName: createdOrg.name,
				slug: createdOrg.slug,
				role: OrganizationRole.ORG_ADMIN,
			},
			creator.email,
			`Organization "${createdOrg.name}" Created`,
		);
	}

	return createdOrg;
};

export const getMyOrganizations = async (userId: string) => {
	const organizations = await prisma.organization.findMany({
		where: {
			isArchived: false,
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

export const getOrganizationById = async (
	organizationId: string,
	orgRole?: OrganizationRole,
) => {
	const isClient =
		orgRole === OrganizationRole.CLIENT_APPROVER ||
		orgRole === OrganizationRole.CLIENT_VIEWER;

	const organization = await prisma.organization.findUnique({
		where: { id: organizationId },
		select: {
			...organizationSelect,
			members: {
				where: { status: MemberStatus.ACTIVE },
				orderBy: { joinedAt: "asc" },
				select: {
					id: true,
					userId: true,
					role: true,
					status: true,
					joinedAt: true,
					user: {
						select: {
							id: true,
							name: true,
							...(!isClient && { email: true }),
							avatar: true,
						},
					},
				},
			},
		},
	});

	if (!organization) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			MESSAGES.COMMON.NOT_FOUND,
			ERROR_CODES.NOT_FOUND,
		);
	}

	return organization;
};

export const updateOrganization = async (
	organizationId: string,
	input: UpdateOrganizationInput,
	logoBuffer?: Buffer,
) => {
	const existing = await prisma.organization.findUnique({
		where: { id: organizationId },
		select: { id: true, slug: true, logoPublicId: true },
	});
	if (!existing) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			MESSAGES.COMMON.NOT_FOUND,
			ERROR_CODES.NOT_FOUND,
		);
	}

	let nextSlug: string | undefined;
	if (input.slug !== undefined) {
		nextSlug = toSlug(input.slug);
		const conflict = await prisma.organization.findFirst({
			where: { slug: nextSlug, id: { not: organizationId } },
			select: { id: true },
		});
		if (conflict) {
			throw new AppError(
				httpStatus.CONFLICT,
				"Organization slug is already in use.",
				ERROR_CODES.DUPLICATE_ENTRY,
			);
		}
	}

	let logoUrl = input.logo;
	let logoPublicId: string | undefined;

	if (logoBuffer) {
		const uploaded = await uploadCloudinary(logoBuffer);
		logoUrl = uploaded.secure_url;
		logoPublicId = uploaded.public_id;

		if (existing.logoPublicId) {
			try {
				await deletePreviousImage(existing.logoPublicId);
			} catch (error) {
				logger.warn(
					`Failed to delete previous logo ${existing.logoPublicId}:`,
					error,
				);
			}
		}
	}

	const data: Prisma.OrganizationUpdateInput = {
		...(input.name !== undefined && { name: input.name }),
		...(nextSlug !== undefined && { slug: nextSlug }),
		...(input.description !== undefined && { description: input.description }),
		...(input.isArchived !== undefined && { isArchived: input.isArchived }),
		...(logoUrl !== undefined && { logo: logoUrl }),
		...(logoPublicId !== undefined && { logoPublicId }),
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

const ROLE_RANK: Record<string, number> = {
	SUPER_ADMIN: 100,
	ORG_OWNER: 90,
	ORG_ADMIN: 80,
	ORG_MEMBER: 60,
	PROJECT_MANAGER: 50,
	TEAM_MEMBER: 40,
	CLIENT_APPROVER: 20,
	CLIENT_VIEWER: 10,
};

const getRoleRank = (role?: string | null): number =>
	role ? (ROLE_RANK[role] ?? 0) : 0;

interface IMemberMutationActor {
	userId: string;
	role?: OrganizationRole;
	isSuperAdmin: boolean;
}

export const updateMemberRole = async (
	organizationId: string,
	targetUserId: string,
	role: OrganizationRole,
	actor: IMemberMutationActor,
) => {
	if (targetUserId === actor.userId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You cannot change your own role.",
			ERROR_CODES.FORBIDDEN,
		);
	}

	const actorRank = actor.isSuperAdmin
		? ROLE_RANK.SUPER_ADMIN
		: getRoleRank(actor.role);

	if (getRoleRank(role) >= actorRank) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only assign roles lower than your own.",
			ERROR_CODES.FORBIDDEN,
		);
	}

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

		if (getRoleRank(targetMember.role) >= actorRank) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				"You can only change the role of members with a lower role than yours.",
				ERROR_CODES.FORBIDDEN,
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

	await sendEmailSafely(
		"organizationRoleUpdated.ejs",
		{
			username: updated.targetUser.name,
			organizationName: updated.organizationName,
			role,
		},
		updated.targetUser.email,
		`Your role in ${updated.organizationName} was updated`,
	);

	await NotificationServices.createAndEmitNotifications({
		organizationId,
		recipientIds: [targetUserId],
		actorId: actor.userId,
		type: "MEMBER_ROLE_UPDATED",
		title: "Organization role updated",
		message: `Your role in ${updated.organizationName} was updated to ${role}.`,
		entityType: "ORGANIZATION",
		entityId: organizationId,
	});

	return updated.membership;
};

export const removeOrganizationMember = async (
	organizationId: string,
	targetUserId: string,
	actor: IMemberMutationActor,
) => {
	if (targetUserId === actor.userId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You cannot remove yourself from the organization.",
			ERROR_CODES.FORBIDDEN,
		);
	}

	const actorRank = actor.isSuperAdmin
		? ROLE_RANK.SUPER_ADMIN
		: getRoleRank(actor.role);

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

		if (getRoleRank(targetMember.role) >= actorRank) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				"You can only remove members with a lower role than yours.",
				ERROR_CODES.FORBIDDEN,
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

		// Clean up workspace, project memberships, and task assignments in this organization
		await tx.workspaceMember.deleteMany({
			where: { organizationId, userId: targetUserId },
		});

		await tx.projectMember.deleteMany({
			where: {
				userId: targetUserId,
				project: { organizationId },
			},
		});

		await tx.task.updateMany({
			where: { organizationId, assigneeId: targetUserId },
			data: { assigneeId: null },
		});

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

	try {
		getIO().in(`user:${targetUserId}`).disconnectSockets();
	} catch {
		// Socket.IO may not be initialized in standalone test runs
	}

	await sendEmailSafely(
		"organizationMemberRemoved.ejs",
		{
			username: removed.targetUser.name,
			organizationName: removed.organizationName,
		},
		removed.targetUser.email,
		`Removed from ${removed.organizationName}`,
	);

	const orgAdmins = await prisma.organizationMember.findMany({
		where: {
			organizationId,
			role: OrganizationRole.ORG_ADMIN,
			status: MemberStatus.ACTIVE,
		},
		select: { userId: true },
	});

	await Promise.all([
		NotificationServices.notifyMany({
			organizationId,
			recipientIds: [targetUserId],
			actorId: actor.userId,
			type: "MEMBER_REMOVED",
			title: "Removed from organization",
			message: `You were removed from ${removed.organizationName}.`,
			entityType: "ORGANIZATION",
			entityId: organizationId,
		}),
		NotificationServices.notifyMany({
			organizationId,
			recipientIds: orgAdmins.map((a) => a.userId),
			actorId: actor.userId,
			type: "MEMBER_REMOVED",
			title: "Member removed",
			message: `${removed.targetUser.name} was removed from ${removed.organizationName}.`,
			entityType: "ORGANIZATION",
			entityId: organizationId,
		}),
	]);

	return removed.membership;
};

export const organizationsServices = {
	createOrganization,
	getMyOrganizations,
	getOrganizationById,
	updateOrganization,
	updateMemberRole,
	removeOrganizationMember,
};
