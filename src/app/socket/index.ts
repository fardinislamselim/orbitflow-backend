// Socket.IO server singleton bound to the HTTP server with credentialed CORS and JWT authentication
import type { Server as HttpServer } from "http";
import type { JwtPayload } from "jsonwebtoken";
import { Server as SocketIOServer } from "socket.io";
import { z } from "zod";
import {
  MemberStatus,
  type OrganizationRole,
  PlatformRole,
  WorkspaceType,
} from "@/generated/prisma/enums";
import config from "../config";
import { MESSAGES } from "../constants";
import logger from "../lib/logger";
import prisma from "../lib/prisma";
import { verifyToken } from "../utils/jwt";

let io: SocketIOServer | null = null;

const CLIENT_ROLES: OrganizationRole[] = ["CLIENT_APPROVER", "CLIENT_VIEWER"];

type SocketUser = {
  userId?: string;
  role?: PlatformRole;
  tokenVersion?: number;
};

function extractCookieToken(
  cookieHeader: string | undefined,
  name: string,
): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return undefined;
}

// Re-verify active org membership, org role, and project membership at join/emit time
const getProjectAccess = async (
  userId: string,
  platformRole?: PlatformRole,
  projectId?: string,
) => {
  if (!projectId) return null;
  const parsed = z.uuid().safeParse(projectId);
  if (!parsed.success) return null;

  const project = await prisma.project.findFirst({
    where: { id: parsed.data, deletedAt: null },
    select: {
      id: true,
      organizationId: true,
      workspace: { select: { type: true } },
      members: { where: { userId }, select: { id: true } },
    },
  });
  if (!project) return null;

  if (platformRole === PlatformRole.SUPER_ADMIN) {
    return { project, orgRole: null, isStaff: true };
  }

  const membership = await prisma.organizationMember.findUnique({
    where: {
      organizationId_userId: {
        organizationId: project.organizationId,
        userId,
      },
    },
    select: { status: true, role: true },
  });
  if (!membership || membership.status !== MemberStatus.ACTIVE) return null;

  // Staff and clients alike must be members of the project to receive its rooms
  if (project.members.length === 0) return null;

  const isClient = CLIENT_ROLES.includes(membership.role);
  if (isClient && project.workspace.type !== WorkspaceType.CLIENT) return null;

  return { project, orgRole: membership.role, isStaff: !isClient };
};

