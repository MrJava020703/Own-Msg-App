import { prisma } from '../config/database.js';
import { AppError } from '../utils/errors.js';
import { isBlockedBetween, sanitizeUsersForViewer } from './privacy.service.js';

const participantInclude = {
  include: {
    user: {
      select: {
        id: true,
        displayName: true,
        username: true,
        avatar: true,
        status: true,
        lastSeen: true,
        profile: { select: { bio: true, statusMessage: true } },
        settings: { select: { showOnlineStatus: true, showLastSeen: true } },
      },
    },
  },
} as const;

export const conversationService = {
  async assertMember(conversationId: string, userId: string) {
    const row = await prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
    });
    if (!row) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this conversation.');
    }
    return row;
  },

  async sanitizeConversation(conv: any, viewerId: string, lockedIds: Set<string>, unreadCount = 0) {
    const rawUsers = (conv.participants ?? []).map((p: any) => p.user).filter(Boolean);
    const sanitizedUsers = await sanitizeUsersForViewer(rawUsers, viewerId);
    const userMap = new Map(sanitizedUsers.map((u) => [u.id, u]));
    const myParticipant = (conv.participants ?? []).find((p: any) => p.userId === viewerId);

    return {
      id: conv.id,
      type: conv.type,
      groupId: conv.groupId,
      group: conv.group ?? null,
      pinnedMessageId: conv.pinnedMessageId,
      createdAt: conv.createdAt,
      updatedAt: conv.updatedAt,
      isArchived: Boolean(myParticipant?.isArchived),
      isMuted: Boolean(myParticipant?.isMuted),
      isPinned: Boolean(myParticipant?.isPinned),
      isLocked: lockedIds.has(conv.id),
      myRole: myParticipant?.role ?? 'MEMBER',
      unreadCount,
      participants: (conv.participants ?? []).map((p: any) => ({
        userId: p.userId,
        role: p.role,
        joinedAt: p.joinedAt,
        user: userMap.get(p.userId) ?? p.user,
      })),
      messages: lockedIds.has(conv.id) ? [] : conv.messages ?? [],
    };
  },

  async privateFor(a: string, b: string) {
    if (a === b) {
      throw new AppError(400, 'INVALID_PEER', 'Cannot start a private chat with yourself.');
    }
    const target = await prisma.user.findUnique({ where: { id: b }, select: { id: true, deletedAt: true } });
    if (!target || target.deletedAt) {
      throw new AppError(404, 'NOT_FOUND', 'User not found.');
    }
    const block = await isBlockedBetween(a, b);
    if (block.any) {
      throw new AppError(403, 'USER_BLOCKED', 'Unable to start a conversation with this user.');
    }

    const existing = await prisma.conversation.findFirst({
      where: {
        type: 'PRIVATE',
        deletedAt: null,
        AND: [{ participants: { some: { userId: a } } }, { participants: { some: { userId: b } } }],
        participants: { every: { userId: { in: [a, b] } } },
      },
      include: {
        participants: participantInclude,
        messages: {
          where: { deletions: { none: { userId: a } } },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    const lockedRows = await prisma.lockedChat.findMany({ where: { userId: a }, select: { conversationId: true } });
    const lockedIds = new Set(lockedRows.map((l) => l.conversationId));

    if (existing) {
      return this.sanitizeConversation(existing, a, lockedIds);
    }

    const created = await prisma.$transaction(async (tx) => {
      return tx.conversation.create({
        data: {
          type: 'PRIVATE',
          participants: { create: [{ userId: a }, { userId: b }] },
        },
        include: {
          participants: participantInclude,
          messages: true,
        },
      });
    });

    return this.sanitizeConversation(created, a, lockedIds);
  },

  async list(
    userId: string,
    opts: { includeArchived?: boolean; onlyArchived?: boolean; onlyLocked?: boolean; unlocked?: boolean } = {}
  ) {
    const lockedRows = await prisma.lockedChat.findMany({
      where: { userId },
      select: { conversationId: true },
    });
    const lockedIds = new Set(lockedRows.map((l) => l.conversationId));

    const conversations = await prisma.conversation.findMany({
      where: {
        deletedAt: null,
        participants: {
          some: {
            userId,
            ...(opts.onlyArchived
              ? { isArchived: true }
              : opts.includeArchived
              ? {}
              : { isArchived: false }),
          },
        },
        ...(opts.onlyLocked ? { id: { in: [...lockedIds] } } : {}),
      },
      include: {
        group: {
          select: {
            id: true,
            name: true,
            description: true,
            avatar: true,
            isPublic: true,
            requireApproval: true,
            onlyAdminsMessage: true,
            createdById: true,
            _count: { select: { members: { where: { status: 'ACTIVE' } } } },
          },
        },
        participants: participantInclude,
        messages: {
          where: { deletions: { none: { userId } } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: {
            sender: { select: { id: true, displayName: true } },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const peerIds = Array.from(new Set(conversations
      .filter((conv) => conv.type === 'PRIVATE')
      .flatMap((conv) => (conv.participants ?? []).map((p: any) => p.userId).filter((id: string) => id !== userId))));
    const blockRows = peerIds.length
      ? await prisma.blockedUser.findMany({
          where: { OR: [{ blockerId: userId, blockedId: { in: peerIds } }, { blockedId: userId, blockerId: { in: peerIds } }] },
          select: { blockerId: true, blockedId: true },
        })
      : [];
    const blockedByMe = new Set(blockRows.filter((row) => row.blockerId === userId).map((row) => row.blockedId));
    const blockedEitherWay = new Set(blockRows.map((row) => row.blockerId === userId ? row.blockedId : row.blockerId));

    // Exclude locked chats from normal list unless explicitly requested,
    // and hide conversations cleared by the user that have no newer messages
    const filtered = (opts.onlyLocked
      ? conversations.filter((c) => lockedIds.has(c.id))
      : conversations.filter((c) => !lockedIds.has(c.id))
    ).filter((c) => {
      if (opts.onlyArchived || opts.onlyLocked) return true;
      const me = c.participants.find((p) => p.userId === userId);
      if (!me?.clearedAt) return true;
      const latest = c.messages?.[0];
      return Boolean(latest && new Date(latest.createdAt) > new Date(me.clearedAt));
    });

    if (filtered.length === 0) return [];

    const effectiveLockedForPreviews = opts.unlocked ? new Set<string>() : lockedIds;

    // Batch 1: compute ALL unread counts in ONE single query instead of N+1
    const unreadMap = new Map<string, number>();
    const eligibleConvIds = filtered
      .filter((c) => !(lockedIds.has(c.id) && !opts.unlocked))
      .map((c) => c.id);

    if (eligibleConvIds.length > 0) {
      const rows = await prisma.$queryRaw<{ conversationId: string; count: bigint }[]>`
        SELECT m."conversationId", COUNT(*)::bigint AS count
        FROM "Message" m
        INNER JOIN "ConversationParticipant" cp
          ON cp."conversationId" = m."conversationId" AND cp."userId" = ${userId}
        LEFT JOIN "MessageDeletion" md
          ON md."messageId" = m."id" AND md."userId" = ${userId}
        WHERE m."conversationId" = ANY(${eligibleConvIds}::text[])
          AND m."senderId" <> ${userId}
          AND m."deletedAt" IS NULL
          AND md."id" IS NULL
          AND (cp."lastReadAt" IS NULL OR m."createdAt" > cp."lastReadAt")
        GROUP BY m."conversationId"
      `;
      for (const r of rows) {
        unreadMap.set(r.conversationId, Number(r.count));
      }
    }

    // Batch 2: sanitize ALL unique participants across ALL conversations in ONE shot (2 queries instead of 2*N)
    const uniqueUsersMap = new Map<string, any>();
    for (const c of filtered) {
      for (const p of c.participants ?? []) {
        if (p.user && !uniqueUsersMap.has(p.user.id)) {
          uniqueUsersMap.set(p.user.id, p.user);
        }
      }
    }
    const sanitizedAll = await sanitizeUsersForViewer(Array.from(uniqueUsersMap.values()), userId);
    const userMap = new Map(sanitizedAll.map((u) => [u.id, u]));

    const result = filtered.map((conv) => {
      const myParticipant = (conv.participants ?? []).find((p: any) => p.userId === userId);
      const peerId = conv.type === 'PRIVATE' ? (conv.participants ?? []).find((p: any) => p.userId !== userId)?.userId : undefined;
      const isLocked = effectiveLockedForPreviews.has(conv.id);
      return {
        id: conv.id,
        type: conv.type,
        groupId: conv.groupId,
        group: conv.group ?? null,
        pinnedMessageId: conv.pinnedMessageId,
        createdAt: conv.createdAt,
        updatedAt: conv.updatedAt,
        isArchived: Boolean(myParticipant?.isArchived),
        isMuted: Boolean(myParticipant?.isMuted),
        isPinned: Boolean(myParticipant?.isPinned),
        isLocked: lockedIds.has(conv.id),
        myRole: myParticipant?.role ?? 'MEMBER',
        unreadCount: unreadMap.get(conv.id) ?? 0,
        blockedByMe: Boolean(peerId && blockedByMe.has(peerId)),
        isBlocked: Boolean(peerId && blockedEitherWay.has(peerId)),
        participants: (conv.participants ?? []).map((p: any) => ({
          userId: p.userId,
          role: p.role,
          joinedAt: p.joinedAt,
          user: userMap.get(p.userId) ?? p.user,
        })),
        messages: isLocked ? [] : conv.messages ?? [],
      };
    });

    // Pinned chats first, then updatedAt desc
    return result.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  },

  async getById(conversationId: string, userId: string, hideLockedPreview = false) {
    await this.assertMember(conversationId, userId);
    const conv = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        group: {
          select: {
            id: true,
            name: true,
            description: true,
            avatar: true,
            isPublic: true,
            requireApproval: true,
            onlyAdminsMessage: true,
            createdById: true,
            _count: { select: { members: { where: { status: 'ACTIVE' } } } },
          },
        },
        participants: participantInclude,
        messages: {
          where: { deletions: { none: { userId } } },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });
    if (!conv || conv.deletedAt) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
    const locked = await prisma.lockedChat.findUnique({
      where: { userId_conversationId: { userId, conversationId } },
    });
    const lockedIds = hideLockedPreview && locked ? new Set([conversationId]) : new Set<string>();
    return this.sanitizeConversation(conv, userId, lockedIds);
  },

  async updateParticipantPrefs(
    conversationId: string,
    userId: string,
    input: { isArchived?: boolean; isMuted?: boolean; isPinned?: boolean }
  ) {
    await this.assertMember(conversationId, userId);
    return prisma.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: {
        ...(input.isArchived !== undefined ? { isArchived: input.isArchived } : {}),
        ...(input.isMuted !== undefined ? { isMuted: input.isMuted } : {}),
        ...(input.isPinned !== undefined ? { isPinned: input.isPinned } : {}),
      },
    });
  },

  async clearForUser(conversationId: string, userId: string) {
    await this.assertMember(conversationId, userId);
    await prisma.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { clearedAt: new Date(), isArchived: false, isPinned: false },
    });
    return { cleared: true, conversationId };
  },

  async getSharedMedia(conversationId: string, userId: string, kind: 'media' | 'files' | 'music' | 'all' = 'all') {
    await this.assertMember(conversationId, userId);
    const messages = await prisma.message.findMany({
      where: {
        conversationId,
        deletedAt: null,
        deletions: { none: { userId } },
        type:
          kind === 'media'
            ? { in: ['IMAGE', 'VIDEO', 'GIF'] }
            : kind === 'files'
            ? { in: ['FILE', 'AUDIO', 'VOICE'] }
            : kind === 'music'
            ? { in: ['MUSIC', 'AUDIO'] }
            : { in: ['IMAGE', 'VIDEO', 'GIF', 'FILE', 'AUDIO', 'VOICE', 'MUSIC'] },
      },
      include: {
        attachments: true,
        sender: { select: { id: true, displayName: true, avatar: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return messages;
  },
};
