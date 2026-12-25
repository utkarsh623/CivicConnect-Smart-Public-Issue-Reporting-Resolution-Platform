// Keep only diagnostic fields. Navigation breadcrumbs may contain one-time links.
export function scrubTelemetry(event: {
  request?:
    | {
        url?: string | undefined;
        method?: string | undefined;
        headers?: Record<string, string> | undefined;
      }
    | undefined;
  user?: { id?: string | number | undefined } | undefined;
  breadcrumbs?: unknown;
  contexts?: { trace?: { data?: unknown } | undefined } | undefined;
  spans?: Array<{ data?: unknown; description?: string | undefined }> | undefined;
}) {
  delete event.breadcrumbs;
  if (event.contexts?.trace) delete event.contexts.trace.data;
  if (event.user) event.user = event.user.id == null ? {} : { id: event.user.id };
  if (event.request) {
    const { method, url, headers } = event.request;
    const requestId = headers?.['x-request-id'];
    event.request = {
      ...(method && { method }),
      ...(url && { url: url.replace(/[?#].*$/s, '') }),
      ...(requestId && { headers: { 'x-request-id': requestId } }),
    };
  }
  for (const span of event.spans ?? []) {
    delete span.data;
    delete span.description;
  }
}
