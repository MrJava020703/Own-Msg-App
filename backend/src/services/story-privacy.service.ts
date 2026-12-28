import { prisma } from '../config/database.js';
import { getBlockedUserIds } from './privacy.service.js';
import { AppError } from '../utils/errors.js';

type StoryAccess = {
  id: string; userId: string; privacy: string; allowedUserIds: string[];
  hiddenUserIds: string[]; deletedAt: Date | null; expiresAt: Date;
};

function permits(story: StoryAccess, viewerId: string, blocked: Set<string>, contacts: Set<string>,
  settings: Map<string, { storyPrivacy: string; storyAllowedUserIds: string[]; storyHiddenUserIds: string[] }>): boolean {
  if (story.deletedAt || story.expiresAt <= new Date()) return false;
  if (story.userId === viewerId) return true;
  if (blocked.has(story.userId)) return false;
  if (!contacts.has(story.userId)) return false;
  const preference = settings.get(story.userId);
  const policy = preference?.storyPrivacy ?? 'CONTACTS';
  if (policy === 'SELECTED') {
    if (!preference?.storyAllowedUserIds.includes(viewerId)) return false;
  } else {
    if (policy === 'EXCLUDE' && preference?.storyHiddenUserIds.includes(viewerId)) return false;
  }
  // Preserve restrictions explicitly set on older individual stories.
  if (story.privacy === 'SELECTED' && !story.allowedUserIds.includes(viewerId)) return false;
  if (story.privacy === 'EXCLUDE' && story.hiddenUserIds.includes(viewerId)) return false;
  return true;
}

export async function visibleStories<T extends StoryAccess>(stories: T[], viewerId: string): Promise<T[]> {
  const authors = [...new Set(stories.map((s) => s.userId))];
  if (!authors.length) return [];
  const [blocked, chats, approved, preferences] = await Promise.all([
    getBlockedUserIds(viewerId),
    prisma.conversation.findMany({
      where: { type: 'PRIVATE', deletedAt: null, AND: [
        { participants: { some: { userId: viewerId } } },
        { participants: { some: { userId: { in: authors } } } },
      ] },
      select: {
        participants: { select: { userId: true } },
        messages: { where: { senderId: { in: authors }, deletedAt: null }, distinct: ['senderId'], select: { senderId: true } },
      },
    }),
    prisma.contact.findMany({ where: { userId: { in: authors }, contactUserId: viewerId }, select: { userId: true } }),
    prisma.userSettings.findMany({ where: { userId: { in: authors } },
      select: { userId: true, storyPrivacy: true, storyAllowedUserIds: true, storyHiddenUserIds: true } }),
  ]);
  const approvedIds = new Set(approved.map((c) => c.userId));
  const contactSet = new Set(chats.flatMap((c) => c.participants
    .filter((p) => approvedIds.has(p.userId) || c.messages.some((m) => m.senderId === p.userId))
    .map((p) => p.userId)));
  const settings = new Map(preferences.map((p) => [p.userId, p]));
  return stories.filter((s) => permits(s, viewerId, blocked, contactSet, settings));
}

export async function assertStoryVisible(story: StoryAccess | null, viewerId: string) {
  if (!story || !(await visibleStories([story], viewerId)).length) {
    throw new AppError(404, 'NOT_FOUND', 'Story not found.');
  }
}
