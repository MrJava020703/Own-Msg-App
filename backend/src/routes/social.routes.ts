import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError, asyncHandler, ok } from '../utils/errors.js';
import { sanitizeUsersForViewer } from '../services/privacy.service.js';
import { assertStoryVisible, visibleStories } from '../services/story-privacy.service.js';
import { notificationService } from '../services/notification.service.js';
import { isPushEndpoint, pushConfigured } from '../services/push.service.js';
import { cache, CacheKeys } from '../utils/cache.js';

export const socialRouter = Router();

socialRouter.use(requireAuth);

// ============================================
// STORIES / STATUS UPDATES (24h expiration)
// ============================================

socialRouter.get('/stories/privacy/recipients', asyncHandler(async (req, res) => {
  const userId = req.authUser!.id;
  const [chats, contacts] = await Promise.all([
    prisma.conversation.findMany({
      where: { type: 'PRIVATE', deletedAt: null, participants: { some: { userId } } },
      select: { participants: { select: { userId: true } },
        messages: { where: { senderId: userId, deletedAt: null }, take: 1, select: { id: true } } },
    }),
    prisma.contact.findMany({ where: { userId }, select: { contactUserId: true } }),
  ]);
  const approved = new Set(contacts.map((c) => c.contactUserId));
  const ids = chats.flatMap((c) => c.participants.map((p) => p.userId)
    .filter((id) => id !== userId && (c.messages.length > 0 || approved.has(id))));
  const users = await prisma.user.findMany({ where: { id: { in: ids }, deletedAt: null },
    select: { id: true, displayName: true, username: true, avatar: true } });
  ok(res, users);
}));

