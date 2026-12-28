import type { MessageType } from '@prisma/client';
import { prisma } from '../config/database.js';
import { AppError } from '../utils/errors.js';
import { conversationService } from './conversation.service.js';
import { isBlockedBetween } from './privacy.service.js';

export const messageInclude = {
  sender: {
    select: {
      id: true,
      displayName: true,
      username: true,
      avatar: true,
      status: true,
      lastSeen: true,
    },
  },
  receiver: {
    select: {
      id: true,
      displayName: true,
      username: true,
      avatar: true,
      status: true,
      lastSeen: true,
    },
  },
  replyTo: {
    select: {
      id: true,
      content: true,
      type: true,
      senderId: true,
      deletedAt: true,
      sender: { select: { id: true, displayName: true } },
      attachments: {
        select: { url: true, fileName: true, mimeType: true },
        take: 1,
      },
    },
  },
  attachments: true,
  reactions: true,
  receipts: {
    select: {
      userId: true,
      status: true,
      deliveredAt: true,
      readAt: true,
    },
  },
} as const;

export const messageService = {
  async create(
    senderId: string,
    p: {
      conversationId: string;
      receiverId?: string | null;
      type?: MessageType;
      content: string;
      replyToId?: string;
      forwardedFromId?: string;
      metadata?: Record<string, unknown>;
      attachments?: {
        url: string;
        fileName: string;
        mimeType: string;
        fileSize: number;
        duration?: number | null;
        width?: number | null;
        height?: number | null;
        thumbnailUrl?: string | null;
        waveform?: unknown;
      }[];
    }
  ) {
    const member = await conversationService.assertMember(p.conversationId, senderId);
    const conv = await prisma.conversation.findUniqueOrThrow({
      where: { id: p.conversationId },
      include: {
        group: true,
        participants: { select: { userId: true } },
      },
    });

    let effectiveReceiverId: string | null = null;

    if (conv.type === 'PRIVATE') {
      const other = conv.participants.find((part) => part.userId !== senderId);
      if (!other) throw new AppError(400, 'INVALID_CONVERSATION', 'Conversation recipient missing.');
      effectiveReceiverId = other.userId;

      const block = await isBlockedBetween(senderId, effectiveReceiverId);
      if (block.any) {
        throw new AppError(403, 'USER_BLOCKED', 'You cannot send messages to this user.');
      }
    } else if (conv.type === 'GROUP' && conv.group) {
      if (conv.group.onlyAdminsMessage && member.role === 'MEMBER') {
        throw new AppError(403, 'ADMINS_ONLY', 'Only group admins can send messages right now.');
      }
      effectiveReceiverId = null;
    }

    const onceAttachments = (p.attachments ?? []).filter((a) => a.url.includes('/api/media/view-once/'));
    if (p.metadata?.viewOnce || onceAttachments.length) {
      const match = onceAttachments.length === 1 &&
        /^\/api\/media\/view-once\/([0-9a-f-]{36})$/i.exec(onceAttachments[0].url);
      const asset = match && await prisma.mediaAsset.findFirst({
        where: { id: match[1], uploaderId: senderId, isViewOnce: true },
        select: { mimeType: true },
      });
      if (!p.metadata?.viewOnce || p.attachments?.length !== 1 || !asset ||
          !/^(image|video)\//.test(asset.mimeType)) {
        throw new AppError(400, 'INVALID_VIEW_ONCE', 'Invalid View Once attachment.');
      }
    }

    const [message] = await prisma.$transaction([
      prisma.message.create({
        data: {
          conversationId: p.conversationId,
          senderId,
          receiverId: effectiveReceiverId,
          type: p.type ?? 'TEXT',
          content: p.content ?? '',
          metadata: (p.metadata ?? undefined) as any,
          replyToId: p.replyToId || null,
          forwardedFromId: p.forwardedFromId || null,
          attachments: p.attachments?.length
            ? {
                create: p.attachments.map((a) => ({
                  url: a.url,
                  fileName: a.fileName,
                  mimeType: a.mimeType,
                  fileSize: a.fileSize,
                  duration: a.duration ?? undefined,
                  width: a.width ?? undefined,
                  height: a.height ?? undefined,
                  thumbnailUrl: a.thumbnailUrl ?? undefined,
                  waveform: (a.waveform ?? undefined) as any,
                })),
              }
            : undefined,
        },
        include: messageInclude,
      }),
      prisma.conversation.update({
        where: { id: p.conversationId },
        data: { updatedAt: new Date() },
      }),
      prisma.conversationParticipant.update({
        where: { conversationId_userId: { conversationId: p.conversationId, userId: senderId } },
        data: { lastReadAt: new Date() },
      }),
    ]);

    return message;
  },

  async page(conversationId: string, userId: string, cursor?: string, limit = 40) {
    const member = await conversationService.assertMember(conversationId, userId);

    const rows = await prisma.message.findMany({
      where: {
        conversationId,
        deletions: { none: { userId } },
        ...(member.clearedAt ? { createdAt: { gt: member.clearedAt } } : {}),
      },
      include: messageInclude,
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();

    return {
      messages: rows.reverse(),
      nextCursor: hasMore ? rows[0]?.id ?? null : null,
    };
  },

  async searchInConversation(conversationId: string, userId: string, query: string) {
    await conversationService.assertMember(conversationId, userId);
    const q = query.trim();
    if (!q) return [];
    return prisma.message.findMany({
      where: {
        conversationId,
        deletedAt: null,
        deletions: { none: { userId } },
        content: { contains: q, mode: 'insensitive' },
      },
      include: messageInclude,
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
  },

  async edit(messageId: string, userId: string, content: string) {
    const msg = await prisma.message.findUnique({ where: { id: messageId } });
    if (!msg) throw new AppError(404, 'NOT_FOUND', 'Message not found.');
    if (msg.senderId !== userId) throw new AppError(403, 'FORBIDDEN', 'Only the sender can edit this message.');
    if (msg.deletedAt) throw new AppError(400, 'DELETED', 'Cannot edit a deleted message.');
    const trimmed = content.trim();
    if (!trimmed) throw new AppError(400, 'EMPTY', 'Message cannot be empty.');

    return prisma.message.update({
      where: { id: messageId },
      data: { content: trimmed, editedAt: new Date() },
      include: messageInclude,
    });
  },

  async remove(messageId: string, userId: string, scope: 'ME' | 'EVERYONE' = 'EVERYONE') {
    const msg = await prisma.message.findUnique({ where: { id: messageId } });
    if (!msg) throw new AppError(404, 'NOT_FOUND', 'Message not found.');
    await conversationService.assertMember(msg.conversationId, userId);

    if (scope === 'ME') {
      await prisma.messageDeletion.upsert({
        where: { messageId_userId: { messageId, userId } },
        create: { messageId, userId },
        update: {},
      });
      return { id: messageId, conversationId: msg.conversationId, scope: 'ME' as const };
    }

    // Delete for everyone: sender or group admin/owner
    const member = await conversationService.assertMember(msg.conversationId, userId);
    const canDelete = msg.senderId === userId || member.role === 'ADMIN' || member.role === 'OWNER';
    if (!canDelete) {
      throw new AppError(403, 'FORBIDDEN', 'Only the sender or an admin can delete this message for everyone.');
    }

    const updated = await prisma.message.update({
      where: { id: messageId },
      data: { deletedAt: new Date(), content: '', isPinned: false },
      include: messageInclude,
    });
    return { id: messageId, conversationId: msg.conversationId, scope: 'EVERYONE' as const, message: updated };
  },

  async bulkRemove(messageIds: string[], userId: string, scope: 'ME' | 'EVERYONE' = 'ME') {
    const uniqueIds = Array.from(new Set(messageIds)).slice(0, 100);
    if (!uniqueIds.length) return { count: 0, conversationIds: [] as string[], updated: [] as any[], removedIds: [] as string[] };

    const msgs = await prisma.message.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, conversationId: true, senderId: true, deletedAt: true },
    });
    if (!msgs.length) return { count: 0, conversationIds: [] as string[], updated: [] as any[], removedIds: [] as string[] };

    const convIds = Array.from(new Set(msgs.map((m) => m.conversationId)));
    const memberships = await Promise.all(
      convIds.map((cid) => conversationService.assertMember(cid, userId).then((m) => [cid, m] as const))
    );
    const roleMap = new Map(memberships.map(([cid, m]) => [cid, m.role]));

    if (scope === 'ME') {
      await prisma.$transaction(
        msgs.map((m) =>
          prisma.messageDeletion.upsert({
            where: { messageId_userId: { messageId: m.id, userId } },
            create: { messageId: m.id, userId },
            update: {},
          })
        )
      );
      return { count: msgs.length, conversationIds: convIds, updated: [] as any[], removedIds: msgs.map((m) => m.id) };
    }

    const deletable = msgs.filter((m) => {
      const role = roleMap.get(m.conversationId);
      return m.senderId === userId || role === 'ADMIN' || role === 'OWNER';
    });
    if (!deletable.length) {
      throw new AppError(403, 'FORBIDDEN', 'You can only delete your own messages for everyone.');
    }

    const now = new Date();
    await prisma.message.updateMany({
      where: { id: { in: deletable.map((m) => m.id) } },
      data: { deletedAt: now, content: '', isPinned: false },
    });
    const updated = await prisma.message.findMany({
      where: { id: { in: deletable.map((m) => m.id) } },
      include: messageInclude,
    });
    return {
      count: deletable.length,
      conversationIds: convIds,
      updated,
      removedIds: deletable.map((m) => m.id),
    };
  },

  async togglePin(messageId: string, userId: string, pinned: boolean) {
    const msg = await prisma.message.findUnique({ where: { id: messageId } });
    if (!msg) throw new AppError(404, 'NOT_FOUND', 'Message not found.');
    await conversationService.assertMember(msg.conversationId, userId);

    const updated = await prisma.$transaction(async (tx) => {
      const m = await tx.message.update({
        where: { id: messageId },
        data: { isPinned: pinned },
        include: messageInclude,
      });
      if (pinned) {
        await tx.conversation.update({
          where: { id: msg.conversationId },
          data: { pinnedMessageId: messageId },
        });
      } else {
        await tx.conversation.updateMany({
          where: { id: msg.conversationId, pinnedMessageId: messageId },
          data: { pinnedMessageId: null },
        });
      }
      return m;
    });

    return updated;
  },

  async getPinned(conversationId: string, userId: string) {
    await conversationService.assertMember(conversationId, userId);
    return prisma.message.findMany({
      where: { conversationId, isPinned: true, deletedAt: null },
      include: messageInclude,
      orderBy: { createdAt: 'desc' },
    });
  },

  async react(messageId: string, userId: string, emoji: string) {
    const clean = emoji.trim();
    if (!clean || clean.length > 16) {
      throw new AppError(400, 'INVALID_EMOJI', 'Invalid reaction emoji.');
    }
    const msg = await prisma.message.findUnique({ where: { id: messageId } });
    if (!msg || msg.deletedAt) throw new AppError(404, 'NOT_FOUND', 'Message not found.');
    await conversationService.assertMember(msg.conversationId, userId);

    const key = { messageId_userId_emoji: { messageId, userId, emoji: clean } };
    const existing = await prisma.messageReaction.findUnique({ where: key });
    if (existing) {
      await prisma.messageReaction.delete({ where: { id: existing.id } });
    } else {
      await prisma.messageReaction.create({ data: { messageId, userId, emoji: clean } });
    }

    return prisma.message.findUniqueOrThrow({ where: { id: messageId }, include: messageInclude });
  },

  async markDelivered(messageId: string, userId: string) {
    const msg = await prisma.message.findUnique({ where: { id: messageId } });
    if (!msg || msg.senderId === userId) return null;
    await conversationService.assertMember(msg.conversationId, userId);

    const now = new Date();
    await prisma.messageReceipt.upsert({
      where: { messageId_userId: { messageId, userId } },
      create: { messageId, userId, status: 'DELIVERED', deliveredAt: now },
      update: { deliveredAt: now },
    });
    return { messageId: msg.id, conversationId: msg.conversationId, senderId: msg.senderId, deliveredAt: now };
  },

  async markRead(conversationId: string, userId: string) {
    await conversationService.assertMember(conversationId, userId);

    // Check user's read receipt privacy setting
    const settings = await prisma.userSettings.findUnique({
      where: { userId },
      select: { readReceiptsEnabled: true },
    });
    const sendReceipts = settings?.readReceiptsEnabled ?? true;
    const now = new Date();

    await prisma.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { lastReadAt: now },
    });

    if (!sendReceipts) return [];

    const unread = await prisma.message.findMany({
      where: {
        conversationId,
        senderId: { not: userId },
        deletedAt: null,
        receipts: { none: { userId, status: 'READ' } },
      },
      select: { id: true, senderId: true },
      take: 200,
    });

    if (!unread.length) return [];

    await prisma.$transaction(
      unread.map((m) =>
        prisma.messageReceipt.upsert({
          where: { messageId_userId: { messageId: m.id, userId } },
          create: { messageId: m.id, userId, status: 'READ', deliveredAt: now, readAt: now },
          update: { status: 'READ', readAt: now },
        })
      )
    );

    return unread.map((m) => ({ ...m, readAt: now }));
  },

  async forward(messageId: string, targetConversationId: string, userId: string) {
    const source = await prisma.message.findUnique({
      where: { id: messageId },
      include: { attachments: true },
    });
    if (!source || source.deletedAt) throw new AppError(404, 'NOT_FOUND', 'Message not found.');
    await conversationService.assertMember(source.conversationId, userId);
    if ((source.metadata as Record<string, unknown> | null)?.viewOnce) {
      throw new AppError(403, 'VIEW_ONCE_PROTECTED', 'View Once media cannot be forwarded.');
    }

    return this.create(userId, {
      conversationId: targetConversationId,
      type: source.type,
      content: source.content,
      forwardedFromId: source.id,
      metadata: { ...((source.metadata as Record<string, unknown>) ?? {}), forwarded: true },
      attachments: source.attachments.map((a) => ({
        url: a.url,
        fileName: a.fileName,
        mimeType: a.mimeType,
        fileSize: a.fileSize,
        duration: a.duration,
        width: a.width,
        height: a.height,
        thumbnailUrl: a.thumbnailUrl,
        waveform: a.waveform,
      })),
    });
  },
};
