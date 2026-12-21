import * as Sentry from '@sentry/node';

export function scrubApiSentryEvent<T extends Sentry.Event>(event: T): T {
  if (event.request) {
    delete event.request.cookies;
    if (event.request.headers) {
      delete event.request.headers.authorization;
      delete event.request.headers.cookie;
      delete event.request.headers['x-csrf-token'];
    }
  }
  if (event.user) {
    delete event.user.email;
    delete event.user.ip_address;
  }
  return event;
}

export function initApiSentry(options: {
  dsn?: string | undefined;
  environment: string;
  release?: string | undefined;
}): boolean {
  if (!options.dsn) {
    return false;
  }

  Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    ...(options.release ? { release: options.release } : {}),
    tracesSampleRate: options.environment === 'production' ? 0.1 : 1.0,
    beforeSend: (event) => scrubApiSentryEvent(event),
  });

  return true;
}

export function captureApiException(err: unknown): void {
  Sentry.captureException(err);
}
