import type { Request } from 'express';
import crypto from 'node:crypto';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { hashSecret, randomToken, sha256, verifySecret } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../utils/tokens.js';
import { sendPasswordResetEmail, sendVerificationEmail } from './email.service.js';
import { logAudit } from './audit.service.js';
import { cache, CacheKeys, invalidateSessionCache, invalidateUserCache } from '../utils/cache.js';

function normalizeUsername(u: string): string {
  return u.trim().toLowerCase().replace(/^@/, '');
}

function normalizeEmail(e: string): string {
  return e.trim().toLowerCase();
}

function parseDeviceName(ua?: string): string {
  if (!ua) return 'Web Browser';
  if (/Edg\//i.test(ua)) return 'Microsoft Edge';
  if (/Chrome\//i.test(ua)) return 'Google Chrome';
  if (/Firefox\//i.test(ua)) return 'Mozilla Firefox';
  if (/Safari\//i.test(ua)) return 'Safari';
  return 'Web Browser';
}

const fullUserSelect = {
  id: true,
  displayName: true,
  username: true,
  email: true,
  emailVerified: true,
  avatar: true,
  phone: true,
  status: true,
  lastSeen: true,
  isActive: true,
  deletedAt: true,
  createdAt: true,
  profile: true,
  settings: true,
  oauthAccounts: { select: { provider: true, email: true, createdAt: true } },
  credential: { select: { passwordHash: true, chatLockPinHash: true } },
} as const;

export function serializeMe(user: any) {
  return {
    id: user.id,
    displayName: user.displayName,
    username: user.username,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    avatar: user.avatar,
    phone: user.phone,
    status: user.status,
    lastSeen: user.lastSeen,
    createdAt: user.createdAt,
    bio: user.profile?.bio ?? '',
    statusMessage: user.profile?.statusMessage ?? '',
    website: user.profile?.website ?? '',
    location: user.profile?.location ?? '',
    settings: user.settings,
    hasPassword: Boolean(user.credential?.passwordHash),
    hasChatLockPin: Boolean(user.credential?.chatLockPinHash),
    connectedProviders: (user.oauthAccounts ?? []).map((a: any) => ({
      provider: a.provider,
      email: a.email,
      connectedAt: a.createdAt,
    })),
  };
}

async function createSessionTokens(userId: string, req: Request, rememberMe = true) {
  const sessionId = crypto.randomUUID();
  const jti = randomToken(16);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  const refreshToken = signRefreshToken(userId, sessionId, jti, expiresAt);
  const accessToken = signAccessToken(userId, sessionId);

  const session = await prisma.userSession.create({
    data: {
      id: sessionId,
      userId,
      refreshTokenHash: sha256(refreshToken),
      userAgent: req.get('user-agent')?.slice(0, 300),
      ipAddress: (req.ip ?? req.socket?.remoteAddress)?.slice(0, 64),
      deviceName: parseDeviceName(req.get('user-agent')),
      expiresAt,
      rememberMe,
    },
  });

  return { session, accessToken, refreshToken, rememberMe };
}

export async function generateUniqueUsername(seed: string): Promise<string> {
  const base = seed
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 24) || 'user';

  const existing = await prisma.user.findUnique({ where: { username: base } });
  if (!existing) return base;

  for (let i = 0; i < 10; i++) {
    const candidate = `${base}_${Math.floor(1000 + Math.random() * 9000)}`;
    const taken = await prisma.user.findUnique({ where: { username: candidate } });
    if (!taken) return candidate;
  }
  return `${base}_${Date.now().toString(36).slice(-5)}`;
}

export const authService = {
  async checkUsernameAvailable(username: string): Promise<boolean> {
    const normalized = normalizeUsername(username);
    if (!normalized) return false;
    const found = await prisma.user.findUnique({ where: { username: normalized }, select: { id: true } });
    return !found;
  },

  async checkEmailAvailable(email: string): Promise<boolean> {
    const normalized = normalizeEmail(email);
    const found = await prisma.user.findUnique({ where: { email: normalized }, select: { id: true } });
    return !found;
  },

  async register(
    input: {
      fullName: string;
      username: string;
      email: string;
      password: string;
      avatar?: string;
      termsAccepted: boolean;
    },
    req: Request
  ) {
    if (!input.termsAccepted) {
      throw new AppError(400, 'TERMS_REQUIRED', 'You must accept the terms and conditions.');
    }

    const email = normalizeEmail(input.email);
    const username = normalizeUsername(input.username);

    const [existingEmail, existingUsername] = await Promise.all([
      prisma.user.findUnique({ where: { email }, select: { id: true } }),
      prisma.user.findUnique({ where: { username }, select: { id: true } }),
    ]);

    if (existingEmail) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }
    if (existingUsername) {
      throw new AppError(409, 'USERNAME_TAKEN', 'This username is already taken.');
    }

    const passwordHash = await hashSecret(input.password);
    const rawVerifyToken = randomToken(32);

    // Single nested Prisma write (no interactive transaction timeout on serverless Postgres)
    const user = await prisma.user.create({
      data: {
        displayName: input.fullName.trim(),
        username,
        email,
        avatar: input.avatar || null,
        termsAccepted: true,
        credential: {
          create: { passwordHash, passwordUpdatedAt: new Date() },
        },
        profile: { create: {} },
        settings: { create: {} },
        presence: { create: { isOnline: true, status: 'ONLINE' } },
        verificationTokens: {
          create: {
            email,
            tokenHash: sha256(rawVerifyToken),
            type: 'EMAIL_VERIFY',
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        },
      },
      select: fullUserSelect,
    });

    // Fire-and-forget email & audit so registration responds quickly
    void sendVerificationEmail(email, user.displayName, rawVerifyToken).catch(() => null);
    const tokens = await createSessionTokens(user.id, req, true);
    void logAudit('auth.register', { userId: user.id, req });

    return {
      user: serializeMe(user),
      ...tokens,
    };
  },

  async login(
    input: { identifier: string; password: string; rememberMe?: boolean },
    req: Request
  ) {
    const id = input.identifier.trim().toLowerCase().replace(/^@/, '');
    const user = await prisma.user.findFirst({
      where: {
        deletedAt: null,
        isActive: true,
        OR: [{ email: id }, { username: id }],
      },
      select: fullUserSelect,
    });

    if (!user) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email/username or password.');
    }

    if (!user.credential?.passwordHash) {
      throw new AppError(
        401,
        'OAUTH_ONLY',
        'This account uses Google Sign-In. Please continue with Google or reset your password.'
      );
    }

    const valid = await verifySecret(input.password, user.credential.passwordHash);
    if (!valid) {
      await logAudit('auth.login_failed', { userId: user.id, req });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email/username or password.');
    }

    const tokens = await createSessionTokens(user.id, req, input.rememberMe ?? true);
    await logAudit('auth.login', { userId: user.id, req });

    return {
      user: serializeMe(user),
      ...tokens,
    };
  },

  async refresh(refreshToken: string, req: Request) {
    let payload;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw new AppError(401, 'INVALID_REFRESH', 'Invalid refresh token.');
    }

    const incomingHash = sha256(refreshToken);
    const session = await prisma.userSession.findUnique({
      where: { id: payload.sid },
    });

    if (!session || session.isRevoked || session.userId !== payload.sub) {
      throw new AppError(401, 'SESSION_REVOKED', 'Session has been revoked.');
    }

    // Derive the successor deterministically so simultaneous tabs can receive the
    // same rotated cookie without treating a concurrent refresh as token theft.
    const expiresAt = session.expiresAt;
    if (!expiresAt || expiresAt <= new Date()) {
      throw new AppError(401, 'SESSION_EXPIRED', 'Session expired. Please sign in again.');
    }
    const nextJti = crypto.createHmac('sha256', env.JWT_REFRESH_SECRET).update(refreshToken).digest('hex');
    const newRefreshToken = signRefreshToken(session.userId, session.id, nextJti, expiresAt);
    const nextHash = sha256(newRefreshToken);
    const recentlyRotated = () =>
      Date.now() - session.lastActiveAt.getTime() < 10_000 && session.refreshTokenHash === nextHash;

    if (session.refreshTokenHash !== incomingHash && !recentlyRotated()) {
      // Refresh token reuse detection -> revoke session!
      await prisma.userSession.update({ where: { id: session.id }, data: { isRevoked: true } });
      await logAudit('auth.refresh_reuse_detected', { userId: session.userId, req });
      throw new AppError(401, 'TOKEN_REUSED', 'Session expired for security. Please sign in again.');
    }

    if (session.expiresAt && session.expiresAt < new Date()) {
      await prisma.userSession.update({ where: { id: session.id }, data: { isRevoked: true } });
      throw new AppError(401, 'SESSION_EXPIRED', 'Session expired. Please sign in again.');
    }

    const newAccessToken = signAccessToken(session.userId, session.id);

    if (session.refreshTokenHash === incomingHash) {
      const rotated = await prisma.userSession.updateMany({
        where: { id: session.id, refreshTokenHash: incomingHash, isRevoked: false },
        data: { refreshTokenHash: nextHash, lastActiveAt: new Date() },
      });
      if (!rotated.count) {
        const current = await prisma.userSession.findUnique({ where: { id: session.id } });
        if (!current || current.isRevoked || current.refreshTokenHash !== nextHash ||
            Date.now() - current.lastActiveAt.getTime() >= 10_000) {
          throw new AppError(401, 'SESSION_REVOKED', 'Session is no longer valid.');
        }
      }
    }

    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: fullUserSelect,
    });
    if (!user || user.deletedAt || !user.isActive) {
      throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is inactive.');
    }

    return {
      user: serializeMe(user),
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      rememberMe: session.rememberMe,
    };
  },

  async logout(sessionId?: string, userId?: string, req?: Request) {
    if (sessionId) {
      invalidateSessionCache(sessionId);
      await prisma.userSession
        .update({ where: { id: sessionId }, data: { isRevoked: true } })
        .catch(() => null);
    }
    if (userId) {
      invalidateUserCache(userId);
      await logAudit('auth.logout', { userId, req });
    }
  },

  async verifyEmail(rawToken: string, req: Request) {
    const tokenHash = sha256(rawToken);
    const record = await prisma.verificationToken.findUnique({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new AppError(400, 'INVALID_TOKEN', 'Verification link is invalid or expired.');
    }

    if (record.type === 'EMAIL_VERIFY' && record.userId) {
      await prisma.$transaction([
        prisma.user.update({ where: { id: record.userId }, data: { emailVerified: new Date() } }),
        prisma.verificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      ]);
      await logAudit('auth.email_verified', { userId: record.userId, req });
      invalidateUserCache(record.userId);
      return { message: 'Email verified successfully.' };
    }

    if (record.type === 'EMAIL_CHANGE' && record.userId && record.newEmail) {
      const taken = await prisma.user.findUnique({ where: { email: record.newEmail } });
      if (taken) throw new AppError(409, 'EMAIL_TAKEN', 'That email address is already in use.');
      await prisma.$transaction([
        prisma.user.update({
          where: { id: record.userId },
          data: { email: record.newEmail, emailVerified: new Date() },
        }),
        prisma.verificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      ]);
      await logAudit('auth.email_changed', { userId: record.userId, req });
      invalidateUserCache(record.userId);
      return { message: 'Email updated and verified.' };
    }

    throw new AppError(400, 'INVALID_TOKEN', 'Invalid verification token type.');
  },

  async resendVerification(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, displayName: true, emailVerified: true },
    });
    if (!user?.email) throw new AppError(400, 'NO_EMAIL', 'No email attached to this account.');
    if (user.emailVerified) return { message: 'Email is already verified.' };

    const raw = randomToken(32);
    await prisma.verificationToken.create({
      data: {
        userId: user.id,
        email: user.email,
        tokenHash: sha256(raw),
        type: 'EMAIL_VERIFY',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    await sendVerificationEmail(user.email, user.displayName, raw);
    return { message: 'Verification email sent.' };
  },

  async forgotPassword(emailInput: string, req: Request) {
    const email = normalizeEmail(emailInput);
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, displayName: true, deletedAt: true },
    });

    // Always return generic success message to prevent email enumeration
    if (user && !user.deletedAt && user.email) {
      const raw = randomToken(32);
      await prisma.verificationToken.create({
        data: {
          userId: user.id,
          email: user.email,
          tokenHash: sha256(raw),
          type: 'PASSWORD_RESET',
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      await sendPasswordResetEmail(user.email, user.displayName, raw);
      await logAudit('auth.password_reset_requested', { userId: user.id, req });
    }

    return { message: 'If an account exists for that email, a reset link has been sent.' };
  },

  async resetPassword(rawToken: string, newPassword: string, req: Request) {
    const tokenHash = sha256(rawToken);
    const record = await prisma.verificationToken.findUnique({ where: { tokenHash } });
    if (!record || record.type !== 'PASSWORD_RESET' || !record.userId || record.usedAt || record.expiresAt < new Date()) {
      throw new AppError(400, 'INVALID_TOKEN', 'Password reset link is invalid or expired.');
    }

    const passwordHash = await hashSecret(newPassword);
    await prisma.$transaction([
      prisma.userCredential.upsert({
        where: { userId: record.userId },
        create: { userId: record.userId, passwordHash, passwordUpdatedAt: new Date() },
        update: { passwordHash, passwordUpdatedAt: new Date() },
      }),
      prisma.verificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      // Revoke all existing sessions for security
      prisma.userSession.updateMany({ where: { userId: record.userId }, data: { isRevoked: true } }),
    ]);

    await logAudit('auth.password_reset_completed', { userId: record.userId, req });
    invalidateUserCache(record.userId);
    return { message: 'Password has been reset. Please sign in with your new password.' };
  },

  async changePassword(userId: string, currentPassword: string | undefined, newPassword: string, req: Request) {
    const cred = await prisma.userCredential.findUnique({ where: { userId } });
    if (cred?.passwordHash) {
      if (!currentPassword) {
        throw new AppError(400, 'CURRENT_PASSWORD_REQUIRED', 'Enter your current password.');
      }
      const ok = await verifySecret(currentPassword, cred.passwordHash);
      if (!ok) {
        throw new AppError(401, 'WRONG_PASSWORD', 'Current password is incorrect.');
      }
    }

    const passwordHash = await hashSecret(newPassword);
    await prisma.userCredential.upsert({
      where: { userId },
      create: { userId, passwordHash, passwordUpdatedAt: new Date() },
      update: { passwordHash, passwordUpdatedAt: new Date() },
    });
    await logAudit('auth.password_changed', { userId, req });
    invalidateUserCache(userId);
    return { message: 'Password updated successfully.' };
  },

  /**
   * Google OAuth 2.0 handler using verified Google profile info.
   * Connects to an existing user identity if emails match and are verified,
   * never creating duplicate accounts unnecessarily.
   */
  async handleGoogleProfile(
    profile: {
      sub: string;
      email: string;
      email_verified: boolean;
      name?: string;
      picture?: string;
    },
    req: Request,
    linkToUserId?: string
  ) {
    if (!profile.email || !profile.email_verified) {
      throw new AppError(400, 'GOOGLE_EMAIL_UNVERIFIED', 'Google account email must be verified.');
    }

    const email = normalizeEmail(profile.email);

    // Explicit account linking flow
    if (linkToUserId) {
      const existingOAuth = await prisma.oAuthAccount.findUnique({
        where: { provider_providerAccountId: { provider: 'GOOGLE', providerAccountId: profile.sub } },
      });
      if (existingOAuth && existingOAuth.userId !== linkToUserId) {
        throw new AppError(409, 'GOOGLE_ALREADY_LINKED', 'This Google account is already linked to another user.');
      }
      await prisma.oAuthAccount.upsert({
        where: { provider_providerAccountId: { provider: 'GOOGLE', providerAccountId: profile.sub } },
        create: { userId: linkToUserId, provider: 'GOOGLE', providerAccountId: profile.sub, email },
        update: { email },
      });
      await logAudit('auth.google_linked', { userId: linkToUserId, req });
      invalidateUserCache(linkToUserId);
      const user = await prisma.user.findUniqueOrThrow({ where: { id: linkToUserId }, select: fullUserSelect });
      const tokens = await createSessionTokens(user.id, req, true);
      return { user: serializeMe(user), ...tokens };
    }

    // 1. Check existing OAuth account
    const oauth = await prisma.oAuthAccount.findUnique({
      where: { provider_providerAccountId: { provider: 'GOOGLE', providerAccountId: profile.sub } },
      include: { user: { select: fullUserSelect } },
    });

    if (oauth?.user && !oauth.user.deletedAt) {
      const tokens = await createSessionTokens(oauth.user.id, req, true);
      await logAudit('auth.google_login', { userId: oauth.user.id, req });
      return { user: serializeMe(oauth.user), ...tokens };
    }

    // 2. Check existing user with verified matching email -> link safely
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: fullUserSelect,
    });

    if (existingUser && !existingUser.deletedAt) {
      await prisma.oAuthAccount.create({
        data: {
          userId: existingUser.id,
          provider: 'GOOGLE',
          providerAccountId: profile.sub,
          email,
        },
      });
      if (!existingUser.emailVerified) {
        await prisma.user.update({ where: { id: existingUser.id }, data: { emailVerified: new Date() } });
      }
      await logAudit('auth.google_auto_linked', { userId: existingUser.id, req });
      const updated = await prisma.user.findUniqueOrThrow({ where: { id: existingUser.id }, select: fullUserSelect });
      const tokens = await createSessionTokens(updated.id, req, true);
      return { user: serializeMe(updated), ...tokens };
    }

    // 3. Create new user
    const username = await generateUniqueUsername(profile.name || email.split('@')[0]);
    const created = await prisma.user.create({
      data: {
        displayName: (profile.name || email.split('@')[0]).slice(0, 80),
        username,
        email,
        emailVerified: new Date(),
        avatar: profile.picture || null,
        termsAccepted: true,
        credential: { create: {} },
        profile: { create: {} },
        settings: { create: {} },
        presence: { create: { isOnline: true, status: 'ONLINE' } },
        oauthAccounts: {
          create: {
            provider: 'GOOGLE',
            providerAccountId: profile.sub,
            email,
          },
        },
      },
      select: fullUserSelect,
    });

    const tokens = await createSessionTokens(created.id, req, true);
    await logAudit('auth.google_register', { userId: created.id, req });
    return { user: serializeMe(created), ...tokens };
  },

  async verifyGoogleIdToken(idToken: string) {
    if (!env.GOOGLE_CLIENT_ID) {
      throw new AppError(503, 'GOOGLE_NOT_CONFIGURED', 'Google OAuth is not configured on this server.');
    }
    const resp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    if (!resp.ok) {
      throw new AppError(401, 'GOOGLE_TOKEN_INVALID', 'Google authentication token is invalid.');
    }
    const data = (await resp.json()) as any;
    if (data.aud !== env.GOOGLE_CLIENT_ID) {
      throw new AppError(401, 'GOOGLE_AUD_MISMATCH', 'Google token audience mismatch.');
    }
    return {
      sub: String(data.sub),
      email: String(data.email),
      email_verified: data.email_verified === true || data.email_verified === 'true',
      name: data.name as string | undefined,
      picture: data.picture as string | undefined,
    };
  },

  async exchangeGoogleCode(code: string) {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      throw new AppError(503, 'GOOGLE_NOT_CONFIGURED', 'Google OAuth is not configured on this server.');
    }
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: env.GOOGLE_CALLBACK_URL,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) {
      throw new AppError(401, 'GOOGLE_EXCHANGE_FAILED', 'Failed to exchange Google authorization code.');
    }
    const tokenData = (await tokenRes.json()) as any;
    if (tokenData.id_token) {
      return this.verifyGoogleIdToken(tokenData.id_token);
    }
    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!profileRes.ok) {
      throw new AppError(401, 'GOOGLE_PROFILE_FAILED', 'Unable to fetch Google profile.');
    }
    const p = (await profileRes.json()) as any;
    return {
      sub: String(p.sub),
      email: String(p.email),
      email_verified: Boolean(p.email_verified),
      name: p.name as string | undefined,
      picture: p.picture as string | undefined,
    };
  },

  async getMe(userId: string) {
    const key = CacheKeys.userMe(userId);
    const cached = cache.get<ReturnType<typeof serializeMe>>(key);
    if (cached) return cached;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: fullUserSelect,
    });
    if (!user || user.deletedAt) throw new AppError(404, 'NOT_FOUND', 'User not found.');
    const serialized = serializeMe(user);
    cache.set(key, serialized, 30_000);
    return serialized;
  },

  async getSessions(userId: string, currentSessionId: string) {
    const sessions = await prisma.userSession.findMany({
      where: { userId, isRevoked: false, socketId: null },
      orderBy: { lastActiveAt: 'desc' },
      select: {
        id: true,
        deviceName: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        lastActiveAt: true,
      },
    });
    return sessions.map((s) => ({ ...s, isCurrent: s.id === currentSessionId }));
  },

  async revokeSession(userId: string, sessionId: string) {
    const updated = await prisma.userSession.updateMany({
      where: { id: sessionId, userId },
      data: { isRevoked: true },
    });
    if (updated.count === 0) throw new AppError(404, 'NOT_FOUND', 'Session not found.');
    invalidateSessionCache(sessionId);
    return { revoked: true };
  },
};
