import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/database.js';
import { assertConversationUnlockedForUser, requireAuth, searchRateLimiter, uploadRateLimiter } from '../middleware/auth.js';
import { authRouter } from './auth.routes.js';
import { socialRouter } from './social.routes.js';
import { mediaRouter } from './media.routes.js';
import { communityRouter } from './community.routes.js';
import { userService } from '../services/user.service.js';
import { conversationService } from '../services/conversation.service.js';
import { messageService } from '../services/message.service.js';
import { groupService } from '../services/group.service.js';
import { persistUploadedFile, uploadMiddleware } from '../services/storage.service.js';
import { hashSecret, verifySecret } from '../utils/crypto.js';
import { clearAuthCookies, clearLockCookie, isLockUnlocked, setLockCookie, signLockToken } from '../utils/tokens.js';
import { AppError, asyncHandler, ok } from '../utils/errors.js';
import { logAudit } from '../services/audit.service.js';
import { invalidateUserCache } from '../utils/cache.js';

export const api = Router();

api.get('/health', (_req, res) => {
  ok(res, { status: 'ok', service: 'relay-api', timestamp: new Date().toISOString() });
});

// Public invite preview so /invite/:token can show group card before login
api.get(
  '/groups/invite/:token/preview',
  asyncHandler(async (req, res) => {
    ok(res, await groupService.previewInvitation(String(req.params.token)));
  })
);

// Persistent media serving (View Once route enforces auth inside mediaRouter!)
api.use('/media', mediaRouter);

// Mount auth routes
api.use('/auth', authRouter);

// Communities (public invite preview handled inside communityRouter before auth)
api.use('/communities', communityRouter);

// Everything below requires authentication
api.use(requireAuth);

// Mount social routes (stories, stickers, gifs, music, calls, notifications)
api.use(socialRouter);

// Single fast bootstrap endpoint for instant dashboard load/refresh
api.get(
  '/bootstrap',
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    const { authService } = await import('../services/auth.service.js');
    const [user, conversations, unreadNotifications, lockedCount] = await Promise.all([
      authService.getMe(userId),
      conversationService.list(userId, { includeArchived: false }),
      prisma.notification.count({ where: { userId, isRead: false } }),
      prisma.lockedChat.count({ where: { userId } }),
    ]);
    ok(res, {
      user,
      conversations,
      unreadNotifications,
      lockStatus: {
        hasPin: Boolean(user.hasChatLockPin),
        isUnlocked: isLockUnlocked(req, userId),
        lockedCount,
      },
    });
  })
);

// ============================================
// USERS, PROFILE, CONTACTS, BLOCKING, REPORTS
// ============================================

api.get(
  '/users/me',
  asyncHandler(async (req, res) => {
    const { authService } = await import('../services/auth.service.js');
    ok(res, await authService.getMe(req.authUser!.id));
  })
);

api.get(
  '/users/search',
  searchRateLimiter,
  asyncHandler(async (req, res) => {
    const q = z.string().trim().max(120).parse(req.query.q ?? '');
    ok(res, await userService.search(req.authUser!.id, q));
  })
);

api.patch(
  '/users/profile',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        displayName: z.string().trim().min(1).max(80).optional(),
        username: z
          .string()
          .trim()
          .min(3)
          .max(30)
          .regex(/^[a-zA-Z0-9_]+$/)
          .optional(),
        bio: z.string().max(300).optional(),
        statusMessage: z.string().max(120).optional(),
        phone: z.string().max(30).nullable().optional(),
        avatar: z.string().max(500).nullable().optional(),
        website: z.string().max(200).nullable().optional(),
        location: z.string().max(100).nullable().optional(),
      })
      .parse(req.body);
    const updated = await userService.updateProfile(req.authUser!.id, input);
    invalidateUserCache(req.authUser!.id);
    ok(res, updated);
  })
);

api.post(
  '/users/request-email-change',
  asyncHandler(async (req, res) => {
    const { email } = z.object({ email: z.string().trim().email() }).parse(req.body);
    ok(res, await userService.requestEmailChange(req.authUser!.id, email));
  })
);