socialRouter.get(
  '/stories',
  asyncHandler(async (req, res) => {
    const viewerId = req.authUser!.id;
    const now = new Date();
    const stories = await prisma.story.findMany({
      where: {
        deletedAt: null,
        expiresAt: { gt: now },
        OR: [
          { userId: viewerId },
          { user: { conversations: { some: { conversation: { type: 'PRIVATE', deletedAt: null,
            participants: { some: { userId: viewerId } } } } } } },
        ],
      },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            username: true,
            avatar: true,
            status: true,
            lastSeen: true,
            settings: { select: { showOnlineStatus: true, showLastSeen: true } },
          },
        },
        views: { select: { viewerId: true, viewedAt: true } },
        reactions: { select: { userId: true, emoji: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    // Enforce story privacy settings server-side
    const visible = await visibleStories(stories, viewerId);

    const uniqueAuthors = Array.from(new Map(visible.map((s) => [s.user.id, s.user])).values());
    const sanitizedAuthors = await sanitizeUsersForViewer(uniqueAuthors, viewerId);
    const authorMap = new Map(sanitizedAuthors.map((u) => [u.id, u]));

    // Group stories by author
    const grouped = new Map<string, { user: any; stories: any[]; hasUnviewed: boolean }>();
    for (const s of visible) {
      const existing = grouped.get(s.userId) ?? {
        user: authorMap.get(s.userId) ?? s.user,
        stories: [],
        hasUnviewed: false,
      };
      const viewedByMe = s.views.some((v) => v.viewerId === viewerId);
      if (!viewedByMe && s.userId !== viewerId) existing.hasUnviewed = true;
      existing.stories.push({
        id: s.id,
        userId: s.userId,
        type: s.type,
        mediaUrl: s.mediaUrl,
        content: s.content,
        backgroundColor: s.backgroundColor,
        textColor: s.textColor,
        privacy: s.privacy,
        expiresAt: s.expiresAt,
        createdAt: s.createdAt,
        viewCount: s.userId === viewerId ? s.views.length : undefined,
        viewedByMe,
        reactions: s.reactions,
      });
      grouped.set(s.userId, existing);
    }

    // Put current user's stories first
    const result = Array.from(grouped.values()).sort((a, b) => {
      if (a.user.id === viewerId) return -1;
      if (b.user.id === viewerId) return 1;
      return Number(b.hasUnviewed) - Number(a.hasUnviewed);
    });

    ok(res, result);
  })
);

socialRouter.post(
  '/stories',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        type: z.enum(['IMAGE', 'VIDEO', 'TEXT']).default('TEXT'),
        mediaUrl: z.string().max(600).optional(),
        content: z.string().max(700).optional(),
        backgroundColor: z.string().max(40).optional(),
        textColor: z.string().max(40).optional(),
        privacy: z.enum(['EVERYONE', 'CONTACTS', 'SELECTED', 'EXCLUDE']).default('CONTACTS'),
        allowedUserIds: z.array(z.string().uuid()).optional(),
        hiddenUserIds: z.array(z.string().uuid()).optional(),
      })
      .parse(req.body);

    if (input.type === 'TEXT' && !input.content?.trim()) {
      throw new AppError(400, 'EMPTY_STORY', 'Enter text for your status update.');
    }
    if ((input.type === 'IMAGE' || input.type === 'VIDEO') && !input.mediaUrl) {
      throw new AppError(400, 'MEDIA_REQUIRED', 'Upload media for this story.');
    }
    if (input.type !== 'TEXT') {
      const match = /^\/api\/media\/([0-9a-f-]{36})$/i.exec(input.mediaUrl ?? '');
      const asset = match && await prisma.mediaAsset.findFirst({
        where: { id: match[1], uploaderId: req.authUser!.id, purpose: 'stories', isViewOnce: false },
        select: { mimeType: true },
      });
      if (!asset || !asset.mimeType.startsWith(input.type === 'IMAGE' ? 'image/' : 'video/')) {
        throw new AppError(400, 'INVALID_STORY_MEDIA', 'Upload story media before publishing.');
      }
    }

    const story = await prisma.story.create({
      data: {
        userId: req.authUser!.id,
        type: input.type,
        mediaUrl: input.mediaUrl,
        content: input.content?.trim(),
        backgroundColor: input.backgroundColor ?? 'linear-gradient(135deg,#0f766e,#2563eb)',
        textColor: input.textColor ?? '#ffffff',
        privacy: input.privacy === 'SELECTED' || input.privacy === 'EXCLUDE' ? input.privacy : 'CONTACTS',
        allowedUserIds: input.allowedUserIds ?? [],
        hiddenUserIds: input.hiddenUserIds ?? [],
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    ok(res, story, 201);
  })
);

socialRouter.post(
  '/stories/:id/view',
  asyncHandler(async (req, res) => {
    const storyId = String(req.params.id);
    const viewerId = req.authUser!.id;
    const story = await prisma.story.findUnique({ where: { id: storyId } });
    await assertStoryVisible(story, viewerId);
    if (!story) throw new AppError(404, 'NOT_FOUND', 'Story not found.');
    if (story.userId !== viewerId) {
      await prisma.storyView.upsert({
        where: { storyId_viewerId: { storyId, viewerId } },
        create: { storyId, viewerId },
        update: { viewedAt: new Date() },
      });
    }
    ok(res, { viewed: true });
  })
);

socialRouter.get(
  '/stories/:id/views',
  asyncHandler(async (req, res) => {
    const story = await prisma.story.findUnique({ where: { id: String(req.params.id) } });
    if (!story || story.deletedAt) throw new AppError(404, 'NOT_FOUND', 'Story not found.');
    if (story.userId !== req.authUser!.id) {
      throw new AppError(403, 'FORBIDDEN', 'Only the story author can see viewer lists.');
    }
    const views = await prisma.storyView.findMany({
      where: { storyId: story.id },
      include: { viewer: { select: { id: true, displayName: true, username: true, avatar: true } } },
      orderBy: { viewedAt: 'desc' },
    });
    ok(res, views);
  })
);

socialRouter.post(
  '/stories/:id/react',
  asyncHandler(async (req, res) => {
    const { emoji } = z.object({ emoji: z.string().min(1).max(16) }).parse(req.body);
    const storyId = String(req.params.id);
    const userId = req.authUser!.id;
    const story = await prisma.story.findUnique({ where: { id: storyId } });
    await assertStoryVisible(story, userId);
    if (!story) throw new AppError(404, 'NOT_FOUND', 'Story not found.');

    await prisma.storyReaction.upsert({
      where: { storyId_userId_emoji: { storyId, userId, emoji } },
      create: { storyId, userId, emoji },
      update: {},
    });

    if (story.userId !== userId) {
      await notificationService.create({
        userId: story.userId,
        type: 'REACTION',
        title: `${req.authUser!.displayName} reacted to your story`,
        body: emoji,
        data: { storyId, senderAvatar: req.authUser!.avatar, senderName: req.authUser!.displayName },
      });
    }
    ok(res, { ok: true });
  })
);

socialRouter.delete(
  '/stories/:id',
  asyncHandler(async (req, res) => {
    const story = await prisma.story.findUnique({ where: { id: String(req.params.id) } });
    if (!story) throw new AppError(404, 'NOT_FOUND', 'Story not found.');
    if (story.userId !== req.authUser!.id) throw new AppError(403, 'FORBIDDEN', 'Not allowed.');
    await prisma.story.update({ where: { id: story.id }, data: { deletedAt: new Date() } });
    ok(res, { deleted: true });
  })
);

// ============================================
// STICKERS & GIFS
// ============================================

socialRouter.get(
  '/stickers',
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    const [stickers, favs] = await Promise.all([
      prisma.sticker.findMany({
        where: { OR: [{ userId: null }, { userId }] },
        orderBy: [{ category: 'asc' }, { createdAt: 'desc' }],
      }),
      prisma.favoriteSticker.findMany({ where: { userId }, select: { stickerId: true } }),
    ]);
    const favSet = new Set(favs.map((f) => f.stickerId));
    ok(
      res,
      stickers.map((s) => ({ ...s, isFavorite: favSet.has(s.id) }))
    );
  })
);

