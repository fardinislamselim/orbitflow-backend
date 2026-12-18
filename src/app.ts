import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Application } from "express";
import helmet from "helmet";
import config from "./app/config";
import globalErrorHandler from "./app/middlewares/globalErrorHandler";
import notFound from "./app/middlewares/notFound";
import routes from "./app/routes";

const app: Application = express();

// Security headers and credentialed CORS for the frontend client
app.use(helmet());
app.use(
	cors({
		origin: config.clientUrl,
		credentials: true,
	}),
);
// Parse JSON/URL-encoded payloads and HTTP-only cookies
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Mount versioned API routes
app.use("/api/v1", routes);

// 404 handler must run after all routes and before the global error handler
app.use(notFound);
app.use(globalErrorHandler);

export default app;
