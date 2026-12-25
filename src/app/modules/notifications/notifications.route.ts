import { Router } from "express";
import type { Request, Response } from "express";
import httpStatus from "http-status";
import { z } from "zod";
import { MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { authGuard } from "@/app/middlewares/authGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import AppError from "@/app/utils/AppError";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { NotificationServices } from "./notifications.service";

const listNotificationsSchema = z.object({
  query: z.object({
    isRead: z
      .enum(["true", "false"])
      .transform((v) => v === "true")
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
});

const notificationIdParamsSchema = z.object({
  params: z.object({
    notificationId: z.string().uuid(),
  }),
});

const router = Router();
router.use(authGuard(), tenantGuard);

router.get(
  "/",
  validateRequest(listNotificationsSchema),
  catchAsync(async (req: Request, res: Response) => {
    const isRead =
      req.query.isRead === "true"
        ? true
        : req.query.isRead === "false"
          ? false
          : undefined;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);

    const where = {
      userId: req.user!.id,
      organizationId: req.organizationId!,
      ...(isRead !== undefined && { isRead }),
    };

    const [data, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          actor: {
            select: { id: true, name: true, avatar: true },
          },
        },
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({
        where: {
          userId: req.user!.id,
          organizationId: req.organizationId!,
          isRead: false,
        },
      }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.COMMON.FETCHED,
      meta: {
        page,
        limit,
        total,
        totalPage: Math.ceil(total / limit),
        unreadCount,
      } as unknown as {
        page: number;
        limit: number;
        total: number;
        totalPage: number;
      },
      data: await NotificationServices.attachLinks(req.organizationId!, data),
    });
  }),
);

router.patch(
  "/read-all",
  catchAsync(async (req: Request, res: Response) => {
    const result = await prisma.notification.updateMany({
      where: {
        userId: req.user!.id,
        organizationId: req.organizationId!,
        isRead: false,
      },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.COMMON.UPDATED,
      data: { count: result.count },
    });
  }),
);

router.patch(
  "/:notificationId/read",
  validateRequest(notificationIdParamsSchema),
  catchAsync(async (req: Request, res: Response) => {
    const existing = await prisma.notification.findFirst({
      where: {
        id: req.params.notificationId as string,
        userId: req.user!.id,
        organizationId: req.organizationId!,
      },
    });
    if (!existing) {
      throw new AppError(httpStatus.NOT_FOUND, MESSAGES.COMMON.NOT_FOUND);
    }

    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true, readAt: new Date() },
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.COMMON.UPDATED,
      data: updated,
    });
  }),
);

router.delete(
  "/:notificationId",
  validateRequest(notificationIdParamsSchema),
  catchAsync(async (req: Request, res: Response) => {
    const existing = await prisma.notification.findFirst({
      where: {
        id: req.params.notificationId as string,
        userId: req.user!.id,
        organizationId: req.organizationId!,
      },
    });
    if (!existing) {
      throw new AppError(httpStatus.NOT_FOUND, MESSAGES.COMMON.NOT_FOUND);
    }

    await prisma.notification.delete({ where: { id: existing.id } });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.COMMON.DELETED,
      data: null,
    });
  }),
);

export const NotificationRoutes = router;
