import { z } from 'zod';
import { paginationQuerySchema } from './api.schema.js';

export const NOTIFICATION_EVENTS = [
  'issue.submitted',
  'issue.under_review',
  'issue.assigned',
  'issue.in_progress',
  'issue.resolved',
  'issue.closed',
  'issue.reopened',
  'issue.rejected',
  'issue.duplicate',
  'sla.at_risk',
  'sla.overdue',
] as const;

export const notificationEventSchema = z.enum(NOTIFICATION_EVENTS);
export type NotificationEvent = z.infer<typeof notificationEventSchema>;

export const SLA_STATES = ['ON_TRACK', 'AT_RISK', 'OVERDUE'] as const;
export const slaStateSchema = z.enum(SLA_STATES);
export type SlaState = z.infer<typeof slaStateSchema>;

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

export interface PublicNotification {
  id: string;
  issueId: string | null;
  issuePublicId: string | null;
  type: NotificationEvent;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  channels: {
    inApp: boolean;
    emailQueued: boolean;
  };
}

export interface NotificationsListResponse {
  ok: true;
  items: PublicNotification[];
  unreadCount: number;
  page: number;
  limit: number;
  total: number;
}