api.delete(
  '/users/me',
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { deletedAt: new Date(), isActive: false, status: 'OFFLINE' } }),
      prisma.userSession.updateMany({ where: { userId }, data: { isRevoked: true } }),
    ]);
    await logAudit('account.deleted', { userId, req });
    invalidateUserCache(userId);
    clearAuthCookies(res);
    ok(res, { deleted: true });
  })
);

api.get(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const user = await userService.getPublicProfile(String(req.params.id), req.authUser!.id);
    if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
    ok(res, user);
  })
);

// Contacts
api.get(
  '/contacts',
  asyncHandler(async (req, res) => {
    ok(res, await userService.listContacts(req.authUser!.id));
  })
);

api.post(
  '/contacts',
  asyncHandler(async (req, res) => {
    const input = z.object({ userId: z.string().uuid(), nickname: z.string().max(80).optional() }).parse(req.body);
    ok(res, await userService.addContact(req.authUser!.id, input.userId, input.nickname), 201);
  })
);

api.delete(
  '/contacts/:userId',
  asyncHandler(async (req, res) => {
    ok(res, await userService.removeContact(req.authUser!.id, String(req.params.userId)));
  })
);

// Blocking
api.get(
  '/blocked',
  asyncHandler(async (req, res) => {
    ok(res, await userService.listBlocked(req.authUser!.id));
  })
);

api.post(
  '/blocked',
  asyncHandler(async (req, res) => {
    const input = z.object({ userId: z.string().uuid(), reason: z.string().max(200).optional() }).parse(req.body);
    const row = await userService.blockUser(req.authUser!.id, input.userId, input.reason);
    await logAudit('user.blocked', { userId: req.authUser!.id, entityType: 'user', entityId: input.userId, req });
    ok(res, row, 201);
  })
);

api.delete(
  '/blocked/:userId',
  asyncHandler(async (req, res) => {
    ok(res, await userService.unblockUser(req.authUser!.id, String(req.params.userId)));
  })
);

// Reports
api.post(
  '/reports',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        targetUserId: z.string().uuid().optional(),
        targetMessageId: z.string().uuid().optional(),
        targetGroupId: z.string().uuid().optional(),
        reason: z.string().trim().min(2).max(120),
        details: z.string().trim().max(1000).optional(),
      })
      .parse(req.body);
    const report = await userService.createReport(req.authUser!.id, input);
    await logAudit('report.created', { userId: req.authUser!.id, entityType: 'report', entityId: report.id, req });
    ok(res, report, 201);
  })
);

// ============================================
// CONVERSATIONS & LOCKED CHATS
// ============================================

api.get(
  '/conversations',
  asyncHandler(async (req, res) => {
    const filter = String(req.query.filter ?? 'active');
    const unlocked = isLockUnlocked(req, req.authUser!.id);
    if (filter === 'locked') {
      if (!unlocked) {
        throw new AppError(423, 'CHAT_LOCKED', 'Unlock your locked chats with your PIN first.');
      }
      ok(res, await conversationService.list(req.authUser!.id, { onlyLocked: true, unlocked: true }));
      return;
    }
    if (filter === 'archived') {
      ok(res, await conversationService.list(req.authUser!.id, { onlyArchived: true }));
      return;
    }
    ok(res, await conversationService.list(req.authUser!.id, { includeArchived: filter === 'all' }));
  })
);

api.post(
  '/conversations',
  asyncHandler(async (req, res) => {
    const { receiverId } = z.object({ receiverId: z.string().uuid() }).parse(req.body);
    ok(res, await conversationService.privateFor(req.authUser!.id, receiverId));
  })
);

api.get(
  '/conversations/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await assertConversationUnlockedForUser(req, req.authUser!.id, id);
    ok(res, await conversationService.getById(id, req.authUser!.id));
  })
);

api.patch(
  '/conversations/:id/preferences',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        isArchived: z.boolean().optional(),
        isMuted: z.boolean().optional(),
        isPinned: z.boolean().optional(),
      })
      .parse(req.body);
    ok(res, await conversationService.updateParticipantPrefs(String(req.params.id), req.authUser!.id, input));
  })
);

