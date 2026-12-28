import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { authRateLimiter, requireAuth } from '../middleware/auth.js';
import { authService } from '../services/auth.service.js';
import { randomToken } from '../utils/crypto.js';
import { AppError, asyncHandler, ok } from '../utils/errors.js';
import { cache } from '../utils/cache.js';
import {
  OAUTH_STATE_COOKIE,
  REFRESH_COOKIE,
  clearAuthCookies,
  clearOAuthStateCookie,
  extractAccessToken,
  setAuthCookies,
  setOAuthStateCookie,
  verifyAccessToken,
} from '../utils/tokens.js';

export const authRouter = Router();

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(30, 'Username must be at most 30 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores'),
  email: z.string().trim().email('Please enter a valid email address').max(180),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
  avatar: z.string().max(500).optional(),
  termsAccepted: z.boolean().refine((v) => v === true, 'You must accept the terms and conditions'),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your email or username').max(180),
  password: z.string().min(1, 'Enter your password').max(128),
  rememberMe: z.boolean().optional().default(true),
});

authRouter.get(
  '/config',
  (_req, res) => {
    ok(res, {
      googleEnabled: Boolean(env.GOOGLE_CLIENT_ID),
      googleRedirectEnabled: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    });
  }
);

authRouter.get(
  '/check-username',
  asyncHandler(async (req, res) => {
    const username = z.string().trim().min(1).max(40).parse(req.query.username ?? '');
    const available = await authService.checkUsernameAvailable(username);
    ok(res, { available });
  })
);

authRouter.get(
  '/check-email',
  asyncHandler(async (req, res) => {
    const email = z.string().trim().email().parse(req.query.email ?? '');
    const available = await authService.checkEmailAvailable(email);
    ok(res, { available });
  })
);

authRouter.post(
  '/register',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const input = registerSchema.parse(req.body);
    const result = await authService.register(input, req);
    setAuthCookies(res, result.accessToken, result.refreshToken, result.rememberMe);
    ok(res, { user: result.user }, 201);
  })
);

authRouter.post(
  '/login',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const input = loginSchema.parse(req.body);
    const result = await authService.login(input, req);
    setAuthCookies(res, result.accessToken, result.refreshToken, input.rememberMe);
    ok(res, { user: result.user });
  })
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const refreshToken = req.cookies?.[REFRESH_COOKIE];
    if (!refreshToken || typeof refreshToken !== 'string') {
      throw new AppError(401, 'NO_REFRESH_TOKEN', 'No active session found.');
    }
    const result = await authService.refresh(refreshToken, req);
    setAuthCookies(res, result.accessToken, result.refreshToken, result.rememberMe);
    ok(res, { user: result.user });
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    let sessionId: string | undefined;
    let userId: string | undefined;
    const refreshToken = req.cookies?.[REFRESH_COOKIE];
    if (refreshToken && typeof refreshToken === 'string') {
      try {
        const { verifyRefreshToken } = await import('../utils/tokens.js');
        const payload = verifyRefreshToken(refreshToken);
        sessionId = payload.sid;
        userId = payload.sub;
      } catch {
        // Ignore invalid cookie on logout
      }
    }
    if (!sessionId) {
      const accessToken = extractAccessToken(req);
      if (accessToken) {
        try {
          const payload = verifyAccessToken(accessToken);
          sessionId = payload.sid;
          userId = payload.sub;
        } catch { /* No valid session cookie remains. */ }
      }
    }
    await authService.logout(sessionId, userId, req);
    clearAuthCookies(res);
    ok(res, { loggedOut: true });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await authService.getMe(req.authUser!.id);
    ok(res, { user });
  })
);

authRouter.post(
  '/verify-email',
  asyncHandler(async (req, res) => {
    const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
    ok(res, await authService.verifyEmail(token, req));
  })
);

authRouter.post(
  '/resend-verification',
  requireAuth,
  authRateLimiter,
  asyncHandler(async (req, res) => {
    ok(res, await authService.resendVerification(req.authUser!.id));
  })
);

