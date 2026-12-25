import { setTimeout as delay } from 'node:timers/promises';
import console from 'node:console';
import { performance } from 'node:perf_hooks';

const origin = 'https://civicconnect-demo-b5yh.onrender.com';

// Only this module can construct reportable errors. Never log response content,
// asset paths supplied by the site, or exception text from the network stack.
class ProbeFailure extends Error {
  constructor(stage, reason, retryMs = 15000) {
    super(stage + ' — ' + reason);
    this.retryMs = retryMs;
  }
}

// Leave time for the service to wake. Never retry ahead of a server cooldown.
function rateLimitDelay(value) {
  const raw = value?.trim() ?? '';
  const ms = /^\d+$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw) - Date.now();
  return Number.isNaN(ms) ? 90000 : Math.max(90000, ms);
}

export async function checkDemo(request = globalThis.fetch) {
  const started = performance.now();
  const budget = globalThis.AbortSignal.timeout(120000);
  const get = async (stage, path, format, expected = 200) => {
    const ready = stage === 'readiness';
    const retryMs = ready ? 60000 : 15000;
    const signal = globalThis.AbortSignal.any([
      budget,
      globalThis.AbortSignal.timeout(ready ? 75000 : 20000),
    ]);
    let response;
    try {
      response = await request(origin + path, { redirect: 'error', cache: 'no-store', signal });
    } catch {
      throw new ProbeFailure(stage, signal.aborted ? 'timeout' : 'request failed', retryMs);
    }
    if (response.status !== expected) {
      await response.body?.cancel().catch(() => {});
      const code = Number.isInteger(response.status) ? response.status : 0;
      const delayMs =
        code === 429
          ? rateLimitDelay(response.headers.get('retry-after'))
          : code >= 500
            ? retryMs
            : 15000;
      throw new ProbeFailure(stage, 'HTTP ' + code, delayMs);
    }
    try {
      if (format === 'json') return await response.json();
      if (format === 'html') return await response.text();
      await response.body?.cancel();
      return response.headers;
    } catch {
      throw new ProbeFailure(stage, signal.aborted ? 'timeout' : 'invalid response', retryMs);
    }
  };
  const ready = await get('readiness', '/ready', 'json');
  if (
    ready?.service !== 'civicconnect-api' ||
    ready.ok !== true ||
    ready.checks?.mongo !== 'up' ||
    ready.checks?.redis !== 'up'
  ) {
    throw new ProbeFailure('readiness', 'Database or cache unavailable', 60000);
  }
  const html = await get('report page', '/report', 'html');
  const bundle = html.match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1];
  if (!bundle || !html.includes('CivicConnect'))
    throw new ProbeFailure('report page', 'Missing CivicConnect frontend');
  const asset = await get('web bundle', bundle, 'headers');
  if (!asset.get('content-type')?.includes('javascript'))
    throw new ProbeFailure('web bundle', 'Invalid web bundle');
  const worker = await get('service worker', '/sw.js', 'headers');
  if (!worker.get('content-type')?.includes('javascript'))
    throw new ProbeFailure('service worker', 'Invalid service worker');
  const manifest = await get('manifest', '/manifest.webmanifest', 'json');
  if (
    manifest?.short_name !== 'CivicConnect' ||
    manifest.start_url !== '/' ||
    !Array.isArray(manifest.icons) ||
    !manifest.icons.length
  )
    throw new ProbeFailure('manifest', 'Invalid web manifest');
  // Read one public page only. Never log report content.
  const listing = await get('public reports', '/api/v1/issues?limit=1', 'json');
  if (
    !Array.isArray(listing?.items) ||
    listing.items.length > 1 ||
    !Number.isSafeInteger(listing.total) ||
    listing.total < listing.items.length
  )
    throw new ProbeFailure('public reports', 'Invalid public reports response');
  await get('metrics', '/metrics', 'headers', 403);
  return Math.round(performance.now() - started);
}

export async function monitor({
  probe = checkDemo,
  wait = delay,
  notify = (message) => console.error('::error::' + message),
} = {}) {
  const reasons = [];
  let deferred = false;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await probe();
    } catch (error) {
      const known = error instanceof ProbeFailure;
      if (known) reasons.push('Attempt ' + attempt + ' ' + error.message + '.');
      if (attempt === 1) {
        const retryMs = known ? error.retryMs : 15000;
        // Two 120s attempts plus the pause must fit the workflow's 12-minute limit.
        if (retryMs > 300000) {
          deferred = true;
          break;
        }
        await wait(retryMs);
      }
    }
  }
  const message = [
    deferred
      ? 'CivicConnect health check rate limited. Retry deferred.'
      : 'CivicConnect health check failed twice.',
    ...reasons,
    'Review Render health and deployment events.',
  ].join(' ');
  await notify(message);
  throw new Error(message);
}
if (import.meta.main) {
  const ms = await monitor();
  console.log(
    'API, MongoDB, Redis, frontend, PWA, public reports and metrics access checks passed in ' +
      ms +
      ' ms.',
  );
}
