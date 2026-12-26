
import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.join(process.cwd(), ".env") });

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

interface Config {
  port: number;
  nodeEnv: string;
  timezone: string;
  databaseUrl: string;
  redisUrl: string;
  redisHost: string;
  redisPort: number;
  redisUser: string;
  redisPassword: string;
  redisTls: boolean;

  clientUrl: string;
  frontendUrl: string;
  googleClientId: string;
  oAuthClientId: string;

  jwt: {
    accessSecret: string;
    accessExpiresIn: string;
    refreshSecret: string;
    refreshExpiresIn: string;
  };

  smtp: {
    host: string;
    port: number;
    user: string;
    pass: string;
    from: string;
  };

  cloudinary: {
    cloudName: string;
    apiKey: string;
    apiSecret: string;
  };

  stripe: {
    secretKey: string;
    webhookSecret: string;
    proPriceId: string;
  };

  geminiApiKey: string;
  geminiModel: string;
  aiTokenLimitFree: number;
  aiTokenLimitPro: number;
}

const config: Config = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  timezone: process.env.TIMEZONE || "Asia/Dhaka",
  databaseUrl: process.env.DATABASE_URL || "",

  redisUrl: process.env.REDIS_URL?.trim() || "",
  redisHost: process.env.REDIS_HOST?.trim() || "127.0.0.1",
  redisPort: Number(process.env.REDIS_PORT) || 6379,
  redisUser: process.env.REDIS_USER || "",
  redisPassword: process.env.REDIS_PASSWORD || "",
  redisTls: process.env.REDIS_TLS?.toLowerCase() === "true",

  clientUrl: process.env.CLIENT_URL || "http://localhost:3000",
  frontendUrl:
    process.env.FRONTEND_URL ||
    process.env.CLIENT_URL ||
    "http://localhost:3000",
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || "",
  oAuthClientId: process.env.GOOGLE_CLIENT_ID || "",

  jwt: {
    accessSecret: required("JWT_ACCESS_SECRET"),
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
    refreshSecret: required("JWT_REFRESH_SECRET"),
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
  },

  smtp: {
    host: process.env.SMTP_HOST || "",
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
    from: process.env.SMTP_FROM || "OrbitFlow <noreply@orbitflow.io>",
  },

  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || "",
    apiKey: process.env.CLOUDINARY_API_KEY || "",
    apiSecret: process.env.CLOUDINARY_API_SECRET || "",
  },

  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY?.trim() || "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET?.trim() || "",
    proPriceId: process.env.STRIPE_PRO_PRICE_ID?.trim() || "",
  },

  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
  geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
  aiTokenLimitFree: Number(process.env.AI_TOKEN_LIMIT_FREE) || 25_000,
  aiTokenLimitPro: Number(process.env.AI_TOKEN_LIMIT_PRO) || 250_000,
  
};

export default config;
