import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { communityService } from '../services/community.service.js';
import { asyncHandler, ok } from '../utils/errors.js';

export const communityRouter = Router();

// Public preview for invite link
communityRouter.get(
  '/invite/:token/preview',
  asyncHandler(async (req, res) => {
    ok(res, await communityService.previewInvitation(String(req.params.token)));
  })
);

communityRouter.use(requireAuth);

communityRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    ok(res, await communityService.list(req.authUser!.id, q));
  })
);

communityRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(100),
        description: z.string().trim().max(600).optional(),
        avatar: z.string().max(500).nullable().optional(),
        category: z.string().trim().max(60).optional(),
        isPublic: z.boolean().optional(),
        requireApproval: z.boolean().optional(),
      })
      .parse(req.body);
    ok(res, await communityService.create(req.authUser!.id, input), 201);
  })
);

communityRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    ok(res, await communityService.getById(String(req.params.id), req.authUser!.id));
  })
);

communityRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(100).optional(),
        description: z.string().trim().max(600).optional(),
        avatar: z.string().max(500).nullable().optional(),
        category: z.string().trim().max(60).optional(),
        isPublic: z.boolean().optional(),
        requireApproval: z.boolean().optional(),
      })
      .parse(req.body);
    ok(res, await communityService.update(String(req.params.id), req.authUser!.id, input));
  })
);

communityRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    ok(res, await communityService.delete(String(req.params.id), req.authUser!.id));
  })
);

communityRouter.post(
  '/:id/join',
  asyncHandler(async (req, res) => {
    ok(res, await communityService.join(String(req.params.id), req.authUser!.id));
  })
);

communityRouter.post(
  '/:id/leave',
  asyncHandler(async (req, res) => {
    ok(res, await communityService.leave(String(req.params.id), req.authUser!.id));
  })
);

communityRouter.post(
  '/:id/members/:userId',
  asyncHandler(async (req, res) => {
    const { action } = z.object({ action: z.enum(['promote', 'demote', 'remove', 'approve', 'reject']) }).parse(req.body);
    ok(res, await communityService.manageMember(String(req.params.id), req.authUser!.id, String(req.params.userId), action));
  })
);

communityRouter.post(
  '/:id/groups',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(100),
        description: z.string().trim().max(500).optional(),
        isPublic: z.boolean().optional(),
      })
      .parse(req.body);
    ok(res, await communityService.createGroupInCommunity(String(req.params.id), req.authUser!.id, input), 201);
  })
);

communityRouter.post(
  '/:id/invitations',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        expiresInHours: z.coerce.number().int().min(1).max(24 * 365).optional(),
        maxUses: z.coerce.number().int().min(1).max(10000).optional(),
      })
      .parse(req.body ?? {});
    ok(res, await communityService.createInvitation(String(req.params.id), req.authUser!.id, input), 201);
  })
);

communityRouter.post(
  '/join/:token',
  asyncHandler(async (req, res) => {
    ok(res, await communityService.joinByInvitation(String(req.params.token), req.authUser!.id));
  })
);