api.delete(
  '/conversations/:id',
  asyncHandler(async (req, res) => {
    ok(res, await conversationService.clearForUser(String(req.params.id), req.authUser!.id));
  })
);

api.get(
  '/conversations/:id/media',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await assertConversationUnlockedForUser(req, req.authUser!.id, id);
    const kind = z.enum(['media', 'files', 'music', 'all']).default('all').parse(req.query.kind ?? 'all');
    ok(res, await conversationService.getSharedMedia(id, req.authUser!.id, kind));
  })
);

api.get(
  '/conversations/:id/pinned',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await assertConversationUnlockedForUser(req, req.authUser!.id, id);
    ok(res, await messageService.getPinned(id, req.authUser!.id));
  })
);

api.get(
  '/conversations/:id/search',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await assertConversationUnlockedForUser(req, req.authUser!.id, id);
    const q = z.string().trim().max(120).parse(req.query.q ?? '');
    ok(res, await messageService.searchInConversation(id, req.authUser!.id, q));
  })
);

// Chat Lock APIs
api.get(
  '/chat-lock/status',
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    const [cred, count] = await Promise.all([
      prisma.userCredential.findUnique({ where: { userId }, select: { chatLockPinHash: true } }),
      prisma.lockedChat.count({ where: { userId } }),
    ]);
    ok(res, {
      hasPin: Boolean(cred?.chatLockPinHash),
      isUnlocked: isLockUnlocked(req, userId),
      lockedCount: count,
    });
  })
);

api.post(
  '/chat-lock/pin',
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    const input = z
      .object({
        pin: z.string().regex(/^\d{4,8}$/, 'PIN must be 4 to 8 digits'),
        currentPin: z.string().optional(),
      })
      .parse(req.body);

    const cred = await prisma.userCredential.findUnique({ where: { userId } });
    if (cred?.chatLockPinHash) {
      if (!input.currentPin) throw new AppError(400, 'CURRENT_PIN_REQUIRED', 'Enter your current PIN.');
      const valid = await verifySecret(input.currentPin, cred.chatLockPinHash);
      if (!valid) throw new AppError(401, 'INVALID_PIN', 'Current PIN is incorrect.');
    }

    const hash = await hashSecret(input.pin);
    await prisma.userCredential.upsert({
      where: { userId },
      create: { userId, chatLockPinHash: hash, chatLockUpdatedAt: new Date() },
      update: { chatLockPinHash: hash, chatLockUpdatedAt: new Date() },
    });
    setLockCookie(res, signLockToken(userId));
    invalidateUserCache(userId);
    await logAudit('chat_lock.pin_set', { userId, req });
    ok(res, { hasPin: true, isUnlocked: true });
  })
);

api.post(
  '/chat-lock/unlock',
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    const { pin } = z.object({ pin: z.string().min(4).max(32) }).parse(req.body);
    const cred = await prisma.userCredential.findUnique({ where: { userId } });
    if (!cred?.chatLockPinHash) {
      throw new AppError(400, 'PIN_NOT_SET', 'Set a chat lock PIN first.');
    }
    const valid = await verifySecret(pin, cred.chatLockPinHash);
    if (!valid) {
      await logAudit('chat_lock.unlock_failed', { userId, req });
      throw new AppError(401, 'INVALID_PIN', 'Incorrect PIN.');
    }
    setLockCookie(res, signLockToken(userId));
    await prisma.lockedChat.updateMany({ where: { userId }, data: { lastUnlockedAt: new Date() } });
    ok(res, { isUnlocked: true });
  })
);

api.post(
  '/chat-lock/relock',
  (_req, res) => {
    clearLockCookie(res);
    ok(res, { isUnlocked: false });
  }
);

