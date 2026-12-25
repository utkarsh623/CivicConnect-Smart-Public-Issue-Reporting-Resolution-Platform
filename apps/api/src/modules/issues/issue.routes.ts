import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { RateLimitRequestHandler } from 'express-rate-limit';
import { z } from 'zod';
import {
  assignIssueSchema,
  communityVoteSchema,
  type CommunityVote,
  checkDuplicatesInputSchema,
  confirmIssueSchema,
  createCommentSchema,
  createIssueSchema,
  listIssuesQuerySchema,
  mapIssuesQuerySchema,
  nearbyIssuesQuerySchema,
  reopenIssueSchema,
  transitionIssueStatusSchema,
  type AssignIssueInput,
  type CheckDuplicatesInput,
  type ConfirmIssueInput,
  type CreateCommentInput,
  type CreateIssueInput,
  type ListIssuesQuery,
  type MapIssuesQuery,
  type NearbyIssuesQuery,
  type ReopenIssueInput,
  type TransitionIssueStatusInput,
} from '@civicconnect/shared';
import { unauthorized } from '../../lib/errors.js';
import type { MetricsBundle } from '../../lib/metrics.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { findDuplicateCandidates } from './duplicate.service.js';
import {
  createIssue,
  getIssueByIdOrPublicId,
  getMapIssues,
  getNearbyIssues,
  listPublicIssues,
} from './issue.service.js';
import { addIssueUpvote, removeIssueUpvote } from './upvote.service.js';
import { recordCommunityVote } from './community.service.js';
import type { NotificationDispatcher } from '../notifications/notification.service.js';
import {
  assignIssue,
  confirmIssueResolution,
  createIssueComment,
  listIssueComments,
  reopenIssueByReporter,
  transitionIssueStatus,
} from './workflow.service.js';

const issueIdParamSchema = z.object({
  id: z.string().trim().min(3).max(64),
});

