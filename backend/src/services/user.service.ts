import { prisma } from '../config/database.js';
import { AppError } from '../utils/errors.js';
import { randomToken, sha256 } from '../utils/crypto.js';
import { sendVerificationEmail } from './email.service.js';
import { getBlockedUserIds, isBlockedBetween, sanitizePresenceForViewer, sanitizeUsersForViewer } from './privacy.service.js';

const publicSelectWithSettings = {
  id: true,
  displayName: true,
  username: true,
  email: true,
  avatar: true,
  status: true,
  lastSeen: true,
  profile: { select: { bio: true, statusMessage: true } },
  settings: { select: { showOnlineStatus: true, showLastSeen: true } },
} as const;

export const userService = {
  async search(viewerId: string, query: string) {
    const q = query.trim();
    const blockedIds = await getBlockedUserIds(viewerId);
    const exclude = [viewerId, ...blockedIds];

    const users = await prisma.user.findMany({
      where: {
        id: { notIn: exclude },
        deletedAt: null,
        isActive: true,
        ...(q
          ? {
              OR: [
                { displayName: { contains: q, mode: 'insensitive' } },
                { username: { contains: q.replace(/^@/, ''), mode: 'insensitive' } },
                { email: { equals: q.toLowerCase(), mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: publicSelectWithSettings,
      orderBy: [{ status: 'asc' }, { displayName: 'asc' }],
      take: 30,
    });

    const sanitized = await sanitizeUsersForViewer(users, viewerId);
    return sanitized;
  },

  async getPublicProfile(targetId: string, viewerId: string) {
    const target = await prisma.user.findUnique({
      where: { id: targetId },
      select: publicSelectWithSettings,
    });
    if (!target) return null;
    if (targetId === viewerId) {
      return sanitizePresenceForViewer(target, viewerId, true, false);
    }
    const [block, contact] = await Promise.all([
      isBlockedBetween(targetId, viewerId),
      prisma.contact.findUnique({
        where: { userId_contactUserId: { userId: targetId, contactUserId: viewerId } },
        select: { id: true },
      }),
    ]);
    return sanitizePresenceForViewer(target, viewerId, Boolean(contact), block.any);
  },

  async getRawPublic(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        displayName: true,
        username: true,
        avatar: true,
        status: true,
        lastSeen: true,
      },
    });
  },

  async updateProfile(
    userId: string,
    input: {
      displayName?: string;
      username?: string;
      bio?: string;
      statusMessage?: string;
      phone?: string | null;
      avatar?: string | null;
      website?: string | null;
      location?: string | null;
    }
  ) {
    if (input.username !== undefined) {
      const normalized = input.username.trim().toLowerCase().replace(/^@/, '');
      const taken = await prisma.user.findFirst({
        where: { username: normalized, id: { not: userId } },
        select: { id: true },
      });
      if (taken) throw new AppError(409, 'USERNAME_TAKEN', 'Username is already taken.');
      input.username = normalized;
    }

    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: {
          ...(input.displayName !== undefined ? { displayName: input.displayName.trim() } : {}),
          ...(input.username !== undefined ? { username: input.username } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.avatar !== undefined ? { avatar: input.avatar } : {}),
        },
      }),
      prisma.userProfile.upsert({
        where: { userId },
        create: {
          userId,
          bio: input.bio ?? '',
          statusMessage: input.statusMessage ?? '',
          website: input.website ?? null,
          location: input.location ?? null,
        },
        update: {
          ...(input.bio !== undefined ? { bio: input.bio } : {}),
          ...(input.statusMessage !== undefined ? { statusMessage: input.statusMessage } : {}),
          ...(input.website !== undefined ? { website: input.website } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
        },
      }),
    ]);

    return prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        displayName: true,
        username: true,
        email: true,
        emailVerified: true,
        avatar: true,
        phone: true,
        status: true,
        lastSeen: true,
        profile: true,
      },
    });
  },

  async requestEmailChange(userId: string, newEmailInput: string) {
    const newEmail = newEmailInput.trim().toLowerCase();
    const taken = await prisma.user.findUnique({ where: { email: newEmail }, select: { id: true } });
    if (taken) throw new AppError(409, 'EMAIL_TAKEN', 'That email address is already registered.');

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true } });
    const raw = randomToken(32);
    await prisma.verificationToken.create({
      data: {
        userId,
        email: newEmail,
        newEmail,
        tokenHash: sha256(raw),
        type: 'EMAIL_CHANGE',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    await sendVerificationEmail(newEmail, user.displayName, raw);
    return { message: 'Verification link sent to your new email address.' };
  },

  async listContacts(userId: string) {
    const contacts = await prisma.contact.findMany({
      where: { userId },
      include: { contactUser: { select: publicSelectWithSettings } },
      orderBy: { createdAt: 'desc' },
    });
    const sanitized = await sanitizeUsersForViewer(
      contacts.map((c) => c.contactUser),
      userId
    );
    return contacts.map((c, idx) => ({
      id: c.id,
      nickname: c.nickname,
      createdAt: c.createdAt,
      user: sanitized[idx],
    }));
  },

  async addContact(userId: string, contactUserId: string, nickname?: string) {
    if (userId === contactUserId) throw new AppError(400, 'INVALID_CONTACT', 'Cannot add yourself as a contact.');
    const target = await prisma.user.findUnique({ where: { id: contactUserId }, select: { id: true } });
    if (!target) throw new AppError(404, 'NOT_FOUND', 'User not found.');
    return prisma.contact.upsert({
      where: { userId_contactUserId: { userId, contactUserId } },
      create: { userId, contactUserId, nickname: nickname?.trim() || null },
      update: { nickname: nickname?.trim() || null },
    });
  },

  async removeContact(userId: string, contactUserId: string) {
    await prisma.contact.deleteMany({ where: { userId, contactUserId } });
    return { removed: true };
  },

  async listBlocked(userId: string) {
    const rows = await prisma.blockedUser.findMany({
      where: { blockerId: userId },
      include: {
        blocked: {
          select: { id: true, displayName: true, username: true, avatar: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({ id: r.id, reason: r.reason, createdAt: r.createdAt, user: r.blocked }));
  },

  async blockUser(blockerId: string, blockedId: string, reason?: string) {
    if (blockerId === blockedId) throw new AppError(400, 'INVALID_ACTION', 'Cannot block yourself.');
    return prisma.$transaction(async (tx) => {
      const block = await tx.blockedUser.upsert({
        where: { blockerId_blockedId: { blockerId, blockedId } },
        create: { blockerId, blockedId, reason: reason?.trim() || null },
        update: { reason: reason?.trim() || null },
      });
      const conversations = await tx.conversation.findMany({
        where: {
          type: 'PRIVATE',
          deletedAt: null,
          AND: [
            { participants: { some: { userId: blockerId } } },
            { participants: { some: { userId: blockedId } } },
          ],
        },
        select: { id: true },
      });
      if (conversations.length) {
        await tx.conversationParticipant.updateMany({
          where: { userId: blockerId, conversationId: { in: conversations.map((conversation) => conversation.id) } },
          data: { clearedAt: null },
        });
      }
      return block;
    });
  },

  async unblockUser(blockerId: string, blockedId: string) {
    await prisma.blockedUser.deleteMany({ where: { blockerId, blockedId } });
    return { unblocked: true };
  },

  async createReport(
    reporterId: string,
    input: {
      targetUserId?: string;
      targetMessageId?: string;
      targetGroupId?: string;
      reason: string;
      details?: string;
    }
  ) {
    if (!input.targetUserId && !input.targetMessageId && !input.targetGroupId) {
      throw new AppError(400, 'INVALID_REPORT', 'Specify a user, message, or group to report.');
    }
    return prisma.report.create({
      data: {
        reporterId,
        targetUserId: input.targetUserId,
        targetMessageId: input.targetMessageId,
        targetGroupId: input.targetGroupId,
        reason: input.reason.trim(),
        details: input.details?.trim(),
      },
    });
  },

  async setPresence(userId: string, online: boolean) {
    const now = new Date();
    const status = online ? 'ONLINE' : 'OFFLINE';
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { status, ...(!online ? { lastSeen: now } : {}) } }),
      prisma.userPresence.upsert({
        where: { userId },
        create: { userId, isOnline: online, status, lastActiveAt: now },
        update: { isOnline: online, status, lastActiveAt: now, ...(!online ? { activeCallId: null } : {}) },
      }),
    ]);
  },

  async attachSocket(userId: string, socketId: string) {
    await prisma.userSession.upsert({
      where: { socketId },
      create: { userId, socketId },
      update: { userId, lastActiveAt: new Date() },
    });
    await Promise.all([
      prisma.user.update({ where: { id: userId }, data: { status: 'ONLINE' } }),
      prisma.userPresence.upsert({
        where: { userId },
        create: { userId, isOnline: true, status: 'ONLINE', lastActiveAt: new Date() },
        update: { isOnline: true, status: 'ONLINE', lastActiveAt: new Date() },
      }),
    ]);
  },

  async detachSocket(socketId: string): Promise<string | undefined> {
    const s = await prisma.userSession.findUnique({ where: { socketId } });
    if (!s) return undefined;
    await prisma.userSession.delete({ where: { socketId } }).catch(() => null);
    const remaining = await prisma.userSession.count({
      where: { userId: s.userId, socketId: { not: null } },
    });
    if (remaining === 0) {
      const now = new Date();
      await Promise.all([
        prisma.user.update({ where: { id: s.userId }, data: { status: 'OFFLINE', lastSeen: now } }),
        prisma.userPresence.upsert({
          where: { userId: s.userId },
          create: { userId: s.userId, isOnline: false, status: 'OFFLINE', lastActiveAt: now },
          update: { isOnline: false, status: 'OFFLINE', lastActiveAt: now, activeCallId: null },
        }),
      ]);
    }
    return s.userId;
  },

  async heartbeat(userId: string) {
    await prisma.userPresence.upsert({
      where: { userId },
      create: { userId, isOnline: true, status: 'ONLINE', lastActiveAt: new Date() },
      update: { isOnline: true, lastActiveAt: new Date() },
    });
  },
};
