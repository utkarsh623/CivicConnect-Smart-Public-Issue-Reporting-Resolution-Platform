import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import { logger } from '../lib/logger.js';
import type { Mailer } from '../lib/mailer.js';

export interface NotificationEmailJob {
  to: string;
  recipientName: string;
  title: string;
  body: string;
  issuePublicId?: string | null | undefined;
  appOrigin: string;
}

export interface EmailQueueStats {
  mode: 'bullmq' | 'memory';
  queued: number;
  sent: number;
  failed: number;
  retried: number;
}

export interface EmailQueueService {
  enqueue(job: NotificationEmailJob): Promise<void>;
  getStats(): EmailQueueStats;
  close(): Promise<void>;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderNotificationEmail(job: NotificationEmailJob): {
  subject: string;
  text: string;
  html: string;
} {
  const issueUrl = job.issuePublicId
    ? `${job.appOrigin.replace(/\/+$/, '')}/issues/${encodeURIComponent(job.issuePublicId)}`
    : job.appOrigin;
  const subject = job.issuePublicId ? `[${job.issuePublicId}] ${job.title}` : job.title;
  const disclosure =
    'CivicConnect is an independent civic-tech platform, not an official government service. Emergencies: call 112.';
  const unsubscribe =
    'To adjust non-essential email preferences, visit Account & Sessions in CivicConnect.';

  const text = [
    `Hello ${job.recipientName},`,
    '',
    job.body,
    '',
    `View details: ${issueUrl}`,
    '',
    `---`,
    disclosure,
    unsubscribe,
  ].join('\n');

  const html = [
    `<div style="font-family:sans-serif;line-height:1.5;color:#0f172a">`,
    `<p>Hello ${escapeHtml(job.recipientName)},</p>`,
    `<h2 style="font-size:16px;color:#0f766e">${escapeHtml(job.title)}</h2>`,
    `<p>${escapeHtml(job.body)}</p>`,
    `<p><a href="${escapeHtml(issueUrl)}" style="color:#0f766e;font-weight:bold">View details on CivicConnect</a></p>`,
    `<hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0"/>`,
    `<p style="font-size:11px;color:#64748b">${escapeHtml(disclosure)}<br/>${escapeHtml(unsubscribe)}</p>`,
    `</div>`,
  ].join('');

  return { subject, text, html };
}

export function createMemoryEmailQueue(
  mailer: Mailer,
  options: { maxAttempts?: number | undefined; baseDelayMs?: number | undefined } = {},
): EmailQueueService {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 15;
  const stats: EmailQueueStats = { mode: 'memory', queued: 0, sent: 0, failed: 0, retried: 0 };
  const pending = new Set<Promise<void>>();

  async function runWithRetry(job: NotificationEmailJob): Promise<void> {
    const rendered = renderNotificationEmail(job);
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await mailer.sendMail({
          to: job.to,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
        });
        stats.sent += 1;
        return;
      } catch (err) {
        if (attempt < maxAttempts) {
          stats.retried += 1;
          await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** (attempt - 1)));
        } else {
          stats.failed += 1;
          logger.warn(
            { err: err instanceof Error ? err.message : 'email failure', attempt },
            'Email delivery failed after retries',
          );
        }
      }
    }
  }

  return {
    enqueue(job) {
      stats.queued += 1;
      const task = runWithRetry(job);
      pending.add(task);
      void task.finally(() => {
        pending.delete(task);
      });
      return Promise.resolve();
    },
    getStats() {
      return { ...stats };
    },
    async close() {
      await Promise.allSettled(pending);
    },
  };
}

export function createBullMqEmailQueue(options: {
  connection: ConnectionOptions;
  mailer: Mailer;
  queueName?: string | undefined;
}): EmailQueueService {
  const queueName = options.queueName ?? 'civic-emails';
  const stats: EmailQueueStats = { mode: 'bullmq', queued: 0, sent: 0, failed: 0, retried: 0 };

  const queue = new Queue<NotificationEmailJob>(queueName, {
    connection: options.connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 500,
      removeOnFail: 1000,
    },
  });

  const worker = new Worker<NotificationEmailJob>(
    queueName,
    async (bullJob) => {
      const rendered = renderNotificationEmail(bullJob.data);
      await options.mailer.sendMail({
        to: bullJob.data.to,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });
    },
    { connection: options.connection, concurrency: 5 },
  );

  worker.on('completed', () => {
    stats.sent += 1;
  });
  worker.on('failed', (job) => {
    if (job && job.attemptsMade < (job.opts.attempts ?? 3)) {
      stats.retried += 1;
    } else {
      stats.failed += 1;
    }
  });

  return {
    async enqueue(job) {
      stats.queued += 1;
      await queue.add('send-notification-email', job);
    },
    getStats() {
      return { ...stats };
    },
    async close() {
      await worker.close();
      await queue.close();
    },
  };
}