socialRouter.post(
  '/stickers',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(1).max(80),
        category: z.string().trim().min(1).max(40).default('Custom'),
        imageUrl: z.string().min(1).max(600),
        isAnimated: z.boolean().optional().default(false),
      })
      .parse(req.body);
    const sticker = await prisma.sticker.create({
      data: {
        userId: req.authUser!.id,
        name: input.name,
        category: input.category,
        imageUrl: input.imageUrl,
        isAnimated: input.isAnimated,
        isCustom: true,
      },
    });
    ok(res, sticker, 201);
  })
);

socialRouter.post(
  '/stickers/:id/favorite',
  asyncHandler(async (req, res) => {
    const stickerId = String(req.params.id);
    const userId = req.authUser!.id;
    const existing = await prisma.favoriteSticker.findUnique({
      where: { userId_stickerId: { userId, stickerId } },
    });
    if (existing) {
      await prisma.favoriteSticker.delete({ where: { id: existing.id } });
      ok(res, { isFavorite: false });
    } else {
      await prisma.favoriteSticker.create({ data: { userId, stickerId } });
      ok(res, { isFavorite: true });
    }
  })
);

socialRouter.get(
  '/gifs/:kind',
  asyncHandler(async (req, res) => {
    const kind = req.params.kind === 'search' ? 'search' : 'trending';
    const q = String(req.query.q ?? '').trim().slice(0, 80);

    const provider = env.GIPHY_API_KEY ? 'giphy' : env.TENOR_API_KEY ? 'tenor' : null;
    if (!provider) {
      ok(res, {
        configured: false,
        provider: null,
        items: [],
        message: 'Configure GIPHY_API_KEY or TENOR_API_KEY in .env to enable live GIF search.',
      });
      return;
    }

    const cacheKey = CacheKeys.gif(provider, kind, q);
    const cached = cache.get<{ configured: boolean; provider: string; items: any[] }>(cacheKey);
    if (cached) {
      ok(res, cached);
      return;
    }

    try {
      if (provider === 'giphy') {
        const endpoint =
          kind === 'search' && q
            ? `https://api.giphy.com/v1/gifs/search?api_key=${env.GIPHY_API_KEY}&q=${encodeURIComponent(q)}&limit=24&rating=pg-13`
            : `https://api.giphy.com/v1/gifs/trending?api_key=${env.GIPHY_API_KEY}&limit=24&rating=pg-13`;
        const resp = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
        if (!resp.ok) {
          ok(res, { items: [], configured: true, provider, error: 'GIF provider temporarily unavailable.' });
          return;
        }
        const json = (await resp.json()) as any;
        const payload = {
          configured: true,
          provider: 'giphy',
          items: (json.data ?? []).map((g: any) => ({
            id: String(g.id),
            title: g.title || 'GIF',
            url: g.images?.fixed_height?.url || g.images?.original?.url,
            previewUrl: g.images?.fixed_height_small?.url || g.images?.fixed_height?.url,
          })),
        };
        cache.set(cacheKey, payload, kind === 'trending' ? 5 * 60_000 : 2 * 60_000);
        ok(res, payload);
        return;
      }

      const endpoint =
        kind === 'search' && q
          ? `https://tenor.googleapis.com/v2/search?q=${encodeURIComponent(q)}&key=${env.TENOR_API_KEY}&limit=24`
          : `https://tenor.googleapis.com/v2/featured?key=${env.TENOR_API_KEY}&limit=24`;
      const resp = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
      if (!resp.ok) {
        ok(res, { items: [], configured: true, provider, error: 'GIF provider temporarily unavailable.' });
        return;
      }
      const json = (await resp.json()) as any;
      const payload = {
        configured: true,
        provider: 'tenor',
        items: (json.results ?? []).map((g: any) => ({
          id: String(g.id),
          title: g.content_description || 'GIF',
          url: g.media_formats?.gif?.url,
          previewUrl: g.media_formats?.tinygif?.url || g.media_formats?.gif?.url,
        })),
      };
      cache.set(cacheKey, payload, kind === 'trending' ? 5 * 60_000 : 2 * 60_000);
      ok(res, payload);
    } catch {
      ok(res, { items: [], configured: true, provider, error: 'Could not reach GIF provider. Check your network.' });
    }
  })
);

