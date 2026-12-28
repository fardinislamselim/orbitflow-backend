import path from "path";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Application } from "express";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import YAML from "yamljs";
import config from "./app/config";
import globalErrorHandler from "./app/middlewares/globalErrorHandler";
import notFound from "./app/middlewares/notFound";
import { paymentsControllers } from "./app/modules/payments/payments.controller";
import routes from "./app/routes";

const app: Application = express();

// Trust Render / reverse-proxy headers (X-Forwarded-Proto, X-Forwarded-For) for secure cookies & rate limiting
app.set("trust proxy", 1);

const allowedOrigins = Array.from(
	new Set(
		[config.clientUrl, config.frontendUrl]
			.flatMap((val) => (val ? val.split(",") : []))
			.map((origin) => origin.trim().replace(/\/+$/, ""))
			.filter(Boolean),
	),
);

// Security headers and credentialed CORS for the frontend client
app.use(helmet());
app.use(
	cors({
		origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
		credentials: true,
	}),
);
// Stripe webhook requires the raw request body for signature verification (must be mounted before express.json).
app.post(
	"/api/v1/payments/webhook",
	express.raw({ type: "application/json" }),
	paymentsControllers.handleWebhook,
);

// Parse JSON/URL-encoded payloads and HTTP-only cookies
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Mount Swagger UI documentation
const swaggerDocument = YAML.load(
	path.join(process.cwd(), "docs", "swagger.yaml"),
);
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Mount versioned API routes
app.use("/api/v1", routes);

// 404 handler must run after all routes and before the global error handler
app.use(notFound);
app.use(globalErrorHandler);

export default app;
