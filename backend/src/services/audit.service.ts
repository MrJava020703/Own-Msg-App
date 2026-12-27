import { prisma } from '../config/database.js';
import type { Request } from 'express';

export async function logAudit(
  action: string,
  opts: {
    userId?: string | null;
    entityType?: string;
    entityId?: string;
    metadata?: Record<string, unknown>;
    req?: Request;
  } = {}
) {
  try {
    await prisma.auditLog.create({
      data: {
        userId: opts.userId ?? null,
        action,
        entityType: opts.entityType,
        entityId: opts.entityId,
        metadata: (opts.metadata ?? undefined) as any,
        ipAddress: opts.req ? (opts.req.ip ?? opts.req.socket?.remoteAddress ?? undefined) : undefined,
        userAgent: opts.req ? opts.req.get('user-agent')?.slice(0, 300) : undefined,
      },
    });
  } catch (err) {
    console.warn('[audit] failed to log action', action, err);
  }
}