// ============================================
// MUSIC PLAYLISTS & SHARED MUSIC
// ============================================

socialRouter.get(
  '/music/playlists',
  asyncHandler(async (req, res) => {
    const playlists = await prisma.playlist.findMany({
      where: { userId: req.authUser!.id },
      include: { tracks: { orderBy: { position: 'asc' } } },
      orderBy: { updatedAt: 'desc' },
    });
    ok(res, playlists);
  })
);

socialRouter.post(
  '/music/playlists',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(1).max(100),
        description: z.string().trim().max(300).optional(),
        coverUrl: z.string().max(500).optional(),
      })
      .parse(req.body);
    const playlist = await prisma.playlist.create({
      data: { userId: req.authUser!.id, ...input },
      include: { tracks: true },
    });
    ok(res, playlist, 201);
  })
);

socialRouter.delete(
  '/music/playlists/:id',
  asyncHandler(async (req, res) => {
    await prisma.playlist.deleteMany({ where: { id: String(req.params.id), userId: req.authUser!.id } });
    ok(res, { deleted: true });
  })
);

socialRouter.post(
  '/music/playlists/:id/tracks',
  asyncHandler(async (req, res) => {
    const playlistId = String(req.params.id);
    const playlist = await prisma.playlist.findFirst({ where: { id: playlistId, userId: req.authUser!.id } });
    if (!playlist) throw new AppError(404, 'NOT_FOUND', 'Playlist not found.');
    const input = z
      .object({
        title: z.string().trim().min(1).max(160),
        artist: z.string().trim().max(120).default('Unknown Artist'),
        album: z.string().trim().max(120).optional(),
        url: z.string().min(1).max(700),
        coverUrl: z.string().max(600).optional(),
        duration: z.number().optional(),
        source: z.enum(['UPLOAD', 'LINK', 'PREVIEW']).default('UPLOAD'),
      })
      .parse(req.body);

    const count = await prisma.playlistTrack.count({ where: { playlistId } });
    const track = await prisma.playlistTrack.create({
      data: { playlistId, ...input, position: count },
    });
    await prisma.playlist.update({ where: { id: playlistId }, data: { updatedAt: new Date() } });
    ok(res, track, 201);
  })
);

