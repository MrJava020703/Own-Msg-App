import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  contact: { findMany: vi.fn() },
  userSettings: { findMany: vi.fn() },
  blockedUser: { findMany: vi.fn() },
}));
vi.mock('../config/database.js', () => ({ prisma: db }));
import { visibleStories } from '../services/story-privacy.service.js';

const story = {
  id: 'story', userId: 'author', privacy: 'CONTACTS', allowedUserIds: [],
  hiddenUserIds: [], deletedAt: null, expiresAt: new Date(Date.now() + 60_000),
};

beforeEach(() => {
  vi.resetAllMocks();
  db.contact.findMany.mockResolvedValue([]);
  db.userSettings.findMany.mockResolvedValue([]);
  db.blockedUser.findMany.mockResolvedValue([]);
});

describe('story visibility', () => {
  it('defaults to the author’s contacts and permits the author', async () => {
    expect(await visibleStories([story], 'stranger')).toEqual([]);
    expect(await visibleStories([story], 'author')).toEqual([story]);
    db.contact.findMany.mockResolvedValue([{ userId: 'author' }]);
    expect(await visibleStories([story], 'contact')).toEqual([story]);
    expect(db.contact.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: { in: ['author'] }, contactUserId: 'contact' },
    }));
  });

  it('enforces selected users, exclusions, blocks and expiration', async () => {
    db.userSettings.findMany.mockResolvedValue([{
      userId: 'author', storyPrivacy: 'SELECTED', storyAllowedUserIds: ['chosen'], storyHiddenUserIds: [],
    }]);
    expect(await visibleStories([story], 'chosen')).toEqual([story]);
    expect(await visibleStories([story], 'other')).toEqual([]);
    db.blockedUser.findMany.mockResolvedValue([{ blockerId: 'author', blockedId: 'chosen' }]);
    expect(await visibleStories([story], 'chosen')).toEqual([]);
    db.blockedUser.findMany.mockResolvedValue([]);
    db.contact.findMany.mockResolvedValue([{ userId: 'author' }]);
    db.userSettings.findMany.mockResolvedValue([{
      userId: 'author', storyPrivacy: 'EXCLUDE', storyAllowedUserIds: [], storyHiddenUserIds: ['hidden'],
    }]);
    expect(await visibleStories([story], 'hidden')).toEqual([]);
    expect(await visibleStories([{ ...story, expiresAt: new Date(0) }], 'contact')).toEqual([]);
  });
});
