// Render colorized server, infrastructure, and endpoint summary on startup using ANSI codes
import { formatTimestamp } from "./formatTimestamp";

const ANSI = {
	reset: "\x1b[0m",
	bold: "\x1b[1m",
	dim: "\x1b[2m",
	cyan: "\x1b[36m",
	green: "\x1b[32m",
	yellow: "\x1b[33m",
	red: "\x1b[31m",
} as const;

export interface StartupBannerOptions {
	port: number;
	env: string;
	dbConnected: boolean;
	redisStatus: string;
	socketReady: boolean;
}

export const printStartupBanner = ({
	port,
	env,
	dbConnected,
	redisStatus,
	socketReady,
}: StartupBannerOptions): void => {
	const baseUrl = `http://localhost:${port}/api/v1`;
	const divider = `${ANSI.cyan}${"─".repeat(70)}${ANSI.reset}`;

	const dbLabel = dbConnected
		? `${ANSI.green}✔ Connected${ANSI.reset}`
		: `${ANSI.red}✖ Disconnected${ANSI.reset}`;

	const redisLabel = `${ANSI.green}✔ ${redisStatus}${ANSI.reset}`;

	const socketLabel = socketReady
		? `${ANSI.green}✔ Active${ANSI.reset}`
		: `${ANSI.red}✖ Inactive${ANSI.reset}`;

	const lines = [
		"",
		divider,
		`  ${ANSI.bold}${ANSI.cyan}ORBITFLOW BACKEND API • KAIZEN-7 (KZ7-01) | TEAM DEV FORGE${ANSI.reset}`,
		divider,
		`  ${ANSI.bold}Server Status${ANSI.reset}`,
		`    ${ANSI.dim}Status     :${ANSI.reset} ${ANSI.green}${ANSI.bold}● ONLINE${ANSI.reset}`,
		`    ${ANSI.dim}Environment:${ANSI.reset} ${ANSI.yellow}${env}${ANSI.reset}`,
		`    ${ANSI.dim}Base URL   :${ANSI.reset} ${ANSI.cyan}${baseUrl}${ANSI.reset}`,
		`    ${ANSI.dim}Swagger UI :${ANSI.reset} ${ANSI.cyan}http://localhost:${port}/api-docs${ANSI.reset}`,
		`    ${ANSI.dim}Timestamp  :${ANSI.reset} ${formatTimestamp()}`,
		"",
		`  ${ANSI.bold}Infrastructure & Services${ANSI.reset}`,
		`    ${ANSI.dim}PostgreSQL (Prisma v7):${ANSI.reset} ${dbLabel}`,
		`    ${ANSI.dim}Redis Cache (ioredis) :${ANSI.reset} ${redisLabel}`,
		`    ${ANSI.dim}Socket.IO Gateway     :${ANSI.reset} ${socketLabel}`,
		"",
	];

	console.log(lines.join("\n"));
};