authRouter.post(
  '/forgot-password',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const { email } = z.object({ email: z.string().trim().email() }).parse(req.body);
    ok(res, await authService.forgotPassword(email, req));
  })
);

authRouter.post(
  '/reset-password',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        token: z.string().min(10),
        password: z.string().min(8).max(128),
      })
      .parse(req.body);
    ok(res, await authService.resetPassword(input.token, input.password, req));
  })
);

authRouter.post(
  '/change-password',
  requireAuth,
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        currentPassword: z.string().optional(),
        newPassword: z.string().min(8).max(128),
      })
      .parse(req.body);
    ok(res, await authService.changePassword(req.authUser!.id, input.currentPassword, input.newPassword, req));
  })
);

authRouter.get(
  '/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, await authService.getSessions(req.authUser!.id, req.authUser!.sessionId));
  })
);

authRouter.delete(
  '/sessions/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, await authService.revokeSession(req.authUser!.id, String(req.params.id)));
  })
);

/**
 * Google OAuth 2.0 via ID token (Google Identity Services button)
 */
authRouter.post(
  '/google',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const { credential, link } = z
      .object({
        credential: z.string().min(20),
        link: z.boolean().optional(),
      })
      .parse(req.body);

    const profile = await authService.verifyGoogleIdToken(credential);
    let linkToUserId: string | undefined;
    if (link && req.cookies?.relay_access) {
      const { verifyAccessToken } = await import('../utils/tokens.js');
      try {
        linkToUserId = verifyAccessToken(req.cookies.relay_access).sub;
      } catch {
        throw new AppError(401, 'UNAUTHORIZED', 'Sign in first to link a Google account.');
      }
    }
    const result = await authService.handleGoogleProfile(profile, req, linkToUserId);
    setAuthCookies(res, result.accessToken, result.refreshToken, true);
    ok(res, { user: result.user });
  })
);

/**
 * Google OAuth 2.0 Authorization Code Redirect Flow
 */
authRouter.get(
  '/google/start',
  (req, res) => {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      res.redirect(`${env.CLIENT_URL}/login?error=google_not_configured`);
      return;
    }
    const state = randomToken(24);
    const mode = req.query.mode === 'link' ? 'link' : 'login';
    if (mode === 'link') {
      const token = extractAccessToken(req);
      if (token) {
        try {
          const payload = verifyAccessToken(token);
          cache.set(`oauth_link:${state}`, payload.sub, 10 * 60 * 1000);
        } catch {
          res.redirect(`${env.CLIENT_URL}/app?error=oauth_link_auth`);
          return;
        }
      } else {
        res.redirect(`${env.CLIENT_URL}/login?error=oauth_link_auth`);
        return;
      }
    }
    setOAuthStateCookie(res, state);
    const params = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: env.GOOGLE_CALLBACK_URL,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      access_type: 'offline',
      prompt: 'select_account',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }
);

authRouter.get(
  '/google/callback',
  asyncHandler(async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const expectedState = req.cookies?.[OAUTH_STATE_COOKIE];
    clearOAuthStateCookie(res);

    if (!code || !state || !expectedState || state !== expectedState) {
      res.redirect(`${env.CLIENT_URL}/login?error=oauth_state_invalid`);
      return;
    }

    const linkToUserId = cache.get<string>(`oauth_link:${state}`);
    cache.delete(`oauth_link:${state}`);

    try {
      const profile = await authService.exchangeGoogleCode(code);
      const result = await authService.handleGoogleProfile(profile, req, linkToUserId);
      setAuthCookies(res, result.accessToken, result.refreshToken, true);
      res.redirect(`${env.CLIENT_URL}/app${linkToUserId ? '?googleLinked=1' : ''}`);
    } catch (err) {
      const msg = err instanceof AppError ? err.code : 'oauth_failed';
      res.redirect(`${env.CLIENT_URL}/${linkToUserId ? 'app' : 'login'}?error=${encodeURIComponent(msg)}`);
    }
  })
);