api.post(
  '/chat-lock/recover',
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    const { accountPassword, newPin } = z
      .object({
        accountPassword: z.string().min(1),
        newPin: z.string().regex(/^\d{4,8}$/, 'PIN must be 4 to 8 digits'),
      })
      .parse(req.body);
    const cred = await prisma.userCredential.findUnique({ where: { userId } });
    if (!cred?.passwordHash) {
      throw new AppError(400, 'NO_PASSWORD', 'Set an account password in settings to recover your PIN.');
    }
    const valid = await verifySecret(accountPassword, cred.passwordHash);
    if (!valid) throw new AppError(401, 'WRONG_PASSWORD', 'Account password is incorrect.');
    const hash = await hashSecret(newPin);
    await prisma.userCredential.update({
      where: { userId },
      data: { chatLockPinHash: hash, chatLockUpdatedAt: new Date() },
    });
    setLockCookie(res, signLockToken(userId));
    await logAudit('chat_lock.pin_recovered', { userId, req });
    ok(res, { hasPin: true, isUnlocked: true });
  })
);

api.post(
  '/conversations/:id/lock',
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    const conversationId = String(req.params.id);
    await conversationService.assertMember(conversationId, userId);
    const cred = await prisma.userCredential.findUnique({ where: { userId } });
    if (!cred?.chatLockPinHash) {
      throw new AppError(400, 'PIN_NOT_SET', 'Create a chat lock PIN first.');
    }
    await prisma.lockedChat.upsert({
      where: { userId_conversationId: { userId, conversationId } },
      create: { userId, conversationId },
      update: { lockedAt: new Date() },
    });
    await logAudit('chat_lock.locked', { userId, entityType: 'conversation', entityId: conversationId, req });
    ok(res, { isLocked: true });
  })
);

api.delete(
  '/conversations/:id/lock',
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    const conversationId = String(req.params.id);
    await assertConversationUnlockedForUser(req, userId, conversationId);
    await prisma.lockedChat.deleteMany({ where: { userId, conversationId } });
    await logAudit('chat_lock.unlocked_removed', { userId, entityType: 'conversation', entityId: conversationId, req });
    ok(res, { isLocked: false });
  })
);

// ============================================
// MESSAGES
// ============================================

api.get(
  '/conversations/:id/messages',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await assertConversationUnlockedForUser(req, req.authUser!.id, id);
    const q = z
      .object({
        cursor: z.string().uuid().optional(),
        limit: z.coerce.number().min(1).max(100).default(40),
      })
      .parse(req.query);
    ok(res, await messageService.page(id, req.authUser!.id, q.cursor, q.limit));
  })
);

api.get(
  '/messages/:conversationId',
  asyncHandler(async (req, res) => {
    const id = String(req.params.conversationId);
    await assertConversationUnlockedForUser(req, req.authUser!.id, id);
    const q = z
      .object({
        cursor: z.string().uuid().optional(),
        limit: z.coerce.number().min(1).max(100).default(40),
      })
      .parse(req.query);
    ok(res, await messageService.page(id, req.authUser!.id, q.cursor, q.limit));
  })
);

api.post(
  '/messages',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        conversationId: z.string().uuid(),
        type: z
          .enum(['TEXT', 'EMOJI', 'STICKER', 'GIF', 'IMAGE', 'VIDEO', 'AUDIO', 'VOICE', 'FILE', 'MUSIC', 'STORY_REPLY', 'CALL', 'SYSTEM'])
          .optional(),
        content: z.string().max(8000).default(''),
        replyToId: z.string().uuid().optional(),
        metadata: z.record(z.unknown()).optional(),
        attachments: z
          .array(
            z.object({
              url: z.string().min(1),
              fileName: z.string().min(1),
              mimeType: z.string().min(1),
              fileSize: z.number().int().min(0),
              duration: z.number().nullable().optional(),
              width: z.number().nullable().optional(),
              height: z.number().nullable().optional(),
              thumbnailUrl: z.string().nullable().optional(),
              waveform: z.unknown().optional(),
            })
          )
          .optional(),
      })
      .parse(req.body);
    await assertConversationUnlockedForUser(req, req.authUser!.id, input.conversationId);
    ok(res, await messageService.create(req.authUser!.id, input), 201);
  })
);

api.patch(
  '/messages/:id',
  asyncHandler(async (req, res) => {
    const { content } = z.object({ content: z.string().min(1).max(8000) }).parse(req.body);
    ok(res, await messageService.edit(String(req.params.id), req.authUser!.id, content));
  })
);

