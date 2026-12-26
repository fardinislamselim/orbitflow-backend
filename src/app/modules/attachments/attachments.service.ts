import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import logger from "@/app/lib/logger";
import prisma from "@/app/lib/prisma";
import AppError from "@/app/utils/AppError";
import {
	deletePreviousImage,
	resolveCloudinaryResourceType,
	uploadCloudinary,
} from "@/app/utils/cloudinaryUtils";
import type { Prisma } from "@/generated/prisma/client";
import {
	CommentVisibility,
	type OrganizationRole,
	WorkspaceType,
} from "@/generated/prisma/enums";
import type {
	IAttachmentListQuery,
	IAttachmentUser,
	ICreateAttachmentPayload,
} from "./attachments.interface";

const CLIENT_ORG_ROLES: OrganizationRole[] = [
	"CLIENT_APPROVER",
	"CLIENT_VIEWER",
];
const ADMIN_ROLES: OrganizationRole[] = ["ORG_ADMIN"];
const MANAGER_ROLES: OrganizationRole[] = ["ORG_ADMIN", "PROJECT_MANAGER"];

const attachmentSelect = {
	id: true,
	organizationId: true,
	taskId: true,
	commentId: true,
	uploadedBy: true,
	fileName: true,
	fileUrl: true,
	publicId: true,
	mimeType: true,
	size: true,
	visibility: true,
	createdAt: true,
	uploader: { select: { id: true, name: true, email: true, avatar: true } },
} satisfies Prisma.AttachmentSelect;

const serializeAttachment = <T extends { size: bigint | null }>(
	attachment: T,
) => ({
	...attachment,
	size: attachment.size !== null ? Number(attachment.size) : null,
});

const notFound = () =>
	new AppError(
		httpStatus.NOT_FOUND,
		MESSAGES.COMMON.NOT_FOUND,
		ERROR_CODES.NOT_FOUND,
	);

const forbidden = () =>
	new AppError(
		httpStatus.FORBIDDEN,
		MESSAGES.COMMON.FORBIDDEN,
		ERROR_CODES.FORBIDDEN,
	);

// Resolve the project behind taskId/commentId and verify access for non-admins:
// staff and clients must be members of that project; clients also need a CLIENT workspace.
const assertTargetAccessible = async (
	user: IAttachmentUser,
	organizationId: string,
	taskId?: string,
	commentId?: string,
) => {
	const isClient = CLIENT_ORG_ROLES.includes(user.role);
	const isAdmin = ADMIN_ROLES.includes(user.role);
	let projectId: string | null = null;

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
					}),
					...(!isAdmin && {
						members: { some: { userId: user.id } },
					}),
				},
			},
			select: { projectId: true },
		});
		if (!task) throw notFound();
		projectId = task.projectId;
	}

	if (commentId) {
		const comment = await prisma.comment.findFirst({
			where: {
				id: commentId,
				organizationId,
				deletedAt: null,
				...(isClient && {
					visibility: CommentVisibility.CLIENT_VISIBLE,
				}),
				project: {
					deletedAt: null,
					...(isClient && {
						workspace: { type: WorkspaceType.CLIENT },
					}),
					...(!isAdmin && {
						members: { some: { userId: user.id } },
					}),
				},
			},
			select: { projectId: true },
		});
		if (!comment) throw notFound();
		if (projectId && comment.projectId && comment.projectId !== projectId) {
			throw notFound();
		}
		projectId = comment.projectId ?? projectId;
	}

	if (!projectId) throw notFound();
	return projectId;
};

const uploadAttachment = async (
	user: IAttachmentUser,
	organizationId: string,
	payload: ICreateAttachmentPayload,
	file?: Express.Multer.File,
) => {
	if (user.role === "CLIENT_VIEWER") {
		throw forbidden();
	}

	if (!file) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Attachment file is required.",
			ERROR_CODES.VALIDATION_ERROR,
		);
	}

	await assertTargetAccessible(
		user,
		organizationId,
		payload.taskId,
		payload.commentId,
	);

	const uploaded = await uploadCloudinary(file.buffer);

	const created = await prisma.attachment.create({
		data: {
			organizationId,
			taskId: payload.taskId,
			commentId: payload.commentId,
			uploadedBy: user.id,
			fileName: file.originalname,
			fileUrl: uploaded.secure_url,
			publicId: uploaded.public_id,
			mimeType: file.mimetype,
			size: BigInt(file.size),
			visibility: payload.visibility ?? CommentVisibility.INTERNAL,
		},
		select: attachmentSelect,
	});

	return serializeAttachment(created);
};

const getAttachments = async (
	user: IAttachmentUser,
	organizationId: string,
	query: IAttachmentListQuery,
) => {
	await assertTargetAccessible(
		user,
		organizationId,
		query.taskId,
		query.commentId,
	);

	const isClient = CLIENT_ORG_ROLES.includes(user.role);
	const where: Prisma.AttachmentWhereInput = {
		organizationId,
		...(query.taskId && { taskId: query.taskId }),
		...(query.commentId && { commentId: query.commentId }),
		...(isClient && {
			visibility: CommentVisibility.CLIENT_VISIBLE,
			OR: [
				{ commentId: null },
				{ comment: { visibility: CommentVisibility.CLIENT_VISIBLE } },
			],
		}),
	};

	const [rows, total] = await Promise.all([
		prisma.attachment.findMany({
			where,
			skip: (query.page - 1) * query.limit,
			take: query.limit,
			orderBy: { createdAt: "desc" },
			select: attachmentSelect,
		}),
		prisma.attachment.count({ where }),
	]);

	return {
		data: rows.map(serializeAttachment),
		meta: {
			page: query.page,
			limit: query.limit,
			total,
			totalPage: Math.ceil(total / query.limit),
		},
	};
};

const deleteAttachment = async (
	user: IAttachmentUser,
	organizationId: string,
	attachmentId: string,
) => {
	const attachment = await prisma.attachment.findFirst({
		where: { id: attachmentId, organizationId },
		select: {
			id: true,
			uploadedBy: true,
			publicId: true,
			mimeType: true,
			fileUrl: true,
		},
	});
	if (!attachment) throw notFound();

	if (
		attachment.uploadedBy !== user.id &&
		!MANAGER_ROLES.includes(user.role)
	) {
		throw forbidden();
	}

	if (attachment.publicId) {
		try {
			const resourceType = resolveCloudinaryResourceType(
				attachment.mimeType,
				attachment.fileUrl,
			);
			await deletePreviousImage(attachment.publicId, resourceType);
		} catch (error) {
			logger.warn(
				`Failed to delete Cloudinary asset ${attachment.publicId}:`,
				error,
			);
		}
	}

	await prisma.attachment.delete({ where: { id: attachmentId } });

	return { id: attachmentId };
};

export const AttachmentServices = {
	uploadAttachment,
	getAttachments,
	deleteAttachment,
};
