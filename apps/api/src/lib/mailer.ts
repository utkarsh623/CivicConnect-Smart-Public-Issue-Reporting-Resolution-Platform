import nodemailer from 'nodemailer';
import { logger } from './logger.js';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface Mailer {
  sendMail(message: OutgoingEmail): Promise<void>;
}

export function createSmtpMailer(config: {
  host: string;
  port: number;
  from: string;
  user?: string | undefined;
  pass?: string | undefined;
}): Mailer {
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    // Never send verification links or credentials over a plaintext demo relay.
    ...(config.port === 2525 ? { requireTLS: true } : {}),
    ...(config.user && config.pass
      ? {
          auth: {
            user: config.user,
            pass: config.pass,
          },
        }
      : {}),
  });

  return {
    async sendMail(message: OutgoingEmail): Promise<void> {
      try {
        await transporter.sendMail({
          from: config.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
        });
      } catch (err) {
        logger.warn(
          { err: err instanceof Error ? err.message : 'SMTP error' },
          'Failed to send outgoing email',
        );
        // Re-throw so BullMQ / retry queue backoff handles transient SMTP failures
        throw err;
      }
    },
  };
}

export interface CapturedEmail extends OutgoingEmail {
  sentAt: Date;
}

export class MemoryMailer implements Mailer {
  public readonly sent: CapturedEmail[] = [];

  public sendMail(message: OutgoingEmail): Promise<void> {
    this.sent.push({ ...message, sentAt: new Date() });
    return Promise.resolve();
  }
}