api.post(
  '/messages/bulk-delete',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        messageIds: z.array(z.string().uuid()).min(1).max(100),
        scope: z.enum(['ME', 'EVERYONE']).default('ME'),
      })
      .parse(req.body);
    ok(res, await messageService.bulkRemove(input.messageIds, req.authUser!.id, input.scope));
  })
);

api.delete(
  '/messages/:id',
  asyncHandler(async (req, res) => {
    const scope = z.enum(['ME', 'EVERYONE']).default('EVERYONE').parse(req.query.scope ?? req.body?.scope ?? 'EVERYONE');
    ok(res, await messageService.remove(String(req.params.id), req.authUser!.id, scope));
  })
);

api.post(
  '/messages/:id/reactions',
  asyncHandler(async (req, res) => {
    const { emoji } = z.object({ emoji: z.string().min(1).max(16) }).parse(req.body);
    ok(res, await messageService.react(String(req.params.id), req.authUser!.id, emoji));
  })
);

api.post(
  '/messages/:id/forward',
  asyncHandler(async (req, res) => {
    const { conversationId } = z.object({ conversationId: z.string().uuid() }).parse(req.body);
    ok(res, await messageService.forward(String(req.params.id), conversationId, req.authUser!.id));
  })
);

api.post(
  '/messages/:id/pin',
  asyncHandler(async (req, res) => {
    const { pinned } = z.object({ pinned: z.boolean() }).parse(req.body);
    ok(res, await messageService.togglePin(String(req.params.id), req.authUser!.id, pinned));
  })
);

// ============================================
// FILE UPLOADS
// ============================================

api.post(
  '/uploads',
  uploadRateLimiter,
  uploadMiddleware.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError(400, 'NO_FILE', 'No file uploaded.');
    const purpose = typeof req.query.purpose === 'string' ? req.query.purpose : 'general';
    const isViewOnce = req.query.viewOnce === 'true' || req.query.viewOnce === '1';
    const saved = await persistUploadedFile(req.authUser!.id, req.file, {
      purpose,
      isViewOnce,
      expiresAt: purpose === 'stories' ? new Date(Date.now() + 26 * 60 * 60 * 1000) : null,
    });
    ok(res, saved, 201);
  })
);

// ============================================
// GROUPS
// ============================================

api.post(
  '/groups',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(100),
        description: z.string().trim().max(500).optional(),
        avatar: z.string().max(500).nullable().optional(),
        isPublic: z.boolean().optional(),
        requireApproval: z.boolean().optional(),
        onlyAdminsMessage: z.boolean().optional(),
        memberIds: z.array(z.string().uuid()).optional(),
      })
      .parse(req.body);
    ok(res, await groupService.create(req.authUser!.id, input), 201);
  })
);

api.get(
  '/groups/:id',
  asyncHandler(async (req, res) => {
    ok(res, await groupService.getById(String(req.params.id), req.authUser!.id));
  })
);

api.patch(
  '/groups/:id',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(100).optional(),
        description: z.string().trim().max(500).optional(),
        avatar: z.string().max(500).nullable().optional(),
        isPublic: z.boolean().optional(),
        requireApproval: z.boolean().optional(),
        onlyAdminsMessage: z.boolean().optional(),
      })
      .parse(req.body);
    ok(res, await groupService.update(String(req.params.id), req.authUser!.id, input));
  })
);

api.delete(
  '/groups/:id',
  asyncHandler(async (req, res) => {
    ok(res, await groupService.deleteGroup(String(req.params.id), req.authUser!.id));
  })
);

api.post(
  '/groups/:id/members',
  asyncHandler(async (req, res) => {
    const { userIds } = z.object({ userIds: z.array(z.string().uuid()).min(1) }).parse(req.body);
    ok(res, await groupService.addMembers(String(req.params.id), req.authUser!.id, userIds));
  })
);

api.delete(
  '/groups/:id/members/:userId',
  asyncHandler(async (req, res) => {
    ok(res, await groupService.removeMember(String(req.params.id), req.authUser!.id, String(req.params.userId)));
  })
);