socialRouter.delete(
  '/music/tracks/:id',
  asyncHandler(async (req, res) => {
    const track = await prisma.playlistTrack.findUnique({
      where: { id: String(req.params.id) },
      include: { playlist: { select: { userId: true } } },
    });
    if (!track || track.playlist.userId !== req.authUser!.id) {
      throw new AppError(404, 'NOT_FOUND', 'Track not found.');
    }
    await prisma.playlistTrack.delete({ where: { id: track.id } });
    ok(res, { deleted: true });
  })
);

socialRouter.get(
  '/music/recent',
  asyncHandler(async (req, res) => {
    const items = await prisma.sharedMusic.findMany({
      where: { userId: req.authUser!.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    ok(res, items);
  })
);

socialRouter.post(
  '/music/share',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        conversationId: z.string().uuid().optional(),
        title: z.string().trim().min(1).max(160),
        artist: z.string().trim().max(120).default('Unknown Artist'),
        album: z.string().trim().max(120).optional(),
        url: z.string().min(1).max(700),
        coverUrl: z.string().max(600).optional(),
        duration: z.number().optional(),
        source: z.enum(['UPLOAD', 'LINK', 'PREVIEW']).default('LINK'),
      })
      .parse(req.body);
    const shared = await prisma.sharedMusic.create({
      data: { userId: req.authUser!.id, ...input },
    });
    ok(res, shared, 201);
  })
);

// ============================================
// CALL HISTORY & ICE CONFIG
// ============================================

socialRouter.get(
  '/calls/config',
  (_req, res) => {
    const iceServers: RTCIceServer[] = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];
    if (env.TURN_SERVER_URL) {
      iceServers.push({
        urls: env.TURN_SERVER_URL,
        ...(env.TURN_USERNAME ? { username: env.TURN_USERNAME } : {}),
        ...(env.TURN_PASSWORD ? { credential: env.TURN_PASSWORD } : {}),
      });
    }
    ok(res, {
      iceServers,
      livekitConfigured: Boolean(env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET),
      livekitUrl: env.LIVEKIT_URL || null,
    });
  }
);

socialRouter.get(
  '/calls',
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    const conversationId = typeof req.query.conversationId === 'string' && req.query.conversationId.trim()
      ? req.query.conversationId.trim()
      : undefined;
    const calls = await prisma.call.findMany({
      where: {
        ...(conversationId ? { conversationId } : {}),
        OR: [
          { callerId: userId },
          { receiverId: userId },
          { participants: { some: { userId } } },
        ],
      },
      include: {
        caller: { select: { id: true, displayName: true, username: true, avatar: true } },
        receiver: { select: { id: true, displayName: true, username: true, avatar: true } },
        group: { select: { id: true, name: true, avatar: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const normalized = calls.map((c) => {
      let duration = c.duration;
      if (duration == null && c.startedAt && c.endedAt) {
        duration = Math.max(0, Math.round((c.endedAt.getTime() - c.startedAt.getTime()) / 1000));
      }
      return { ...c, duration };
    });

    ok(res, normalized);
  })
);

// ============================================
// NOTIFICATIONS & WEB PUSH
// ============================================

socialRouter.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    ok(res, await notificationService.list(req.authUser!.id));
  })
);

socialRouter.post(
  '/notifications/read',
  asyncHandler(async (req, res) => {
    const { id } = z.object({ id: z.string().uuid().optional() }).parse(req.body ?? {});
    ok(res, await notificationService.markRead(req.authUser!.id, id));
  })
);

socialRouter.get('/push/config', (_req, res) => {
  ok(res, { publicKey: pushConfigured ? env.VAPID_PUBLIC_KEY : null });
});

socialRouter.post(
  '/push/subscribe',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        endpoint: z.string().url().refine(isPushEndpoint, 'Unsupported push service.'),
        keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
      })
      .parse(req.body);
    await prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: {
        userId: req.authUser!.id,
        endpoint: input.endpoint,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
      },
      update: {
        userId: req.authUser!.id,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
      },
    });
    ok(res, { subscribed: true });
  })
);

socialRouter.delete('/push/subscribe', asyncHandler(async (req, res) => {
  const { endpoint } = z.object({ endpoint: z.string().url() }).parse(req.body);
  await prisma.pushSubscription.deleteMany({ where: { userId: req.authUser!.id, endpoint } });
  ok(res, { unsubscribed: true });
}));
