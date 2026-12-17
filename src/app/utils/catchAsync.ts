// Wrap async Express handlers to forward rejected promises to globalErrorHandler
import type { NextFunction, Request, RequestHandler, Response } from "express";

const catchAsync = (fn: RequestHandler): RequestHandler => {
	return (req: Request, res: Response, next: NextFunction) => {
		Promise.resolve(fn(req, res, next)).catch(next);
	};
};

export default catchAsync;
