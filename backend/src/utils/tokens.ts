import jwt, { type SignOptions } from 'jsonwebtoken';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';

export const ACCESS_COOKIE = 'relay_access';
export const REFRESH_COOKIE = 'relay_refresh';
export const LOCK_COOKIE = 'relay_lock';
export const OAUTH_STATE_COOKIE = 'relay_oauth_state';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  type: 'refresh';
  jti: string;
}

export interface LockTokenPayload {
  sub: string;
  type: 'lock';
}

export function signAccessToken(userId: string, sessionId: string): string {
  const opts: SignOptions = {
    expiresIn: env.ACCESS_TOKEN_TTL as SignOptions['expiresIn'],
  };
  return jwt.sign({ sub: userId, sid: sessionId, type: 'access' } satisfies AccessTokenPayload, env.JWT_ACCESS_SECRET, opts);
}

export function signRefreshToken(userId: string, sessionId: string, jti: string, expiresAt: Date): string {
  return jwt.sign(
    { sub: userId, sid: sessionId, type: 'refresh', jti, exp: Math.floor(expiresAt.getTime() / 1000) },
    env.JWT_REFRESH_SECRET,
    { noTimestamp: true }
  );
}

export function signLockToken(userId: string): string {
  const opts: SignOptions = {
    expiresIn: `${env.LOCK_UNLOCK_TTL_MINUTES}m`,
  };
  return jwt.sign({ sub: userId, type: 'lock' } satisfies LockTokenPayload, env.JWT_ACCESS_SECRET, opts);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
  if (payload.type !== 'access' || !payload.sub || !payload.sid) {
    throw new Error('Invalid access token');
  }
  return payload;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const payload = jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
  if (payload.type !== 'refresh' || !payload.sub || !payload.sid || !payload.jti) {
    throw new Error('Invalid refresh token');
  }
  return payload;
}

export function verifyLockToken(token: string): LockTokenPayload {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as LockTokenPayload;
  if (payload.type !== 'lock' || !payload.sub) {
    throw new Error('Invalid lock token');
  }
  return payload;
}

const baseCookie = () => ({
  httpOnly: true,
  sameSite: env.COOKIE_SAME_SITE as 'lax' | 'strict' | 'none',
  secure: env.SECURE_COOKIES || env.COOKIE_SAME_SITE === 'none',
  path: '/',
  ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
});

// The Render frontend and API use separate onrender.com hosts. Incognito
// blocks their unpartitioned cross-site cookies, so keep session cookies in
// a secure jar scoped to the Relay frontend's top-level site. OAuth state
// remains unpartitioned because its callback is a top-level navigation.
const sessionCookie = () => {
  const base = baseCookie();
  if (!env.isProd) return base;
  const { domain: _domain, ...hostOnly } = base;
  return { ...hostOnly, sameSite: 'none' as const, secure: true, partitioned: true };
};

export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
  rememberMe = true
) {
  if (env.isProd) {
    // Remove any pre-migration, unpartitioned cookies with these names.
    res.clearCookie(ACCESS_COOKIE, baseCookie());
    res.clearCookie(REFRESH_COOKIE, baseCookie());
  }
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...sessionCookie(),
    maxAge: Math.max(0, ((jwt.decode(accessToken) as { exp: number }).exp * 1000) - Date.now()),
  });

  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...sessionCookie(),
    ...(rememberMe
      ? { maxAge: Math.max(0, ((jwt.decode(refreshToken) as { exp: number }).exp * 1000) - Date.now()) }
      : {}),
  });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, sessionCookie());
  res.clearCookie(REFRESH_COOKIE, sessionCookie());
  res.clearCookie(LOCK_COOKIE, sessionCookie());
  if (env.isProd) {
    res.clearCookie(ACCESS_COOKIE, baseCookie());
    res.clearCookie(REFRESH_COOKIE, baseCookie());
    res.clearCookie(LOCK_COOKIE, baseCookie());
  }
}

export function setLockCookie(res: Response, lockToken: string) {
  if (env.isProd) res.clearCookie(LOCK_COOKIE, baseCookie());
  res.cookie(LOCK_COOKIE, lockToken, {
    ...sessionCookie(),
    maxAge: env.LOCK_UNLOCK_TTL_MINUTES * 60 * 1000,
  });
}

export function clearLockCookie(res: Response) {
  res.clearCookie(LOCK_COOKIE, sessionCookie());
  if (env.isProd) res.clearCookie(LOCK_COOKIE, baseCookie());
}

export function setOAuthStateCookie(res: Response, state: string) {
  res.cookie(OAUTH_STATE_COOKIE, state, {
    ...baseCookie(),
    maxAge: 10 * 60 * 1000,
  });
}

export function clearOAuthStateCookie(res: Response) {
  res.clearCookie(OAUTH_STATE_COOKIE, baseCookie());
}

export function extractAccessToken(req: Request): string | null {
  const cookieToken = req.cookies?.[ACCESS_COOKIE];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export function isLockUnlocked(req: Request, userId: string): boolean {
  const token = req.cookies?.[LOCK_COOKIE];
  if (typeof token !== 'string' || !token) return false;
  try {
    const payload = verifyLockToken(token);
    return payload.sub === userId;
  } catch {
    return false;
  }
}