api.patch(
  '/groups/:id/members/:userId/role',
  asyncHandler(async (req, res) => {
    const { role } = z.object({ role: z.enum(['ADMIN', 'MEMBER']) }).parse(req.body);
    ok(res, await groupService.setMemberRole(String(req.params.id), req.authUser!.id, String(req.params.userId), role));
  })
);

api.post(
  '/groups/:id/members/:userId/approve',
  asyncHandler(async (req, res) => {
    const { approve } = z.object({ approve: z.boolean() }).parse(req.body);
    ok(res, await groupService.approveMember(String(req.params.id), req.authUser!.id, String(req.params.userId), approve));
  })
);

api.post(
  '/groups/:id/invitations',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        expiresInHours: z.coerce.number().int().min(1).max(24 * 365).optional(),
        maxUses: z.coerce.number().int().min(1).max(10000).optional(),
      })
      .parse(req.body ?? {});
    ok(res, await groupService.createInvitation(String(req.params.id), req.authUser!.id, input), 201);
  })
);

api.delete(
  '/groups/:id/invitations/:invitationId',
  asyncHandler(async (req, res) => {
    ok(res, await groupService.revokeInvitation(String(req.params.id), String(req.params.invitationId), req.authUser!.id));
  })
);

api.post(
  '/groups/join/:token',
  asyncHandler(async (req, res) => {
    ok(res, await groupService.joinByInvitation(String(req.params.token), req.authUser!.id));
  })
);

// ============================================
// SETTINGS
// ============================================

api.get(
  '/settings',
  asyncHandler(async (req, res) => {
    const settings = await prisma.userSettings.upsert({
      where: { userId: req.authUser!.id },
      create: { userId: req.authUser!.id },
      update: {},
    });
    ok(res, settings);
  })
);

api.patch(
  '/settings/privacy',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        showOnlineStatus: z.boolean().optional(),
        showLastSeen: z.enum(['EVERYONE', 'CONTACTS', 'NOBODY']).optional(),
        readReceiptsEnabled: z.boolean().optional(),
        typingIndicatorsEnabled: z.boolean().optional(),
        storyPrivacy: z.enum(['CONTACTS', 'SELECTED', 'EXCLUDE']).optional(),
        storyAllowedUserIds: z.array(z.string().uuid()).max(1000).optional(),
        storyHiddenUserIds: z.array(z.string().uuid()).max(1000).optional(),
        autoLockMinutes: z.number().int().min(1).max(120).optional(),
      })
      .parse(req.body);
    const updated = await prisma.userSettings.upsert({
      where: { userId: req.authUser!.id },
      create: { userId: req.authUser!.id, ...input },
      update: input,
    });
    invalidateUserCache(req.authUser!.id);
    ok(res, updated);
  })
);

api.patch(
  '/settings/appearance',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        theme: z.enum(['DARK', 'LIGHT', 'SYSTEM']).optional(),
        chatWallpaper: z.string().max(80).optional(),
        fontSize: z.enum(['SMALL', 'MEDIUM', 'LARGE']).optional(),
        enterToSend: z.boolean().optional(),
        messagePreviews: z.boolean().optional(),
        mediaAutoDownload: z.boolean().optional(),
      })
      .parse(req.body);
    const updated = await prisma.userSettings.upsert({
      where: { userId: req.authUser!.id },
      create: { userId: req.authUser!.id, ...input },
      update: input,
    });
    invalidateUserCache(req.authUser!.id);
    ok(res, updated);
  })
);

api.patch(
  '/settings/notifications',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        notifyMessages: z.boolean().optional(),
        notifyCalls: z.boolean().optional(),
        notifyGroups: z.boolean().optional(),
        notifyStories: z.boolean().optional(),
        notifySounds: z.boolean().optional(),
      })
      .parse(req.body);
    const updated = await prisma.userSettings.upsert({
      where: { userId: req.authUser!.id },
      create: { userId: req.authUser!.id, ...input },
      update: input,
    });
    invalidateUserCache(req.authUser!.id);
    ok(res, updated);
  })
);
