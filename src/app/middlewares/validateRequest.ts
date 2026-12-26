import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";

// Validate request body, query, params, and cookies against a Zod schema before controller execution
const validateRequest = (schema: ZodType) => {
	return async (
		req: Request,
		_res: Response,
		next: NextFunction,
	): Promise<void> => {
		try {
			const parsed = (await schema.parseAsync({
				body: req.body,
				query: req.query,
				params: req.params,
				cookies: req.cookies,
			})) as { body?: unknown };
			if (parsed.body !== undefined) {
				req.body = parsed.body;
			}
			next();
		} catch (error) {
			next(error);
		}
	};
};

export default validateRequest;
