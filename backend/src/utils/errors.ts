import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const ok = <T>(res: Response, data: T, status = 200) =>
  res.status(status).json({ success: true, data });

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: err.issues[0]?.message ?? 'Invalid input',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
    return;
  }

  if (err && typeof err === 'object' && 'code' in err) {
    const code = String((err as { code: unknown }).code);
    if (code === 'P2002') {
      res.status(409).json({
        success: false,
        error: { code: 'CONFLICT', message: 'A record with this value already exists.' },
      });
      return;
    }
    if (code === 'P2025') {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Requested resource not found.' },
      });
      return;
    }
    if (code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        success: false,
        error: { code: 'FILE_TOO_LARGE', message: 'File exceeds maximum allowed size.' },
      });
      return;
    }
    if (code === 'P2028') {
      res.status(503).json({
        success: false,
        error: { code: 'DB_TIMEOUT', message: 'Database is waking up. Please try again in a moment.' },
      });
      return;
    }
    if (code === 'P1001' || code === 'P1002') {
      res.status(503).json({
        success: false,
        error: { code: 'DB_UNAVAILABLE', message: 'Unable to reach the database. Please try again shortly.' },
      });
      return;
    }
    if (code === 'P2021') {
      res.status(500).json({
        success: false,
        error: { code: 'DB_SCHEMA_MISSING', message: 'Database schema is out of sync. Run prisma db push.' },
      });
      return;
    }
  }

  console.error('[API ERROR]', err);
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: process.env.NODE_ENV === 'production'
        ? 'An unexpected error occurred.'
        : err instanceof Error
        ? err.message
        : 'Internal server error',
    },
  });
}
