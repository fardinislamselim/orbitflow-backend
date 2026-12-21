import { Router } from "express";
import type { Request, Response } from "express";
import httpStatus from "http-status";
import { z } from "zod";
import { MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import AppError from "@/app/utils/AppError";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { PlatformRole } from "@/generated/prisma/enums";

const archiveOrgSchema = z.object({
  params: z.object({ orgId: z.string().uuid() }),
  body: z.object({ isArchived: z.boolean() }),
});

const router = Router();
router.use(
  authGuard(PlatformRole.SUPER_ADMIN),
  rbacGuard(PlatformRole.SUPER_ADMIN),
);

router.get(
  "/overview",
  catchAsync(async (_req: Request, res: Response) => {
    const [totalOrganizations, totalUsers, totalWorkspaces, proSubscriptions] =
      await Promise.all([
        prisma.organization.count(),
        prisma.user.count(),
        prisma.workspace.count(),
        prisma.subscription.count({ where: { plan: "PRO", status: "ACTIVE" } }),
      ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.COMMON.FETCHED,
      data: {
        totalOrganizations,
        totalUsers,
        totalWorkspaces,
        proSubscriptions,
      },
    });
  }),
);

router.get(
  "/organizations",
  catchAsync(async (req: Request, res: Response) => {
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";

    const organizations = await prisma.organization.findMany({
      where: search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { slug: { contains: search, mode: "insensitive" } },
            ],
          }
        : undefined,
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        name: true,
        slug: true,
        isArchived: true,
        createdAt: true,
        _count: {
          select: { members: true, workspaces: true },
        },
        subscription: {
          select: { plan: true, status: true },
        },
      },
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.COMMON.FETCHED,
      data: organizations,
    });
  }),
);

router.patch(
  "/organizations/:orgId/archive",
  validateRequest(archiveOrgSchema),
  catchAsync(async (req: Request, res: Response) => {
    const orgId = req.params.orgId as string;
    const { isArchived } = req.body as { isArchived: boolean };

    const existing = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError(httpStatus.NOT_FOUND, MESSAGES.COMMON.NOT_FOUND);
    }

    const updated = await prisma.organization.update({
      where: { id: orgId },
      data: { isArchived },
      select: { id: true, name: true, isArchived: true },
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.ORG.UPDATED,
      data: updated,
    });
  }),
);

router.get(
  "/users",
  catchAsync(async (req: Request, res: Response) => {
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";

    const users = await prisma.user.findMany({
      where: search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : undefined,
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: MESSAGES.COMMON.FETCHED,
      data: users,
    });
  }),
);

export const AdminRoutes = router;
