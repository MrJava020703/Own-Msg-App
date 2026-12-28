import { Router } from 'express';
import { prisma } from '../config/database.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError, asyncHandler, ok } from '../utils/errors.js';
import { visibleStories } from '../services/story-privacy.service.js';
import type { Request, Response } from 'express';

export async function authenticateMedia(req: Request, res: Response) {
  await new Promise<void>((resolve, reject) => {
    void requireAuth(req, res, (err?: unknown) => err ? reject(err) : resolve());
  });
}

export async function authorizeStoryMedia(req: Request, res: Response, suffix: string, uploaderId?: string) {
  await authenticateMedia(req, res);
  const stories = await prisma.story.findMany({ where: { mediaUrl: { endsWith: suffix, mode: 'insensitive' } } });
  if (stories.length) {
    if (!(await visibleStories(stories, req.authUser!.id)).length) {
      throw new AppError(404, 'NOT_FOUND', 'Media not found.');
    }
  } else if (!uploaderId || uploaderId !== req.authUser!.id) {
    throw new AppError(404, 'NOT_FOUND', 'Media not found.');
  }
}

async function viewOnceMessage(id: string, userId: string) {
  const message = await prisma.message.findFirst({
    where: { attachments: { some: { url: { endsWith: `/api/media/view-once/${id}` } } }, deletedAt: null },
    select: { id: true, conversationId: true },
  });
  if (!message || !await prisma.conversationParticipant.findUnique({
    where: { conversationId_userId: { conversationId: message.conversationId, userId } },
    select: { id: true },
  })) throw new AppError(403, 'FORBIDDEN', 'You do not have access to this media.');
  return message;
}

export const mediaRouter = Router();

/**
 * Public/persistent media serving endpoint for non-view-once assets
 * (avatars, stories, shared images/videos/voice notes/docs stored in PostgreSQL).
 * Survives every Render restart/redeploy permanently!
 */
mediaRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      throw new AppError(404, 'NOT_FOUND', 'Media not found.');
    }

    const asset = await prisma.mediaAsset.findUnique({
      where: { id },
      select: {
        id: true,
        fileName: true,
        mimeType: true,
        fileSize: true,
        data: true,
        isViewOnce: true,
        expiresAt: true,
        purpose: true,
        uploaderId: true,
      },
    });

    if (!asset) {
      throw new AppError(404, 'NOT_FOUND', 'Media not found.');
    }

    // Never expose View Once media through the public media endpoint!
    if (asset.isViewOnce) {
      throw new AppError(403, 'VIEW_ONCE_PROTECTED', 'Use the authenticated view-once endpoint.');
    }
    const suffix = `/api/media/${asset.id}`;
    const linkedStory = await prisma.story.findFirst({ where: { mediaUrl: { endsWith: suffix } }, select: { id: true } });
    const privateStory = asset.purpose === 'stories' || Boolean(linkedStory);
    if (privateStory) await authorizeStoryMedia(req, res, suffix, asset.uploaderId);

    if (asset.expiresAt && asset.expiresAt < new Date()) {
      throw new AppError(410, 'MEDIA_EXPIRED', 'This media has expired.');
    }

    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Content-Length', String(asset.fileSize));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', privateStory ? 'private, no-store' : 'public, max-age=31536000, immutable');
    if (privateStory) res.setHeader('Vary', 'Cookie');
    if (asset.mimeType.startsWith('application/')) {
      res.setHeader('Content-Disposition', `attachment; filename="${asset.fileName.replace(/"/g, '')}"`);
    }
    res.send(Buffer.from(asset.data));
  })
);

/**
 * Status endpoint for View Once media (never returns binary bytes)
 */
mediaRouter.get(
  '/view-once/:id/status',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const userId = req.authUser!.id;
    const asset = await prisma.mediaAsset.findUnique({
      where: { id },
      select: { id: true, uploaderId: true, isViewOnce: true, viewedByIds: true, expiresAt: true },
    });
    if (!asset || !asset.isViewOnce) {
      throw new AppError(404, 'NOT_FOUND', 'View-once media not found.');
    }
    if (asset.uploaderId !== userId) await viewOnceMessage(id, userId);
    res.setHeader('Cache-Control', 'private, no-store');
    const expired = Boolean(asset.expiresAt && asset.expiresAt < new Date());
    ok(res, {
      id: asset.id,
      isSender: asset.uploaderId === userId,
      openedByMe: asset.viewedByIds.includes(userId),
      openedCount: asset.viewedByIds.length,
      expired,
    });
  })
);

/**
 * Protected one-time View Once media fetch.
 * Atomically records viewer ID and rejects repeated attempts with 410 Gone.
 * Note: Web browsers cannot guarantee screenshot prevention.
 */
mediaRouter.get(
  '/view-once/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const userId = req.authUser!.id;

    const asset = await prisma.mediaAsset.findUnique({
      where: { id },
      select: {
        id: true,
        uploaderId: true,
        mimeType: true,
        fileName: true,
        fileSize: true,
        data: true,
        isViewOnce: true,
        viewedByIds: true,
        expiresAt: true,
      },
    });

    if (!asset || !asset.isViewOnce) {
      throw new AppError(404, 'NOT_FOUND', 'View-once media not found.');
    }

    if (asset.expiresAt && asset.expiresAt < new Date()) {
      throw new AppError(410, 'VIEW_ONCE_EXPIRED', 'This view-once media has expired.');
    }

    // Verify viewer is a participant of the conversation containing this message
    if (asset.uploaderId === userId) {
      throw new AppError(403, 'SENDER_CANNOT_OPEN', 'You sent this photo/video as View Once.');
    }
    const linkedMsg = await viewOnceMessage(asset.id, userId);

    if (asset.viewedByIds.includes(userId)) {
      throw new AppError(410, 'VIEW_ONCE_OPENED', 'This view-once media has already been opened.');
    }

    // Atomically mark opened by this viewer BEFORE streaming bytes
    const opened = await prisma.mediaAsset.updateMany({
      where: { id: asset.id, NOT: { viewedByIds: { has: userId } } },
      data: { viewedByIds: { push: userId } },
    });
    if (!opened.count) throw new AppError(410, 'VIEW_ONCE_OPENED', 'This view-once media has already been opened.');

    if (linkedMsg) {
      const currentMsg = await prisma.message.findUnique({ where: { id: linkedMsg.id }, select: { metadata: true } });
      const prevMeta = (currentMsg?.metadata as Record<string, unknown>) ?? {};
      const openedBy = Array.isArray(prevMeta.openedBy) ? prevMeta.openedBy : [];
      if (!openedBy.includes(userId)) {
        await prisma.message.update({
          where: { id: linkedMsg.id },
          data: { metadata: { ...prevMeta, viewOnce: true, openedBy: [...openedBy, userId] } as any },
        });
      }
    }

    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Content-Length', String(asset.fileSize));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.send(Buffer.from(asset.data));
  })
);
