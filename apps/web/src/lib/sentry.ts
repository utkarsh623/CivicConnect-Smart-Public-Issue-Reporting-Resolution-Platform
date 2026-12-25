import { scrubTelemetry } from '@civicconnect/shared';
import * as Sentry from '@sentry/react';

export function scrubWebSentryEvent<T extends Sentry.Event>(event: T): T {
  scrubTelemetry(event);
  return event;
}

export function initWebSentry(dsnOverride?: string): boolean {
  const dsn = (dsnOverride ?? import.meta.env.VITE_SENTRY_DSN)?.trim();
  if (!dsn) {
    return false;
  }

  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    beforeSend: (event) => scrubWebSentryEvent(event),
    beforeSendTransaction: (event) => scrubWebSentryEvent(event),
  });

  return true;
}
