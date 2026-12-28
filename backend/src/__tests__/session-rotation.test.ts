import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  userSession: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
  user: { findUnique: vi.fn() },
}));
vi.mock('../config/database.js', () => ({ prisma: db }));
vi.mock('../services/audit.service.js', () => ({ logAudit: vi.fn() }));
import { authService } from '../services/auth.service.js';
import { sha256 } from '../utils/crypto.js';
import { signRefreshToken } from '../utils/tokens.js';
import type { Request } from 'express';

const req = { get: () => 'test browser' } as unknown as Request;
let token: string;
let session: { id: string; userId: string; refreshTokenHash: string; isRevoked: boolean;
  expiresAt: Date; lastActiveAt: Date; rememberMe: boolean };

beforeEach(() => {
  vi.resetAllMocks();
  const expiresAt = new Date(Date.now() + 86_400_000);
  token = signRefreshToken('user', 'session', 'initial', expiresAt);
  session = { id: 'session', userId: 'user', refreshTokenHash: sha256(token), isRevoked: false,
    expiresAt, lastActiveAt: new Date(), rememberMe: true };
  db.userSession.findUnique.mockImplementation(async () => ({ ...session }));
  db.userSession.updateMany.mockImplementation(async ({ where, data }) => {
    if (where.refreshTokenHash !== session.refreshTokenHash || session.isRevoked) return { count: 0 };
    Object.assign(session, data);
    return { count: 1 };
  });
  db.userSession.update.mockImplementation(async ({ data }) => Object.assign(session, data));
  db.user.findUnique.mockResolvedValue({ id: 'user', displayName: 'User', isActive: true });
});

describe('refresh rotation', () => {
  it('returns the same successor for concurrent refreshes', async () => {
    const [a, b] = await Promise.all([authService.refresh(token, req), authService.refresh(token, req)]);
    expect(a.refreshToken).toBe(b.refreshToken);
    expect(session.refreshTokenHash).toBe(sha256(a.refreshToken));
    expect(session.isRevoked).toBe(false);
    expect(a.rememberMe).toBe(true);
  });

  it('revokes a session when an old token is replayed outside the overlap', async () => {
    await authService.refresh(token, req);
    session.lastActiveAt = new Date(Date.now() - 20_000);
    await expect(authService.refresh(token, req)).rejects.toMatchObject({ code: 'TOKEN_REUSED' });
    expect(session.isRevoked).toBe(true);
  });
});
