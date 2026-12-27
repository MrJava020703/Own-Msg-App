import type { MemberRole } from '@prisma/client';
import { prisma } from '../config/database.js';
import { inviteToken } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { env } from '../config/env.js';

async function assertGroupRole(groupId: string, userId: string, roles: MemberRole[]) {
  const member = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId } },
  });
  if (!member || member.status !== 'ACTIVE' || !roles.includes(member.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission for this group action.');
  }
  return member;
}

export const groupService = {
  async create(
    creatorId: string,
    input: {
      name: string;
      description?: string;
      avatar?: string | null;
      isPublic?: boolean;
      requireApproval?: boolean;
      onlyAdminsMessage?: boolean;
      memberIds?: string[];
    }
  ) {
    const uniqueMembers = Array.from(new Set((input.memberIds ?? []).filter((id) => id !== creatorId)));

    const result = await prisma.$transaction(async (tx) => {
      const group = await tx.group.create({
        data: {
          name: input.name.trim(),
          description: input.description?.trim() ?? '',
          avatar: input.avatar ?? null,
          isPublic: Boolean(input.isPublic),
          requireApproval: Boolean(input.requireApproval),
          onlyAdminsMessage: Boolean(input.onlyAdminsMessage),
          createdById: creatorId,
          members: {
            create: [
              { userId: creatorId, role: 'OWNER', status: 'ACTIVE' },
              ...uniqueMembers.map((uid) => ({ userId: uid, role: 'MEMBER' as MemberRole, status: 'ACTIVE' as const })),
            ],
          },
        },
      });

      const conversation = await tx.conversation.create({
        data: {
          type: 'GROUP',
          groupId: group.id,
          participants: {
            create: [
              { userId: creatorId, role: 'OWNER' },
              ...uniqueMembers.map((uid) => ({ userId: uid, role: 'MEMBER' as MemberRole })),
            ],
          },
        },
      });

      await tx.message.create({
        data: {
          conversationId: conversation.id,
          senderId: creatorId,
          type: 'SYSTEM',
          content: `created the group "${group.name}"`,
        },
      });

      return { group, conversation };
    });

    return this.getById(result.group.id, creatorId);
  },

  async getById(groupId: string, userId: string) {
    const group = await prisma.group.findUnique({
      where: { id: groupId },
      include: {
        conversation: { select: { id: true, pinnedMessageId: true } },
        members: {
          where: { status: { in: ['ACTIVE', 'PENDING'] } },
          include: {
            user: {
              select: { id: true, displayName: true, username: true, avatar: true, status: true, lastSeen: true },
            },
          },
          orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
        },
        invitations: {
          where: { isRevoked: false },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });
    if (!group || group.deletedAt) throw new AppError(404, 'NOT_FOUND', 'Group not found.');

    const isMember = group.members.some((m) => m.userId === userId && m.status === 'ACTIVE');
    if (!isMember && !group.isPublic) {
      throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group.');
    }

    const myMembership = group.members.find((m) => m.userId === userId);
    const isAdmin = myMembership?.role === 'OWNER' || myMembership?.role === 'ADMIN';

    return {
      ...group,
      myRole: myMembership?.role ?? null,
      invitations: isAdmin
        ? group.invitations.map((inv) => ({
            ...inv,
            url: `${env.PUBLIC_APP_URL}/invite/${inv.token}`,
          }))
        : [],
    };
  },

  async update(
    groupId: string,
    userId: string,
    input: {
      name?: string;
      description?: string;
      avatar?: string | null;
      isPublic?: boolean;
      requireApproval?: boolean;
      onlyAdminsMessage?: boolean;
    }
  ) {
    await assertGroupRole(groupId, userId, ['OWNER', 'ADMIN']);
    await prisma.group.update({
      where: { id: groupId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.avatar !== undefined ? { avatar: input.avatar } : {}),
        ...(input.isPublic !== undefined ? { isPublic: input.isPublic } : {}),
        ...(input.requireApproval !== undefined ? { requireApproval: input.requireApproval } : {}),
        ...(input.onlyAdminsMessage !== undefined ? { onlyAdminsMessage: input.onlyAdminsMessage } : {}),
      },
    });
    return this.getById(groupId, userId);
  },

  async addMembers(groupId: string, actorId: string, userIds: string[]) {
    await assertGroupRole(groupId, actorId, ['OWNER', 'ADMIN']);
    const conv = await prisma.conversation.findUniqueOrThrow({ where: { groupId } });
    const unique = Array.from(new Set(userIds));
    const added: string[] = [];

    for (const uid of unique) {
      const target = await prisma.user.findUnique({ where: { id: uid }, select: { id: true, displayName: true } });
      if (!target) continue;

      await prisma.$transaction([
        prisma.groupMember.upsert({
          where: { groupId_userId: { groupId, userId: uid } },
          create: { groupId, userId: uid, role: 'MEMBER', status: 'ACTIVE' },
          update: { status: 'ACTIVE' },
        }),
        prisma.conversationParticipant.upsert({
          where: { conversationId_userId: { conversationId: conv.id, userId: uid } },
          create: { conversationId: conv.id, userId: uid, role: 'MEMBER' },
          update: {},
        }),
        prisma.message.create({
          data: {
            conversationId: conv.id,
            senderId: actorId,
            type: 'SYSTEM',
            content: `added ${target.displayName} to the group`,
          },
        }),
      ]);
      added.push(uid);
    }

    return { groupId, conversationId: conv.id, added };
  },

  async removeMember(groupId: string, actorId: string, targetUserId: string) {
    const conv = await prisma.conversation.findUniqueOrThrow({ where: { groupId } });
    const targetMember = await prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: targetUserId } },
      include: { user: { select: { displayName: true } } },
    });
    if (!targetMember) throw new AppError(404, 'NOT_FOUND', 'Member not found.');

    const isSelfLeave = actorId === targetUserId;
    if (!isSelfLeave) {
      await assertGroupRole(groupId, actorId, ['OWNER', 'ADMIN']);
      if (targetMember.role === 'OWNER') {
        throw new AppError(403, 'FORBIDDEN', 'Group owner cannot be removed.');
      }
    }

    await prisma.$transaction([
      prisma.groupMember.update({
        where: { groupId_userId: { groupId, userId: targetUserId } },
        data: { status: 'REMOVED' },
      }),
      prisma.conversationParticipant.deleteMany({
        where: { conversationId: conv.id, userId: targetUserId },
      }),
      prisma.message.create({
        data: {
          conversationId: conv.id,
          senderId: actorId,
          type: 'SYSTEM',
          content: isSelfLeave ? 'left the group' : `removed ${targetMember.user.displayName}`,
        },
      }),
    ]);

    return { groupId, conversationId: conv.id, removedUserId: targetUserId };
  },

  async setMemberRole(groupId: string, actorId: string, targetUserId: string, role: 'ADMIN' | 'MEMBER') {
    await assertGroupRole(groupId, actorId, ['OWNER', 'ADMIN']);
    const conv = await prisma.conversation.findUniqueOrThrow({ where: { groupId } });
    const target = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId: targetUserId } } });
    if (!target || target.status !== 'ACTIVE') throw new AppError(404, 'NOT_FOUND', 'Member not found.');
    if (target.role === 'OWNER') throw new AppError(403, 'FORBIDDEN', 'Cannot change owner role.');

    await prisma.$transaction([
      prisma.groupMember.update({
        where: { groupId_userId: { groupId, userId: targetUserId } },
        data: { role },
      }),
      prisma.conversationParticipant.update({
        where: { conversationId_userId: { conversationId: conv.id, userId: targetUserId } },
        data: { role },
      }),
    ]);
    return { groupId, userId: targetUserId, role };
  },

  async approveMember(groupId: string, actorId: string, targetUserId: string, approve: boolean) {
    await assertGroupRole(groupId, actorId, ['OWNER', 'ADMIN']);
    const conv = await prisma.conversation.findUniqueOrThrow({ where: { groupId } });
    if (approve) {
      await prisma.$transaction([
        prisma.groupMember.update({
          where: { groupId_userId: { groupId, userId: targetUserId } },
          data: { status: 'ACTIVE' },
        }),
        prisma.conversationParticipant.upsert({
          where: { conversationId_userId: { conversationId: conv.id, userId: targetUserId } },
          create: { conversationId: conv.id, userId: targetUserId, role: 'MEMBER' },
          update: {},
        }),
      ]);
    } else {
      await prisma.groupMember.update({
        where: { groupId_userId: { groupId, userId: targetUserId } },
        data: { status: 'REMOVED' },
      });
    }
    return { groupId, conversationId: conv.id, userId: targetUserId, approved: approve };
  },

  async deleteGroup(groupId: string, actorId: string) {
    await assertGroupRole(groupId, actorId, ['OWNER']);
    await prisma.$transaction([
      prisma.group.update({ where: { id: groupId }, data: { deletedAt: new Date() } }),
      prisma.conversation.updateMany({ where: { groupId }, data: { deletedAt: new Date() } }),
    ]);
    return { deleted: true };
  },

  async createInvitation(
    groupId: string,
    actorId: string,
    opts: { expiresInHours?: number; maxUses?: number } = {}
  ) {
    await assertGroupRole(groupId, actorId, ['OWNER', 'ADMIN']);
    const token = inviteToken(18);
    const inv = await prisma.groupInvitation.create({
      data: {
        groupId,
        token,
        createdById: actorId,
        expiresAt: opts.expiresInHours ? new Date(Date.now() + opts.expiresInHours * 60 * 60 * 1000) : null,
        maxUses: opts.maxUses ?? null,
      },
    });
    return {
      ...inv,
      url: `${env.PUBLIC_APP_URL}/invite/${inv.token}`,
    };
  },

  async revokeInvitation(groupId: string, invitationId: string, actorId: string) {
    await assertGroupRole(groupId, actorId, ['OWNER', 'ADMIN']);
    await prisma.groupInvitation.updateMany({
      where: { id: invitationId, groupId },
      data: { isRevoked: true },
    });
    return { revoked: true };
  },

  async previewInvitation(token: string) {
    const inv = await prisma.groupInvitation.findUnique({
      where: { token },
      include: {
        group: {
          select: {
            id: true,
            name: true,
            description: true,
            avatar: true,
            isPublic: true,
            requireApproval: true,
            deletedAt: true,
            _count: { select: { members: { where: { status: 'ACTIVE' } } } },
          },
        },
      },
    });
    if (!inv || inv.isRevoked || inv.group.deletedAt) {
      throw new AppError(404, 'INVITE_INVALID', 'This invitation link is invalid or has been revoked.');
    }
    if (inv.expiresAt && inv.expiresAt < new Date()) {
      throw new AppError(410, 'INVITE_EXPIRED', 'This invitation link has expired.');
    }
    if (inv.maxUses && inv.useCount >= inv.maxUses) {
      throw new AppError(410, 'INVITE_EXHAUSTED', 'This invitation link has reached its maximum uses.');
    }
    return {
      token: inv.token,
      expiresAt: inv.expiresAt,
      group: inv.group,
    };
  },

  async joinByInvitation(token: string, userId: string) {
    const inv = await prisma.groupInvitation.findUnique({
      where: { token },
      include: { group: { include: { conversation: true } } },
    });
    if (!inv || inv.isRevoked || inv.group.deletedAt || !inv.group.conversation) {
      throw new AppError(404, 'INVITE_INVALID', 'This invitation link is invalid or has been revoked.');
    }
    if (inv.expiresAt && inv.expiresAt < new Date()) {
      throw new AppError(410, 'INVITE_EXPIRED', 'This invitation link has expired.');
    }
    if (inv.maxUses && inv.useCount >= inv.maxUses) {
      throw new AppError(410, 'INVITE_EXHAUSTED', 'This invitation link has reached its maximum uses.');
    }

    const existing = await prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId: inv.groupId, userId } },
    });
    if (existing?.status === 'ACTIVE') {
      return {
        status: 'ACTIVE',
        groupId: inv.groupId,
        conversationId: inv.group.conversation.id,
        alreadyMember: true,
      };
    }

    const needsApproval = !inv.group.isPublic && inv.group.requireApproval;
    const targetStatus = needsApproval ? 'PENDING' : 'ACTIVE';

    await prisma.$transaction(async (tx) => {
      await tx.groupMember.upsert({
        where: { groupId_userId: { groupId: inv.groupId, userId } },
        create: { groupId: inv.groupId, userId, role: 'MEMBER', status: targetStatus },
        update: { status: targetStatus },
      });

      await tx.groupInvitation.update({
        where: { id: inv.id },
        data: { useCount: { increment: 1 } },
      });

      if (!needsApproval) {
        await tx.conversationParticipant.upsert({
          where: { conversationId_userId: { conversationId: inv.group.conversation!.id, userId } },
          create: { conversationId: inv.group.conversation!.id, userId, role: 'MEMBER' },
          update: {},
        });
        await tx.message.create({
          data: {
            conversationId: inv.group.conversation!.id,
            senderId: userId,
            type: 'SYSTEM',
            content: 'joined via invitation link',
          },
        });
      }
    });

    return {
      status: targetStatus,
      groupId: inv.groupId,
      conversationId: inv.group.conversation.id,
      alreadyMember: false,
    };
  },
};
