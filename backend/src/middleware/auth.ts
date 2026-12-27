import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '../config/database.js';
import { AppError } from '../utils/errors.js';
import { extractAccessToken, isLockUnlocked, verifyAccessToken } from '../utils/tokens.js';
import { cache, CacheKeys } from '../utils/cache.js';

export interface AuthenticatedUser {
  id: string;
  sessionId: string;
  displayName: string;
  username: string | null;
  email: string | null;
  avatar: string | null;
  emailVerified: Date | null;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = extractAccessToken(req);
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Session expired. Please refresh or sign in again.');
    }

    const sessKey = CacheKeys.session(payload.sid);
    const userKey = CacheKeys.userAuth(payload.sub);

    type CachedSession = { id: string; userId: string; isRevoked: boolean; expiresAt: string | null };
    type CachedUser = {
      id: string;
      displayName: string;
      username: string | null;
      email: string | null;
      avatar: string | null;
      emailVerified: string | null;
      isActive: boolean;
      deletedAt: string | null;
    };

    let session = cache.get<CachedSession | null>(sessKey);
    let user = cache.get<CachedUser | null>(userKey);

    const tasks: Promise<void>[] = [];
    if (session === undefined) {
      tasks.push(
        prisma.userSession
          .findUnique({
            where: { id: payload.sid },
            select: { id: true, userId: true, isRevoked: true, expiresAt: true },
          })
          .then((row) => {
            session = row
              ? {
                  id: row.id,
                  userId: row.userId,
                  isRevoked: row.isRevoked,
                  expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
                }
              : null;
            cache.set(sessKey, session, session ? 20_000 : 5_000);
          })
      );
    }
    if (user === undefined) {
      tasks.push(
        prisma.user
          .findUnique({
            where: { id: payload.sub },
            select: {
              id: true,
              displayName: true,
              username: true,
              email: true,
              avatar: true,
              emailVerified: true,
              isActive: true,
              deletedAt: true,
            },
          })
          .then((row) => {
            user = row
              ? {
                  id: row.id,
                  displayName: row.displayName,
                  username: row.username,
                  email: row.email,
                  avatar: row.avatar,
                  emailVerified: row.emailVerified ? row.emailVerified.toISOString() : null,
                  isActive: row.isActive,
                  deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
                }
              : null;
            cache.set(userKey, user, user ? 30_000 : 5_000);
          })
      );
    }
    if (tasks.length > 0) await Promise.all(tasks);

    if (!session || session.isRevoked || session.userId !== payload.sub) {
      throw new AppError(401, 'SESSION_REVOKED', 'Session is no longer valid.');
    }

    if (session.expiresAt && new Date(session.expiresAt) < new Date()) {
      throw new AppError(401, 'SESSION_EXPIRED', 'Session expired. Please sign in again.');
    }

    if (!user || !user.isActive || user.deletedAt) {
      throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is no longer active.');
    }

    req.authUser = {
      id: user.id,
      sessionId: session.id,
      displayName: user.displayName,
      username: user.username,
      email: user.email,
      avatar: user.avatar,
      emailVerified: user.emailVerified ? new Date(user.emailVerified) : null,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export async function assertConversationUnlockedForUser(
  req: Request,
  userId: string,
  conversationId: string
) {
  const lock = await prisma.lockedChat.findUnique({
    where: { userId_conversationId: { userId, conversationId } },
  });
  if (lock && !isLockUnlocked(req, userId)) {
    throw new AppError(423, 'CHAT_LOCKED', 'Unlock this conversation with your PIN first.');
  }
}

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts. Please try again shortly.' },
  },
});

export const uploadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Upload rate limit exceeded.' },
  },
});

export const searchRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
});