export function createIssuesRouter(options: {
  requireAuth: RequestHandler;
  optionalAuth: RequestHandler;
  issueCreateLimiter: RateLimitRequestHandler;
  upvoteLimiter?: RateLimitRequestHandler | undefined;
  captchaMiddleware?: RequestHandler | undefined;
  notifier?: NotificationDispatcher | undefined;
  metrics?: MetricsBundle | undefined;
}): Router {
  const router = Router();

  router.get(
    '/',
    validateRequest({ query: listIssuesQuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: ListIssuesQuery }).query;
      const result = await listPublicIssues(query);
      res.status(200).json({ ok: true, ...result });
    },
  );

  const createIssueHandlers: RequestHandler[] = options.captchaMiddleware
    ? [
        options.requireAuth,
        options.issueCreateLimiter,
        requirePolicy('issue:create'),
        options.captchaMiddleware,
        validateRequest({ body: createIssueSchema }),
      ]
    : [
        options.requireAuth,
        options.issueCreateLimiter,
        requirePolicy('issue:create'),
        validateRequest({ body: createIssueSchema }),
      ];

  router.post('/', ...createIssueHandlers, async (req: Request, res: Response) => {
    if (!req.authUser) throw unauthorized();
    const body = (res.locals.validated as { body: CreateIssueInput }).body;
    const issue = await createIssue(req.authUser, body, req.ip ?? 'unknown', options.notifier);
    options.metrics?.issuesCreatedTotal.inc({
      category: issue.category,
      routing_status: issue.routingStatus,
    });
    res.status(201).json({ ok: true, issue });
  });

  router.get(
    '/map',
    validateRequest({ query: mapIssuesQuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: MapIssuesQuery }).query;
      const result = await getMapIssues(query);
      res.status(200).json(result);
    },
  );

  router.get(
    '/nearby',
    validateRequest({ query: nearbyIssuesQuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: NearbyIssuesQuery }).query;
      const result = await getNearbyIssues(query);
      res.status(200).json(result);
    },
  );

  router.post(
    '/check-duplicates',
    options.optionalAuth,
    validateRequest({ body: checkDuplicatesInputSchema }),
    async (_req: Request, res: Response) => {
      const body = (res.locals.validated as { body: CheckDuplicatesInput }).body;
      const candidates = await findDuplicateCandidates(body);
      res.status(200).json({ ok: true, candidates });
    },
  );

  router.get(
    '/:id',
    options.optionalAuth,
    validateRequest({ params: issueIdParamSchema }),
    async (req: Request, res: Response) => {
      const { id } = (res.locals.validated as { params: { id: string } }).params;
      const issue = await getIssueByIdOrPublicId(id, req.authUser ?? null);
      res.status(200).json({ ok: true, issue });
    },
  );

  router.patch(
    '/:id/status',
    options.requireAuth,
    validateRequest({ params: issueIdParamSchema, body: transitionIssueStatusSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { params, body } = res.locals.validated as {
        params: { id: string };
        body: TransitionIssueStatusInput;
      };
      const issue = await transitionIssueStatus(
        req.authUser,
        params.id,
        body,
        {
          ip: req.ip ?? 'unknown',
          userAgent: req.header('user-agent') ?? 'unknown',
        },
        options.notifier,
        options.metrics,
      );
      res.status(200).json({ ok: true, issue });
    },
  );

  router.patch(
    '/:id/assign',
    options.requireAuth,
    validateRequest({ params: issueIdParamSchema, body: assignIssueSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { params, body } = res.locals.validated as {
        params: { id: string };
        body: AssignIssueInput;
      };
      const issue = await assignIssue(
        req.authUser,
        params.id,
        body,
        {
          ip: req.ip ?? 'unknown',
          userAgent: req.header('user-agent') ?? 'unknown',
        },
        options.notifier,
        options.metrics,
      );
      res.status(200).json({ ok: true, issue });
    },
  );

  router.post(
    '/:id/confirm',
    options.requireAuth,
    validateRequest({ params: issueIdParamSchema, body: confirmIssueSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { params, body } = res.locals.validated as {
        params: { id: string };
        body: ConfirmIssueInput;
      };
      const issue = await confirmIssueResolution(
        req.authUser,
        params.id,
        body,
        {
          ip: req.ip ?? 'unknown',
          userAgent: req.header('user-agent') ?? 'unknown',
        },
        options.notifier,
        options.metrics,
      );
      res.status(200).json({ ok: true, issue });
    },
  );

  router.post(
    '/:id/reopen',
    options.requireAuth,
    validateRequest({ params: issueIdParamSchema, body: reopenIssueSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { params, body } = res.locals.validated as {
        params: { id: string };
        body: ReopenIssueInput;
      };
      const issue = await reopenIssueByReporter(
        req.authUser,
        params.id,
        body,
        {
          ip: req.ip ?? 'unknown',
          userAgent: req.header('user-agent') ?? 'unknown',
        },
        options.notifier,
        options.metrics,
      );
      res.status(200).json({ ok: true, issue });
    },
  );

  const upvoteMiddlewares: RequestHandler[] = options.upvoteLimiter
    ? [options.requireAuth, options.upvoteLimiter, requirePolicy('issue:upvote')]
    : [options.requireAuth, requirePolicy('issue:upvote')];

  router.put(
    '/:id/community-resolution',
    ...upvoteMiddlewares,
    validateRequest({ params: issueIdParamSchema, body: communityVoteSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { params, body } = res.locals.validated as {
        params: { id: string };
        body: { vote: CommunityVote };
      };
      await recordCommunityVote(req.authUser, params.id, body.vote);
      res.status(200).json({ ok: true });
    },
  );

  router.post(
    '/:id/upvote',
    ...upvoteMiddlewares,
    validateRequest({ params: issueIdParamSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { id } = (res.locals.validated as { params: { id: string } }).params;
      const result = await addIssueUpvote(req.authUser, id);
      res.status(200).json(result);
    },
  );

  router.delete(
    '/:id/upvote',
    ...upvoteMiddlewares,
    validateRequest({ params: issueIdParamSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { id } = (res.locals.validated as { params: { id: string } }).params;
      const result = await removeIssueUpvote(req.authUser, id);
      res.status(200).json(result);
    },
  );

  router.get(
    '/:id/comments',
    options.optionalAuth,
    validateRequest({ params: issueIdParamSchema }),
    async (req: Request, res: Response) => {
      const { id } = (res.locals.validated as { params: { id: string } }).params;
      const items = await listIssueComments(id, req.authUser ?? null);
      res.status(200).json({ ok: true, items });
    },
  );

  router.post(
    '/:id/comments',
    options.requireAuth,
    validateRequest({ params: issueIdParamSchema, body: createCommentSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { params, body } = res.locals.validated as {
        params: { id: string };
        body: CreateCommentInput;
      };
      const comment = await createIssueComment(req.authUser, params.id, body);
      res.status(201).json({ ok: true, comment });
    },
  );

  return router;
}