export const initSocket = (server: HttpServer): SocketIOServer => {
  const allowedOrigins = Array.from(
    new Set([config.clientUrl, config.frontendUrl].filter(Boolean)),
  );

  io = new SocketIOServer(server, {
    cors: {
      origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
      credentials: true,
    },
  });

  // Verify JWT access token from HttpOnly cookie, auth payload, or Bearer header,
  // and reject stale sessions whose tokenVersion no longer matches the user.
  io.use((socket, next) => {
    void (async () => {
      try {
        const cookieToken = extractCookieToken(
          socket.handshake.headers?.cookie,
          "accessToken",
        );
        const authHeader = socket.handshake.headers?.authorization;
        const bearerToken =
          typeof authHeader === "string" && authHeader.startsWith("Bearer ")
            ? authHeader.slice(7).trim()
            : undefined;
        const token =
          cookieToken ||
          (typeof socket.handshake.auth?.token === "string"
            ? socket.handshake.auth.token
            : undefined) ||
          bearerToken;

        if (!token) {
          return next(new Error(MESSAGES.AUTH.UNAUTHENTICATED));
        }

        const verified = verifyToken(token, config.jwt.accessSecret);
        if (!verified.success) {
          return next(new Error(MESSAGES.AUTH.UNAUTHENTICATED));
        }

        const payload = verified.data as JwtPayload & {
          userId?: string;
          tokenVersion?: number;
        };
        const userId = payload.userId || payload.id || payload.sub;
        if (!userId) {
          return next(new Error(MESSAGES.AUTH.UNAUTHENTICATED));
        }

        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            role: true,
            emailVerified: true,
            tokenVersion: true,
          },
        });

        if (
          !user ||
          !user.emailVerified ||
          typeof payload.tokenVersion !== "number" ||
          payload.tokenVersion !== user.tokenVersion
        ) {
          return next(new Error(MESSAGES.AUTH.UNAUTHENTICATED));
        }

        socket.data.user = {
          userId: user.id,
          role: user.role,
          tokenVersion: user.tokenVersion,
        } satisfies SocketUser;
        next();
      } catch (error) {
        logger.warn("Socket authentication failed", error);
        next(new Error(MESSAGES.AUTH.UNAUTHENTICATED));
      }
    })();
  });

  io.on("connection", (socket) => {
    const socketUser = socket.data.user as SocketUser | undefined;
    const userId = socketUser?.userId;

    if (userId) {
      void socket.join(`user:${userId}`);
    }

    socket.on("org:join", async (organizationId: unknown) => {
      if (!userId) return;
      const parsed = z.uuid().safeParse(organizationId);
      if (!parsed.success) return;

      const validOrgId = parsed.data;
      try {
        if (socketUser?.role === PlatformRole.SUPER_ADMIN) {
          void socket.join(`org:${validOrgId}`);
          return;
        }
        const membership = await prisma.organizationMember.findUnique({
          where: {
            organizationId_userId: { organizationId: validOrgId, userId },
          },
          select: { status: true, role: true },
        });
        if (!membership || membership.status !== MemberStatus.ACTIVE) return;
        if (CLIENT_ROLES.includes(membership.role)) return;

        void socket.join(`org:${validOrgId}`);
      } catch (error) {
        logger.warn("org:join failed", error);
      }
    });

    socket.on("org:leave", (organizationId: unknown) => {
      if (typeof organizationId === "string" && organizationId) {
        void socket.leave(`org:${organizationId}`);
      }
    });

    socket.on("project:join", async (projectId: unknown) => {
      if (!userId) return;
      const parsed = z.uuid().safeParse(projectId);
      if (!parsed.success) return;

      try {
        const access = await getProjectAccess(
          userId,
          socketUser?.role,
          parsed.data,
        );
        if (!access) return;

        void socket.join(`project:${parsed.data}`);
        if (access.isStaff) {
          void socket.join(`project:${parsed.data}:internal`);
        }
      } catch (error) {
        logger.warn("project:join failed", error);
      }
    });

    socket.on("project:leave", (projectId: unknown) => {
      if (typeof projectId === "string" && projectId) {
        void socket.leave(`project:${projectId}`);
        void socket.leave(`project:${projectId}:internal`);
      }
    });

    logger.info(`Socket connected: ${socket.id}`);

    socket.on("disconnect", (reason) => {
      logger.info(`Socket disconnected: ${socket.id} (${reason})`);
    });
  });

  return io;
};

export const getIO = (): SocketIOServer => {
  if (!io) {
    throw new Error(
      "Socket.IO has not been initialized. Call initSocket first.",
    );
  }
  return io;
};

export const emitToUser = (
  userId: string,
  event: string,
  payload: unknown,
): void => {
  if (!io) return;
  io.to(`user:${userId}`).emit(event, payload);
};

export const emitToOrg = (
  organizationId: string,
  event: string,
  payload: unknown,
): void => {
  if (!io) return;
  io.to(`org:${organizationId}`).emit(event, payload);
};

export const emitToProject = (
  projectId: string,
  event: string,
  payload: unknown,
): void => {
  if (!io) return;
  io.to(`project:${projectId}`).emit(event, payload);
};

// Re-check each socket's current org role and project membership right before
// delivering to the internal room (roles/memberships may have changed after join).
export const emitToProjectInternal = (
  projectId: string,
  event: string,
  payload: unknown,
): void => {
  if (!io) return;
  const server = io;
  void (async () => {
    try {
      const sockets = await server.in(`project:${projectId}:internal`).fetchSockets();
      await Promise.all(
        sockets.map(async (target) => {
          const user = target.data.user as SocketUser | undefined;
          if (!user?.userId) return;
          const access = await getProjectAccess(
            user.userId,
            user.role,
            projectId,
          );
          if (access?.isStaff) {
            target.emit(event, payload);
          }
        }),
      );
    } catch (error) {
      logger.warn("emitToProjectInternal failed", error);
    }
  })();
};
