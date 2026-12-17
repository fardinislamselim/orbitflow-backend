import { PlatformRole } from "@/generated/prisma/enums";
import AppError from "../utils/AppError";
import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "../constants";
import { NextFunction, Request, Response } from "express";

export const rbacGuard = (...roles: PlatformRole[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!roles.includes(req.user!.role)) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        MESSAGES.COMMON.FORBIDDEN,
      );
    }
    next();
  };
};