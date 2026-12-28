import type { MemberRole } from '@prisma/client';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { inviteToken } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { groupService } from './group.service.js';

async function assertCommunityRole(communityId: string, userId: string, roles: MemberRole[]) {
  const member = await prisma.communityMember.findUnique({
    where: { communityId_userId: { communityId, userId } },
  });
  if (!member || member.status !== 'ACTIVE' || !roles.includes(member.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission for this community action.');
  }
  return member;
}

export const communityService = {
  async list(userId: string, q?: string) {
    const query = q?.trim() ?? '';
    const communities = await prisma.community.findMany({
      where: {
        deletedAt: null,
        OR: [
          { members: { some: { userId, status: { in: ['ACTIVE', 'PENDING'] } } } },
          ...(query
            ? [
                {
                  isPublic: true,
                  OR: [
                    { name: { contains: query, mode: 'insensitive' as const } },
                    { description: { contains: query, mode: 'insensitive' as const } },
                    { category: { contains: query, mode: 'insensitive' as const } },
                  ],
                },
              ]
            : [{ isPublic: true }]),
        ],
        ...(query
          ? {
              AND: [
                {
                  OR: [
                    { name: { contains: query, mode: 'insensitive' as const } },
                    { description: { contains: query, mode: 'insensitive' as const } },
                    { category: { contains: query, mode: 'insensitive' as const } },
                  ],
                },
              ],
            }
          : {}),
      },
      include: {
        members: { where: { userId }, select: { role: true, status: true } },
        _count: {
          select: {
            members: { where: { status: 'ACTIVE' } },
            groups: { where: { deletedAt: null } },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });

    return communities.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      avatar: c.avatar,
      category: c.category,
      isPublic: c.isPublic,
      requireApproval: c.requireApproval,
      createdById: c.createdById,
      createdAt: c.createdAt,
      memberCount: c._count.members,
      groupCount: c._count.groups,
      myRole: c.members[0]?.role ?? null,
      myStatus: c.members[0]?.status ?? null,
    }));
  },

  async create(
    creatorId: string,
    input: {
      name: string;
      description?: string;
      avatar?: string | null;
      category?: string;
      isPublic?: boolean;
      requireApproval?: boolean;
    }
  ) {
    const community = await prisma.community.create({
      data: {
        name: input.name.trim(),
        description: input.description?.trim() ?? '',
        avatar: input.avatar ?? null,
        category: input.category?.trim() || 'General',
        isPublic: input.isPublic ?? true,
        requireApproval: Boolean(input.requireApproval),
        createdById: creatorId,
        members: {
          create: { userId: creatorId, role: 'OWNER', status: 'ACTIVE' },
        },
      },
    });
    return this.getById(community.id, creatorId);
  },

  async getById(communityId: string, userId: string) {
    const community = await prisma.community.findUnique({
      where: { id: communityId },
      include: {
        members: {
          where: { status: { in: ['ACTIVE', 'PENDING'] } },
          include: {
            user: {
              select: { id: true, displayName: true, username: true, avatar: true, status: true },
            },
          },
          orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
        },
        groups: {
          where: { deletedAt: null },
          include: {
            conversation: { select: { id: true } },
            _count: { select: { members: { where: { status: 'ACTIVE' } } } },
          },
          orderBy: { createdAt: 'desc' },
        },
        invitations: {
          where: { isRevoked: false },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });
    if (!community || community.deletedAt) {
      throw new AppError(404, 'NOT_FOUND', 'Community not found.');
    }
    const mine = community.members.find((m) => m.userId === userId);
    const isAdmin = mine?.role === 'OWNER' || mine?.role === 'ADMIN';
    if (!community.isPublic && mine?.status !== 'ACTIVE') {
      throw new AppError(403, 'FORBIDDEN', 'This community is private.');
    }
    return {
      ...community,
      myRole: mine?.role ?? null,
      myStatus: mine?.status ?? null,
      invitations: isAdmin
        ? community.invitations.map((inv) => ({
            ...inv,
            url: `${env.PUBLIC_APP_URL}/community/${inv.token}`,
          }))
        : [],
    };
  },

  async update(
    communityId: string,
    actorId: string,
    input: {
      name?: string;
      description?: string;
      avatar?: string | null;
      category?: string;
      isPublic?: boolean;
      requireApproval?: boolean;
    }
  ) {
    await assertCommunityRole(communityId, actorId, ['OWNER', 'ADMIN']);
    await prisma.community.update({
      where: { id: communityId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.avatar !== undefined ? { avatar: input.avatar } : {}),
        ...(input.category !== undefined ? { category: input.category.trim() } : {}),
        ...(input.isPublic !== undefined ? { isPublic: input.isPublic } : {}),
        ...(input.requireApproval !== undefined ? { requireApproval: input.requireApproval } : {}),
      },
    });
    return this.getById(communityId, actorId);
  },

  async delete(communityId: string, actorId: string) {
    await assertCommunityRole(communityId, actorId, ['OWNER']);
    await prisma.community.update({
      where: { id: communityId },
      data: { deletedAt: new Date() },
    });
    return { deleted: true };
  },

  async join(communityId: string, userId: string) {
    const community = await prisma.community.findUnique({ where: { id: communityId } });
    if (!community || community.deletedAt) throw new AppError(404, 'NOT_FOUND', 'Community not found.');
    const existing = await prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId } },
    });
    if (existing?.status === 'ACTIVE') return { status: 'ACTIVE', alreadyMember: true };
    const status = !community.isPublic || community.requireApproval ? 'PENDING' : 'ACTIVE';
    await prisma.communityMember.upsert({
      where: { communityId_userId: { communityId, userId } },
      create: { communityId, userId, role: 'MEMBER', status },
      update: { status },
    });
    return { status, alreadyMember: false };
  },

  async leave(communityId: string, userId: string) {
    const mine = await prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId } },
    });
    if (!mine) return { left: true };
    if (mine.role === 'OWNER') {
      throw new AppError(400, 'OWNER_CANNOT_LEAVE', 'Transfer ownership or delete the community instead.');
    }
    await prisma.communityMember.update({
      where: { communityId_userId: { communityId, userId } },
      data: { status: 'REMOVED' },
    });
    return { left: true };
  },

  async manageMember(communityId: string, actorId: string, targetUserId: string, action: 'promote' | 'demote' | 'remove' | 'approve' | 'reject') {
    await assertCommunityRole(communityId, actorId, ['OWNER', 'ADMIN']);
    const target = await prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId: targetUserId } },
    });
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Member not found.');
    if (target.role === 'OWNER') throw new AppError(403, 'FORBIDDEN', 'Cannot modify community owner.');

    if (action === 'promote') {
      await prisma.communityMember.update({ where: { id: target.id }, data: { role: 'ADMIN' } });
    } else if (action === 'demote') {
      await prisma.communityMember.update({ where: { id: target.id }, data: { role: 'MEMBER' } });
    } else if (action === 'approve') {
      await prisma.communityMember.update({ where: { id: target.id }, data: { status: 'ACTIVE' } });
    } else {
      await prisma.communityMember.update({ where: { id: target.id }, data: { status: 'REMOVED' } });
    }
    return this.getById(communityId, actorId);
  },

  async createGroupInCommunity(
    communityId: string,
    actorId: string,
    input: { name: string; description?: string; isPublic?: boolean }
  ) {
    await assertCommunityRole(communityId, actorId, ['OWNER', 'ADMIN']);
    const group = await groupService.create(actorId, {
      name: input.name,
      description: input.description,
      isPublic: input.isPublic ?? true,
    });
    await prisma.group.update({
      where: { id: group.id },
      data: { communityId },
    });
    return group;
  },

  async createInvitation(communityId: string, actorId: string, opts: { expiresInHours?: number; maxUses?: number } = {}) {
    await assertCommunityRole(communityId, actorId, ['OWNER', 'ADMIN']);
    const inv = await prisma.communityInvitation.create({
      data: {
        communityId,
        token: inviteToken(18),
        createdById: actorId,
        expiresAt: opts.expiresInHours ? new Date(Date.now() + opts.expiresInHours * 3600_000) : null,
        maxUses: opts.maxUses ?? null,
      },
    });
    return { ...inv, url: `${env.PUBLIC_APP_URL}/community/${inv.token}` };
  },

  async joinByInvitation(token: string, userId: string) {
    const inv = await prisma.communityInvitation.findUnique({
      where: { token },
      include: { community: true },
    });
    if (!inv || inv.isRevoked || inv.community.deletedAt) {
      throw new AppError(404, 'INVITE_INVALID', 'Community invite link is invalid or revoked.');
    }
    if (inv.expiresAt && inv.expiresAt < new Date()) {
      throw new AppError(410, 'INVITE_EXPIRED', 'Community invite link has expired.');
    }
    if (inv.maxUses && inv.useCount >= inv.maxUses) {
      throw new AppError(410, 'INVITE_EXHAUSTED', 'Invite link has reached maximum uses.');
    }
    const status = !inv.community.isPublic && inv.community.requireApproval ? 'PENDING' : 'ACTIVE';
    await prisma.$transaction([
      prisma.communityMember.upsert({
        where: { communityId_userId: { communityId: inv.communityId, userId } },
        create: { communityId: inv.communityId, userId, role: 'MEMBER', status },
        update: { status },
      }),
      prisma.communityInvitation.update({
        where: { id: inv.id },
        data: { useCount: { increment: 1 } },
      }),
    ]);
    return { communityId: inv.communityId, status };
  },

  async previewInvitation(token: string) {
    const inv = await prisma.communityInvitation.findUnique({
      where: { token },
      include: {
        community: {
          select: {
            id: true,
            name: true,
            description: true,
            avatar: true,
            category: true,
            isPublic: true,
            requireApproval: true,
            deletedAt: true,
            _count: { select: { members: { where: { status: 'ACTIVE' } }, groups: { where: { deletedAt: null } } } },
          },
        },
      },
    });
    if (!inv || inv.isRevoked || inv.community.deletedAt) {
      throw new AppError(404, 'INVITE_INVALID', 'Community invite link is invalid or revoked.');
    }
    return { token: inv.token, community: inv.community };
  },
};
