import type { Server, Socket } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '../types/index.js';
import { prisma } from '../config/database.js';
import { ACCESS_COOKIE, verifyAccessToken } from '../utils/tokens.js';
import jwt from 'jsonwebtoken';
import { userService } from '../services/user.service.js';
import { conversationService } from '../services/conversation.service.js';
import { messageService } from '../services/message.service.js';
import { canViewerSeeOnlineStatus, getContactUserIds, isBlockedBetween } from '../services/privacy.service.js';
import { notificationService, registerNotificationEmitter } from '../services/notification.service.js';
import { cache, CacheKeys } from '../utils/cache.js';

type AuthedSocket = Socket<ClientToServerEvents, ServerToClientEvents> & {
  data: { userId: string; displayName: string; sessionId: string };
};

function parseCookies(header?: string): Record<string, string> {
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

const ok = (ack: any, data: any) => ack?.({ success: true, data });
const fail = (ack: any, error: unknown) =>
  ack?.({
    success: false,
    error: error instanceof Error ? error.message : 'Request failed',
    code: (error as any)?.code,
  });

export function socketHandlers(io: Server<ClientToServerEvents, ServerToClientEvents>) {
  // userId -> set of active socket IDs (multi-tab / multi-device)
  const activeSockets = new Map<string, Set<string>>();
  const visibleSockets = new Map<string, Set<string>>();
  const presenceStates = new Map<string, boolean>();
  const presenceWrites = new Map<string, Promise<void>>();

  const updateVisibility = (userId: string, socketId: string, visible: boolean) => {
    const visibleSet = visibleSockets.get(userId) ?? new Set<string>();
    if (visible) visibleSet.add(socketId);
    else visibleSet.delete(socketId);
    if (visibleSet.size) visibleSockets.set(userId, visibleSet);
    else visibleSockets.delete(userId);
    // Presence represents an authenticated app connection, not whether its
    // browser tab currently has focus. This keeps multi-tab/window users online
    // until their last socket disconnects.
    const online = (activeSockets.get(userId)?.size ?? 0) > 0;
    if (presenceStates.get(userId) === online) return;
    presenceStates.set(userId, online);
    const write = (presenceWrites.get(userId) ?? Promise.resolve()).catch(() => {}).then(async () => {
      await userService.setPresence(userId, online);
      await emitPresenceRespectingPrivacy(userId, online ? 'ONLINE' : 'OFFLINE');
    }).catch(() => { if (presenceStates.get(userId) === online) presenceStates.delete(userId); });
    presenceWrites.set(userId, write);
    void write.finally(() => {
      if (presenceWrites.get(userId) === write) {
        presenceWrites.delete(userId);
        if (!activeSockets.has(userId)) presenceStates.delete(userId);
      }
    });
  };

  const emitToUser = (userId: string, event: string, payload: unknown) => {
    const set = activeSockets.get(userId);
    if (!set) return;
    for (const sid of set) {
      io.to(sid).emit(event as any, payload);
    }
  };

  registerNotificationEmitter(emitToUser);

  const emitPresenceRespectingPrivacy = async (targetUserId: string, status: 'ONLINE' | 'OFFLINE' | 'IN_CALL' | 'AWAY') => {
    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, lastSeen: true, settings: { select: { showOnlineStatus: true, showLastSeen: true } } },
    });
    if (!target) return;

    const showOnline = target.settings?.showOnlineStatus ?? true;
    const showLastSeen = target.settings?.showLastSeen ?? 'EVERYONE';
    const contacts = showLastSeen === 'CONTACTS' ? await getContactUserIds(targetUserId) : new Set<string>();

    // Only emit to connected viewers allowed to see this presence (batched in parallel)
    const viewerIds = Array.from(activeSockets.keys());
    await Promise.all(
      viewerIds.map(async (viewerId) => {
        if (viewerId === targetUserId) {
          emitToUser(viewerId, 'presence:updated', {
            userId: targetUserId,
            status,
            lastSeen: target.lastSeen,
            isOnlineHidden: false,
          });
          return;
        }
        if (!showOnline) {
          emitToUser(viewerId, 'presence:updated', {
            userId: targetUserId,
            status: 'OFFLINE',
            lastSeen: null,
            isOnlineHidden: true,
          });
          return;
        }
        const allowed = await canViewerSeeOnlineStatus(targetUserId, viewerId);
        if (!allowed) {
          emitToUser(viewerId, 'presence:updated', {
            userId: targetUserId,
            status: 'OFFLINE',
            lastSeen: null,
            isOnlineHidden: true,
          });
          return;
        }
        emitToUser(viewerId, 'presence:updated', {
          userId: targetUserId,
          status,
          lastSeen: showLastSeen === 'EVERYONE' || (showLastSeen === 'CONTACTS' && contacts.has(viewerId)) ? target.lastSeen : null,
          isOnlineHidden: false,
        });
      })
    );
  };

  // Authenticate every WebSocket connection via HTTP-only cookie or handshake token
  io.use(async (socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const token =
        cookies[ACCESS_COOKIE] ||
        (typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '');

      if (!token) return next(new Error('UNAUTHORIZED'));

      const payload = verifyAccessToken(token);
      const sessKey = CacheKeys.session(payload.sid);
      const userKey = CacheKeys.userAuth(payload.sub);

      let session = cache.get<{ id: string; userId: string; isRevoked: boolean; expiresAt: string | null } | null>(sessKey);
      let user = cache.get<{
        id: string; displayName: string; username: string | null; email: string | null;
        avatar: string | null; emailVerified: string | null; isActive: boolean; deletedAt: string | null;
      } | null>(userKey);

      const tasks: Promise<void>[] = [];
      if (session === undefined) {
        tasks.push(
          prisma.userSession
            .findUnique({ where: { id: payload.sid }, select: { id: true, userId: true, isRevoked: true, expiresAt: true } })
            .then((r) => {
              session = r ? { id: r.id, userId: r.userId, isRevoked: r.isRevoked, expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null } : null;
              cache.set(sessKey, session, session ? 20_000 : 5_000);
            })
        );
      }
      if (user === undefined) {
        tasks.push(
          prisma.user
            .findUnique({ where: { id: payload.sub }, select: { id: true, displayName: true, username: true, email: true, avatar: true, emailVerified: true, isActive: true, deletedAt: true } })
            .then((r) => {
              user = r ? { ...r, emailVerified: r.emailVerified?.toISOString() ?? null, deletedAt: r.deletedAt?.toISOString() ?? null } : null;
              cache.set(userKey, user, user ? 30_000 : 5_000);
            })
        );
      }
      if (tasks.length > 0) await Promise.all(tasks);

      if (!session || session.isRevoked || session.userId !== payload.sub) {
        return next(new Error('SESSION_REVOKED'));
      }
      if (session.expiresAt && new Date(session.expiresAt) <= new Date()) return next(new Error('UNAUTHORIZED'));
      if (!user || !user.isActive || user.deletedAt) {
        return next(new Error('ACCOUNT_INACTIVE'));
      }

      socket.data.userId = user.id;
      socket.data.displayName = user.displayName;
      socket.data.sessionId = payload.sid;
      const exp = (jwt.decode(token) as { exp: number }).exp;
      const expiryTimer = setTimeout(() => socket.disconnect(true), Math.max(0, exp * 1000 - Date.now()));
      socket.once('disconnect', () => clearTimeout(expiryTimer));
      socket.use(async (_packet, nextPacket) => {
        try {
          const current = await prisma.userSession.findUnique({ where: { id: payload.sid }, select: { isRevoked: true, expiresAt: true } });
          if (!current || current.isRevoked || (current.expiresAt && current.expiresAt <= new Date())) {
            socket.disconnect(true);
            return;
          }
          nextPacket();
        } catch { nextPacket(new Error('UNAUTHORIZED')); }
      });
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', async (rawSocket) => {
    const socket = rawSocket as AuthedSocket;
    const { userId, displayName } = socket.data;

    let set = activeSockets.get(userId);
    if (!set) {
      set = new Set();
      activeSockets.set(userId, set);
    }
    set.add(socket.id);

    updateVisibility(userId, socket.id, socket.handshake.auth?.visible !== false);

    // Automatically join all active conversation rooms for this user
    void prisma.conversationParticipant.findMany({
      where: { userId },
      select: { conversationId: true, conversation: { select: { participants: { select: { userId: true } } } } },
    }).then(async (memberships) => {
      for (const m of memberships) await socket.join(`conversation:${m.conversationId}`);
      // A viewer joining after a peer came online will not see a transition
      // event, so send the current presence for their conversation peers.
      const peerIds = new Set(memberships.flatMap((m) => m.conversation.participants.map((p) => p.userId)));
      peerIds.delete(userId);
      for (const peerId of peerIds) {
        if (activeSockets.has(peerId)) await emitPresenceRespectingPrivacy(peerId, 'ONLINE');
      }
    }).catch(() => null);

    socket.on('presence:heartbeat', () => {
      // Visibility controls online status. Hidden tabs can still receive messages.
    });
    socket.on('presence:visibility', (p) => {
      if (typeof p?.visible === 'boolean') updateVisibility(userId, socket.id, p.visible);
    });
    socket.on('presence:refresh', async () => {
      // Re-evaluate mutual visibility immediately after a privacy preference changes.
      await Promise.all(
        Array.from(activeSockets.keys()).map((targetId) => emitPresenceRespectingPrivacy(targetId, 'ONLINE'))
      );
    });

    socket.on('conversation:join', async (payload, ack) => {
      try {
        await conversationService.assertMember(payload.conversationId, userId);
        await socket.join(`conversation:${payload.conversationId}`);
        ok(ack, true);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('conversation:leave', (payload) => {
      void socket.leave(`conversation:${payload.conversationId}`);
    });

    socket.on('conversation:create', async (payload, ack) => {
      try {
        const conv = await conversationService.privateFor(userId, payload.receiverId);
        await socket.join(`conversation:${conv.id}`);
        ok(ack, conv);
      } catch (err) {
        fail(ack, err);
      }
    });

    // SEND MESSAGE (persists first, then delivers once to each member — zero duplicates!)
    socket.on('message:send', async (payload, ack) => {
      try {
        const message = await messageService.create(userId, payload);
        ok(ack, message);

        const participants = await prisma.conversationParticipant.findMany({
          where: { conversationId: message.conversationId },
          select: { userId: true, isMuted: true },
        });

        // A successful message proves the sender is connected now. Refresh the
        // sender's presence for active viewers so an older cached lastSeen
        // value cannot remain in the chat header.
        await emitPresenceRespectingPrivacy(userId, 'ONLINE');

        // Parse structured mentions from message metadata
        const meta = (message.metadata ?? {}) as { mentions?: { userId?: string; isEveryone?: boolean }[] };
        const mentionIds = new Set<string>();
        let mentionEveryone = false;
        if (Array.isArray(meta.mentions)) {
          for (const m of meta.mentions) {
            if (m?.isEveryone) mentionEveryone = true;
            else if (typeof m?.userId === 'string') mentionIds.add(m.userId);
          }
        }

        for (const p of participants) {
          if (p.userId === userId) {
            emitToUser(p.userId, 'message:sent', message);
          } else {
            emitToUser(p.userId, 'message:new', message);
            const isMentioned = mentionEveryone || mentionIds.has(p.userId);
            if (isMentioned && !p.isMuted) {
              void notificationService.create({
                userId: p.userId,
                type: 'MENTION',
                title: `${message.sender.displayName} mentioned ${mentionEveryone ? 'everyone' : 'you'}`,
                body: message.content.slice(0, 140),
                data: {
                  conversationId: message.conversationId,
                  messageId: message.id,
                  senderAvatar: message.sender.avatar,
                  senderName: message.sender.displayName,
                },
              });
            } else if (!visibleSockets.has(p.userId) && !p.isMuted) {
              void notificationService.create({
                userId: p.userId,
                type: message.receiverId ? 'MESSAGE' : 'GROUP_MESSAGE',
                title: message.sender.displayName,
                body:
                  message.type === 'TEXT'
                    ? message.content.slice(0, 140)
                    : `Sent a ${message.type.toLowerCase()}`,
                data: {
                  conversationId: message.conversationId,
                  messageId: message.id,
                  senderAvatar: message.sender.avatar,
                  senderName: message.sender.displayName,
                },
              });
            }
          }
        }
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('message:delivered', async (payload, ack) => {
      try {
        const receipt = await messageService.markDelivered(payload.messageId, userId);
        if (receipt) {
          emitToUser(receipt.senderId, 'message:delivered', {
            messageId: receipt.messageId,
            conversationId: receipt.conversationId,
            userId,
            deliveredAt: receipt.deliveredAt,
          });
        }
        ok(ack, true);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('message:read', async (payload, ack) => {
      try {
        const rows = await messageService.markRead(payload.conversationId, userId);
        for (const r of rows) {
          emitToUser(r.senderId, 'message:read', {
            messageId: r.id,
            conversationId: payload.conversationId,
            userId,
            readAt: r.readAt,
          });
        }
        ok(ack, true);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('message:edit', async (payload, ack) => {
      try {
        const updated = await messageService.edit(payload.messageId, userId, payload.content);
        const participants = await prisma.conversationParticipant.findMany({
          where: { conversationId: updated.conversationId },
          select: { userId: true },
        });
        for (const p of participants) {
          emitToUser(p.userId, 'message:updated', updated);
        }
        ok(ack, updated);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('message:delete', async (payload, ack) => {
      try {
        const scope = payload.scope ?? 'EVERYONE';
        const result = await messageService.remove(payload.messageId, userId, scope);
        if (scope === 'ME') {
          emitToUser(userId, 'message:deleted', {
            messageId: result.id,
            conversationId: result.conversationId,
            scope: 'ME',
          });
        } else {
          const participants = await prisma.conversationParticipant.findMany({
            where: { conversationId: result.conversationId },
            select: { userId: true },
          });
          for (const p of participants) {
            emitToUser(p.userId, 'message:deleted', {
              messageId: result.id,
              conversationId: result.conversationId,
              scope: 'EVERYONE',
              message: result.message,
            });
          }
        }
        ok(ack, result);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('message:bulk-delete', async (payload, ack) => {
      try {
        const scope = payload.scope ?? 'ME';
        const result = await messageService.bulkRemove(payload.messageIds, userId, scope);
        if (scope === 'ME') {
          for (const id of result.removedIds) {
            for (const cid of result.conversationIds) {
              emitToUser(userId, 'message:deleted', { messageId: id, conversationId: cid, scope: 'ME' });
            }
          }
        } else {
          for (const m of result.updated) {
            const participants = await prisma.conversationParticipant.findMany({
              where: { conversationId: m.conversationId },
              select: { userId: true },
            });
            for (const p of participants) {
              emitToUser(p.userId, 'message:deleted', {
                messageId: m.id,
                conversationId: m.conversationId,
                scope: 'EVERYONE',
                message: m,
              });
            }
          }
        }
        ok(ack, { count: result.count, removedIds: result.removedIds });
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('message:view-once-opened', async (payload) => {
      try {
        await conversationService.assertMember(payload.conversationId, userId);
        const message = await prisma.message.findFirst({
          where: { id: payload.messageId, conversationId: payload.conversationId },
          select: { metadata: true },
        });
        const openedBy = (message?.metadata as Record<string, unknown> | null)?.openedBy;
        if (!Array.isArray(openedBy) || !openedBy.includes(userId)) return;
        const participants = await prisma.conversationParticipant.findMany({
          where: { conversationId: payload.conversationId },
          select: { userId: true },
        });
        for (const p of participants) {
          emitToUser(p.userId, 'message:view-once-opened', {
            messageId: payload.messageId,
            conversationId: payload.conversationId,
            userId,
          });
        }
      } catch {
        // ignore
      }
    });

    socket.on('message:react', async (payload, ack) => {
      try {
        const updated = await messageService.react(payload.messageId, userId, payload.emoji);
        const participants = await prisma.conversationParticipant.findMany({
          where: { conversationId: updated.conversationId },
          select: { userId: true },
        });
        for (const p of participants) {
          emitToUser(p.userId, 'message:reaction', updated);
        }
        ok(ack, updated);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('message:pin', async (payload, ack) => {
      try {
        const updated = await messageService.togglePin(payload.messageId, userId, payload.pinned);
        const participants = await prisma.conversationParticipant.findMany({
          where: { conversationId: updated.conversationId },
          select: { userId: true },
        });
        for (const p of participants) {
          emitToUser(p.userId, 'message:pinned', updated);
        }
        ok(ack, updated);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('typing:start', async (payload) => {
      try {
        const settings = await prisma.userSettings.findUnique({
          where: { userId },
          select: { typingIndicatorsEnabled: true },
        });
        if (settings && !settings.typingIndicatorsEnabled) return;
        await conversationService.assertMember(payload.conversationId, userId);

        const participants = await prisma.conversationParticipant.findMany({
          where: { conversationId: payload.conversationId, userId: { not: userId } },
          select: { userId: true },
        });
        for (const p of participants) {
          emitToUser(p.userId, 'typing:start', {
            conversationId: payload.conversationId,
            userId,
            displayName,
            state: payload.state ?? 'TYPING',
          });
        }
      } catch {
        // Ignore unauthorized typing events
      }
    });

    socket.on('typing:stop', async (payload) => {
      try {
        const participants = await prisma.conversationParticipant.findMany({
          where: { conversationId: payload.conversationId, userId: { not: userId } },
          select: { userId: true },
        });
        for (const p of participants) {
          emitToUser(p.userId, 'typing:stop', {
            conversationId: payload.conversationId,
            userId,
          });
        }
      } catch {
        // Ignore
      }
    });

    // ============================================
    // VOICE / VIDEO / GROUP CALL SIGNALING
    // ============================================

    socket.on('call:initiate', async (payload, ack) => {
      try {
        if (payload.groupId) {
          const member = await prisma.groupMember.findUnique({
            where: { groupId_userId: { groupId: payload.groupId, userId } },
            include: { group: { select: { name: true } } },
          });
          if (!member || member.status !== 'ACTIVE') {
            throw new Error('Not a member of this group');
          }
          const call = await prisma.call.create({
            data: {
              callerId: userId,
              groupId: payload.groupId,
              conversationId: payload.conversationId,
              type: payload.type,
              isGroup: true,
              status: 'ACCEPTED',
              roomName: `group-${payload.groupId}-${Date.now()}`,
              startedAt: new Date(),
              participants: { create: { userId } },
            },
          });
          const caller = await userService.getRawPublic(userId);
          const groupMembers = await prisma.groupMember.findMany({
            where: { groupId: payload.groupId, status: 'ACTIVE', userId: { not: userId } },
            select: { userId: true },
          });
          if (caller) {
            for (const gm of groupMembers) {
              emitToUser(gm.userId, 'call:incoming', { call, caller, groupName: member.group.name });
            }
          }
          ok(ack, call);
          return;
        }

        if (!payload.receiverId) throw new Error('Receiver required');
        const block = await isBlockedBetween(userId, payload.receiverId);
        if (block.any) throw new Error('Unable to place call to this user');

        const call = await prisma.call.create({
          data: {
            callerId: userId,
            receiverId: payload.receiverId,
            conversationId: payload.conversationId,
            type: payload.type,
            status: 'RINGING',
          },
        });
        const caller = await userService.getRawPublic(userId);
        if (caller) {
          emitToUser(payload.receiverId, 'call:incoming', { call, caller });
          if (!activeSockets.has(payload.receiverId)) {
            void notificationService.create({
              userId: payload.receiverId,
              type: 'CALL_MISSED',
              title: `Missed ${payload.type.toLowerCase()} call`,
              body: `From ${caller.displayName}`,
              data: { callId: call.id, callerId: userId },
            });
          }
        }
        ok(ack, call);
      } catch (err) {
        fail(ack, err);
      }
    });

    const callTransitions = [
      ['call:accept', 'ACCEPTED', 'call:accepted'],
      ['call:reject', 'REJECTED', 'call:rejected'],
      ['call:end', 'ENDED', 'call:ended'],
    ] as const;

    const recordCallMessage = async (updated: {
      id: string;
      conversationId: string | null;
      callerId: string;
      receiverId: string | null;
      type: 'VOICE' | 'VIDEO';
      status: string;
      duration: number | null;
      startedAt: Date | null;
      endedAt: Date | null;
      isGroup: boolean;
    }) => {
      try {
        let convId = updated.conversationId;
        // Fallback: look up private conversation if conversationId wasn't passed
        if (!convId && !updated.isGroup && updated.receiverId) {
          const existing = await prisma.conversation.findFirst({
            where: {
              type: 'PRIVATE',
              deletedAt: null,
              AND: [
                { participants: { some: { userId: updated.callerId } } },
                { participants: { some: { userId: updated.receiverId } } },
              ],
            },
            select: { id: true },
          });
          convId = existing?.id ?? null;
        }
        if (!convId) return;

        const label =
          updated.status === 'MISSED'
            ? `Missed ${updated.type === 'VIDEO' ? 'video' : 'voice'} call`
            : updated.status === 'REJECTED'
            ? `Declined ${updated.type === 'VIDEO' ? 'video' : 'voice'} call`
            : `${updated.type === 'VIDEO' ? 'Video' : 'Voice'} call`;

        const msg = await messageService.create(updated.callerId, {
          conversationId: convId,
          receiverId: updated.receiverId,
          type: 'CALL',
          content: label,
          metadata: {
            callId: updated.id,
            callType: updated.type,
            callStatus: updated.status,
            duration: updated.duration ?? 0,
            callerId: updated.callerId,
            receiverId: updated.receiverId,
            startedAt: updated.startedAt?.toISOString() ?? null,
            endedAt: updated.endedAt?.toISOString() ?? null,
            isGroup: updated.isGroup,
          },
        });

        const participants = await prisma.conversationParticipant.findMany({
          where: { conversationId: convId },
          select: { userId: true },
        });
        for (const p of participants) {
          if (p.userId === updated.callerId) emitToUser(p.userId, 'message:sent', msg);
          else emitToUser(p.userId, 'message:new', msg);
        }
      } catch (err) {
        console.warn('[call] failed to persist call log message:', err);
      }
    };

    for (const [event, status, notifyEvent] of callTransitions) {
      socket.on(event as never, async (payload: { callId: string }, ack: any) => {
        try {
          const call = await prisma.call.findUniqueOrThrow({ where: { id: payload.callId } });
          if (!call.isGroup && call.callerId !== userId && call.receiverId !== userId) {
            throw new Error('Call access denied');
          }
          // Avoid duplicate terminal transitions overwriting duration or duplicating messages
          const alreadyTerminal = call.status === 'ENDED' || call.status === 'REJECTED' || call.status === 'MISSED';
          if (alreadyTerminal && (status === 'ENDED' || status === 'REJECTED')) {
            ok(ack, call);
            return;
          }

          const now = new Date();
          const duration =
            status === 'ENDED' && call.startedAt
              ? Math.max(0, Math.round((now.getTime() - call.startedAt.getTime()) / 1000))
              : call.duration;

          const nextStatus = call.status === 'RINGING' && status === 'ENDED' ? 'MISSED' : status;

          const updated = await prisma.call.update({
            where: { id: call.id },
            data: {
              status: nextStatus,
              startedAt: status === 'ACCEPTED' ? now : call.startedAt,
              endedAt: status === 'ENDED' || status === 'REJECTED' ? now : call.endedAt,
              duration,
            },
          });

          if (updated.callerId) emitToUser(updated.callerId, notifyEvent, { call: updated });
          if (updated.receiverId) emitToUser(updated.receiverId, notifyEvent, { call: updated });

          if (nextStatus === 'ENDED' || nextStatus === 'REJECTED' || nextStatus === 'MISSED') {
            if (updated.callerId) emitToUser(updated.callerId, 'call:history-updated', { call: updated });
            if (updated.receiverId) emitToUser(updated.receiverId, 'call:history-updated', { call: updated });
            if (updated.isGroup && updated.groupId) {
              const gms = await prisma.groupMember.findMany({
                where: { groupId: updated.groupId, status: 'ACTIVE' },
                select: { userId: true },
              });
              for (const gm of gms) emitToUser(gm.userId, 'call:history-updated', { call: updated });
            }
            void recordCallMessage(updated);
          }

          if (updated.status === 'MISSED' && updated.receiverId) {
            const caller = await userService.getRawPublic(updated.callerId);
            void notificationService.create({
              userId: updated.receiverId,
              type: 'CALL_MISSED',
              title: `Missed ${updated.type.toLowerCase()} call`,
              body: `From ${caller?.displayName ?? 'Someone'}`,
              data: { callId: updated.id },
            });
          }

          ok(ack, updated);
        } catch (err) {
          fail(ack, err);
        }
      });
    }

    socket.on('call:join-group', async (payload, ack) => {
      try {
        const call = await prisma.call.findUniqueOrThrow({ where: { id: payload.callId } });
        if (!call.isGroup || !call.groupId) throw new Error('Not a group call');
        await prisma.callParticipant.upsert({
          where: { callId_userId: { callId: call.id, userId } },
          create: { callId: call.id, userId },
          update: { leftAt: null },
        });
        const me = await userService.getRawPublic(userId);
        const others = await prisma.callParticipant.findMany({
          where: { callId: call.id, leftAt: null, userId: { not: userId } },
          select: { userId: true },
        });
        if (me) {
          for (const o of others) {
            emitToUser(o.userId, 'call:group-participant', { callId: call.id, user: me, action: 'joined' });
          }
        }
        ok(ack, call);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('call:leave-group', async (payload, ack) => {
      try {
        await prisma.callParticipant.updateMany({
          where: { callId: payload.callId, userId },
          data: { leftAt: new Date() },
        });
        const me = await userService.getRawPublic(userId);
        const others = await prisma.callParticipant.findMany({
          where: { callId: payload.callId, leftAt: null },
          select: { userId: true },
        });
        if (me) {
          for (const o of others) {
            emitToUser(o.userId, 'call:group-participant', { callId: payload.callId, user: me, action: 'left' });
          }
        }
        ok(ack, true);
      } catch (err) {
        fail(ack, err);
      }
    });

    // WebRTC peer signaling
    for (const evt of ['webrtc:offer', 'webrtc:answer', 'webrtc:ice-candidate'] as const) {
      socket.on(evt, async (payload: any) => {
        if (!payload?.targetId || !payload?.callId) return;
        const call = await prisma.call.findUnique({ where: { id: payload.callId } }).catch(() => null);
        if (!call || ['ENDED', 'REJECTED', 'MISSED'].includes(call.status)) return;
        if (!call.isGroup) {
          if (!((call.callerId === userId && call.receiverId === payload.targetId) ||
                (call.receiverId === userId && call.callerId === payload.targetId))) return;
        } else {
          const members = await prisma.callParticipant.count({ where: {
            callId: call.id, userId: { in: [userId, payload.targetId] }, leftAt: null,
          } });
          if (members !== 2) return;
        }
        emitToUser(payload.targetId, evt, { ...payload, fromId: userId });
      });
    }

    socket.on('disconnect', async () => {
      const setRef = activeSockets.get(userId);
      setRef?.delete(socket.id);
      if (!setRef || setRef.size === 0) {
        activeSockets.delete(userId);
      }
      updateVisibility(userId, socket.id, false);
    });
  });
}
