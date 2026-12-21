import * as Sentry from '@sentry/react';

export function scrubWebSentryEvent<T extends Sentry.Event>(event: T): T {
  if (event.user) {
    delete event.user.email;
    delete event.user.ip_address;
  }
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
  });

  return true;
}
