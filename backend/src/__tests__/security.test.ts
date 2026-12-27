import { describe, expect, it } from 'vitest';
import { hashSecret, inviteToken, safeEqual, sha256, verifySecret } from '../utils/crypto.js';
import { sanitizePresenceForViewer } from '../services/privacy.service.js';
import { classifyMime, sanitizeFileName } from '../services/storage.service.js';

describe('Crypto & Security Helpers', () => {
  it('hashes and verifies passwords securely with bcrypt', async () => {
    const hash = await hashSecret('StrongPass!2026');
    expect(hash).not.toBe('StrongPass!2026');
    expect(hash.startsWith('$2')).toBe(true);
    expect(await verifySecret('StrongPass!2026', hash)).toBe(true);
    expect(await verifySecret('WrongPassword', hash)).toBe(false);
  });

  it('produces deterministic SHA-256 hashes and constant-time equality', () => {
    const a = sha256('token-123');
    const b = sha256('token-123');
    const c = sha256('token-456');
    expect(safeEqual(a, b)).toBe(true);
    expect(safeEqual(a, c)).toBe(false);
  });

  it('generates opaque URL-safe invitation tokens', () => {
    const t1 = inviteToken();
    const t2 = inviteToken();
    expect(t1.length).toBeGreaterThanOrEqual(20);
    expect(t1).not.toBe(t2);
    expect(/^[A-Za-z0-9_-]+$/.test(t1)).toBe(true);
  });
});

describe('Privacy Filtering', () => {
  const target = {
    id: 'user-b',
    displayName: 'Bob',
    username: 'bob',
    avatar: '/uploads/bob.png',
    status: 'ONLINE' as const,
    lastSeen: new Date('2026-01-01T10:00:00Z'),
    settings: {
      showOnlineStatus: false,
      showLastSeen: 'CONTACTS' as const,
    },
  };

  it('hides online status when showOnlineStatus is false', () => {
    const res = sanitizePresenceForViewer(target, 'user-a', false, false);
    expect(res.status).toBe('OFFLINE');
    expect(res.lastSeen).toBeNull();
    expect(res.isOnlineHidden).toBe(true);
  });

  it('reveals lastSeen to contacts while still hiding online status', () => {
    const res = sanitizePresenceForViewer(target, 'user-a', true, false);
    expect(res.status).toBe('OFFLINE');
    expect(res.lastSeen).toEqual(target.lastSeen);
  });

  it('always shows own presence to self', () => {
    const res = sanitizePresenceForViewer(target, 'user-b', false, false);
    expect(res.status).toBe('ONLINE');
    expect(res.lastSeen).toEqual(target.lastSeen);
  });

  it('redacts avatar, online status, and lastSeen for blocked users', () => {
    const res = sanitizePresenceForViewer(target, 'user-a', true, true);
    expect(res.status).toBe('OFFLINE');
    expect(res.lastSeen).toBeNull();
    expect(res.avatar).toBeNull();
  });
});

describe('File Upload Validation', () => {
  it('allows safe media and document MIME types and rejects executables', () => {
    expect(classifyMime('image/png')?.category).toBe('IMAGE');
    expect(classifyMime('video/mp4')?.category).toBe('VIDEO');
    expect(classifyMime('application/pdf')?.category).toBe('FILE');
    expect(classifyMime('audio/webm;codecs=opus')?.category).toBe('VOICE');
    expect(classifyMime('application/x-msdownload')).toBeUndefined();
    expect(classifyMime('text/html')).toBeUndefined();
  });

  it('sanitizes path traversal attempts in file names', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('my report (final).pdf')).toBe('my report (final).pdf');
  });
});
