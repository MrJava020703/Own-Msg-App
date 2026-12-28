import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load repo root .env first, then allow backend/.env to override
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env'), override: true });

const schema = z.object({
  DATABASE_URL: z.string().url(),
  PORT: z.coerce.number().default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  PUBLIC_APP_URL: z.string().url().optional(),
  REDIS_URL: z.string().optional(),

  JWT_ACCESS_SECRET: z.string().optional(),
  JWT_REFRESH_SECRET: z.string().optional(),
  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  LOCK_UNLOCK_TTL_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  ALLOW_INSECURE_DEV_COOKIES: z.string().optional(),

  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CALLBACK_URL: z.string().optional(),

  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_SECURE: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default('Relay <no-reply@relay.local>'),

  STORAGE_DRIVER: z.enum(['db', 'local', 's3', 'cloudinary']).default('db'),
  UPLOAD_DIR: z.string().default('uploads'),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().min(1).max(200).default(50),

  GIPHY_API_KEY: z.string().optional(),
  TENOR_API_KEY: z.string().optional(),

  TURN_SERVER_URL: z.string().optional(),
  TURN_USERNAME: z.string().optional(),
  TURN_PASSWORD: z.string().optional(),

  LIVEKIT_URL: z.string().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),

  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
});

const parsed = schema.parse(process.env);

const isProd = parsed.NODE_ENV === 'production';

// Require explicit secrets in production; derive stable local dev fallback from process seed warning.
if (isProd && (!parsed.JWT_ACCESS_SECRET || parsed.JWT_ACCESS_SECRET.length < 32)) {
  throw new Error('JWT_ACCESS_SECRET must be set to at least 32 characters in production.');
}
if (isProd && (!parsed.JWT_REFRESH_SECRET || parsed.JWT_REFRESH_SECRET.length < 32)) {
  throw new Error('JWT_REFRESH_SECRET must be set to at least 32 characters in production.');
}

const fallbackSecret = (label: string) => {
  const hash = crypto
    .createHash('sha256')
    .update(`relay-dev-${label}-${parsed.DATABASE_URL}`)
    .digest('hex');
  return hash;
};

export const env = {
  ...parsed,
  isProd,
  PUBLIC_APP_URL: parsed.PUBLIC_APP_URL ?? parsed.CLIENT_URL,
  JWT_ACCESS_SECRET:
    parsed.JWT_ACCESS_SECRET && parsed.JWT_ACCESS_SECRET.length >= 16
      ? parsed.JWT_ACCESS_SECRET
      : fallbackSecret('access'),
  JWT_REFRESH_SECRET:
    parsed.JWT_REFRESH_SECRET && parsed.JWT_REFRESH_SECRET.length >= 16
      ? parsed.JWT_REFRESH_SECRET
      : fallbackSecret('refresh'),
  GOOGLE_CALLBACK_URL:
    parsed.GOOGLE_CALLBACK_URL || `http://localhost:${parsed.PORT}/api/auth/google/callback`,
  UPLOAD_PATH: path.resolve(__dirname, '../../', parsed.UPLOAD_DIR),
  MAX_UPLOAD_SIZE_BYTES: parsed.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
  SECURE_COOKIES: isProd && parsed.ALLOW_INSECURE_DEV_COOKIES !== 'true',
  COOKIE_SAME_SITE:
    parsed.COOKIE_SAME_SITE ??
    (isProd && parsed.ALLOW_INSECURE_DEV_COOKIES !== 'true' ? 'none' : 'lax'),
};
