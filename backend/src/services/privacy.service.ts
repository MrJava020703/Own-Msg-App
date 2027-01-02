import { prisma } from '../config/database.js';
import type { PublicUser } from '../types/index.js';
import type { LastSeenPrivacy, UserStatus } from '@prisma/client';
import { cache, CacheKeys } from '../utils/cache.js';

/**
 * Checks whether a blocking relationship exists in either direction between two users.
 */
export async function isBlockedBetween(userA: string, userB: string): Promise<{ blockedByA: boolean; blockedByB: boolean; any: boolean }> {
  if (userA === userB) return { blockedByA: false, blockedByB: false, any: false };
  const rows = await prisma.blockedUser.findMany({
    where: {
      OR: [
        { blockerId: userA, blockedId: userB },
        { blockerId: userB, blockedId: userA },
      ],
    },
    select: { blockerId: true, blockedId: true },
  });
  const blockedByA = rows.some((r) => r.blockerId === userA && r.blockedId === userB);
  const blockedByB = rows.some((r) => r.blockerId === userB && r.blockedId === userA);
  return { blockedByA, blockedByB, any: blockedByA || blockedByB };
}

export async function getBlockedUserIds(userId: string): Promise<Set<string>> {
  const rows = await prisma.blockedUser.findMany({
    where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    select: { blockerId: true, blockedId: true },
  });
  const ids = new Set<string>();
  for (const r of rows) {
    ids.add(r.blockerId === userId ? r.blockedId : r.blockerId);
  }
  return ids;
}

export async function getContactUserIds(userId: string): Promise<Set<string>> {
  const rows = await prisma.contact.findMany({
    where: { userId },
    select: { contactUserId: true },
  });
  return new Set(rows.map((r) => r.contactUserId));
}

export function sanitizePresenceForViewer(
  target: {
    id: string;
    displayName: string;
    username: string | null;
    avatar: string | null;
    status: UserStatus;
    lastSeen: Date | null;
    profile?: { bio: string; statusMessage: string } | null;
    settings?: {
      showOnlineStatus: boolean;
      showLastSeen: LastSeenPrivacy;
    } | null;
  },
  viewerId: string,
  viewerIsInTargetContacts: boolean,
  isBlocked: boolean,
  viewerAllowsOnline = true
): PublicUser {
  if (target.id === viewerId) {
    return {
      id: target.id,
      displayName: target.displayName,
      username: target.username,
      avatar: target.avatar,
      bio: target.profile?.bio ?? '',
      statusMessage: target.profile?.statusMessage ?? '',
      status: target.status,
      lastSeen: target.lastSeen,
    };
  }

  if (isBlocked) {
    return {
      id: target.id,
      displayName: target.displayName,
      username: target.username,
      avatar: null,
      status: 'OFFLINE',
      lastSeen: null,
      isOnlineHidden: true,
    };
  }

  const showOnline = (target.settings?.showOnlineStatus ?? true) && viewerAllowsOnline;
  const lastSeenPrivacy = target.settings?.showLastSeen ?? 'EVERYONE';

  const canSeeLastSeen =
    showOnline &&
    (lastSeenPrivacy === 'EVERYONE' ||
      (lastSeenPrivacy === 'CONTACTS' && viewerIsInTargetContacts));

  return {
    id: target.id,
    displayName: target.displayName,
    username: target.username,
    avatar: target.avatar,
    bio: target.profile?.bio ?? '',
    statusMessage: target.profile?.statusMessage ?? '',
    status: showOnline ? target.status : 'OFFLINE',
    lastSeen: canSeeLastSeen ? target.lastSeen : null,
    isOnlineHidden: !showOnline,
  };
}

/**
 * Returns whether `viewerId` is allowed to see a specific user's online presence right now.
 */
export async function canViewerSeeOnlineStatus(targetId: string, viewerId: string): Promise<boolean> {
  if (targetId === viewerId) return true;
  const cachedShowOnline = cache.get<boolean>(CacheKeys.userSettings(targetId));
  const cachedViewerShowOnline = cache.get<boolean>(CacheKeys.userSettings(viewerId));
  const [block, targetAllowsOnline, viewerAllowsOnline] = await Promise.all([
    isBlockedBetween(targetId, viewerId),
    cachedShowOnline !== undefined
      ? Promise.resolve(cachedShowOnline)
      : prisma.userSettings
          .findUnique({ where: { userId: targetId }, select: { showOnlineStatus: true } })
          .then((s) => {
            const val = s?.showOnlineStatus ?? true;
            cache.set(CacheKeys.userSettings(targetId), val, 30_000);
            return val;
          }),
    cachedViewerShowOnline !== undefined
      ? Promise.resolve(cachedViewerShowOnline)
      : prisma.userSettings
          .findUnique({ where: { userId: viewerId }, select: { showOnlineStatus: true } })
          .then((s) => {
            const val = s?.showOnlineStatus ?? true;
            cache.set(CacheKeys.userSettings(viewerId), val, 30_000);
            return val;
          }),
  ]);
  if (block.any) return false;
  return targetAllowsOnline && viewerAllowsOnline;
}

export async function sanitizeUsersForViewer(
  targets: Parameters<typeof sanitizePresenceForViewer>[0][],
  viewerId: string
): Promise<PublicUser[]> {
  if (!targets.length) return [];
  const targetIds = targets.map((t) => t.id).filter((id) => id !== viewerId);
  const [blocks, reverseContacts, viewerSettings] = await Promise.all([
    prisma.blockedUser.findMany({
      where: {
        OR: [
          { blockerId: viewerId, blockedId: { in: targetIds } },
          { blockedId: viewerId, blockerId: { in: targetIds } },
        ],
      },
      select: { blockerId: true, blockedId: true },
    }),
    prisma.contact.findMany({
      where: { userId: { in: targetIds }, contactUserId: viewerId },
      select: { userId: true },
    }),
    prisma.userSettings.findUnique({ where: { userId: viewerId }, select: { showOnlineStatus: true } }),
  ]);
  const blockedSet = new Set(blocks.map((b) => (b.blockerId === viewerId ? b.blockedId : b.blockerId)));
  const inContactsSet = new Set(reverseContacts.map((c) => c.userId));

  return targets.map((t) =>
    sanitizePresenceForViewer(
      t,
      viewerId,
      inContactsSet.has(t.id),
      blockedSet.has(t.id),
      viewerSettings?.showOnlineStatus ?? true
    )
  );
}
