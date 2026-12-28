import type { NotificationType } from '@prisma/client';
import { prisma } from '../config/database.js';
import { sendBrowserPush } from './push.service.js';

let emitter: ((userId: string, event: string, payload: unknown) => void) | null = null;

export function registerNotificationEmitter(fn: (userId: string, event: string, payload: unknown) => void) {
  emitter = fn;
}

export const notificationService = {
  async create(input: {
    userId: string;
    type: NotificationType;
    title: string;
    body: string;
    data?: Record<string, unknown>;
  }) {
    const n = await prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title.slice(0, 160),
        body: input.body.slice(0, 400),
        data: (input.data ?? undefined) as any,
      },
    });
    emitter?.(input.userId, 'notification:new', {
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      data: n.data,
      createdAt: n.createdAt,
    });
    void sendBrowserPush(input.userId, input.type, n.title, n.body, n.data).catch(() => null);
    return n;
  },

  async list(userId: string, limit = 50) {
    const items = await prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    const unreadCount = await prisma.notification.count({ where: { userId, isRead: false } });
    return { items, unreadCount };
  },

  async markRead(userId: string, id?: string) {
    if (id) {
      await prisma.notification.updateMany({ where: { id, userId }, data: { isRead: true } });
    } else {
      await prisma.notification.updateMany({ where: { userId, isRead: false }, data: { isRead: true } });
    }
    return { ok: true };
  },
};
