import { setTimeout as delay } from 'node:timers/promises';
import console from 'node:console';
import { performance } from 'node:perf_hooks';

const origin = 'https://civicconnect-demo-b5yh.onrender.com';

// Only this module can construct reportable errors. Never log response content,
// asset paths supplied by the site, or exception text from the network stack.
class ProbeFailure extends Error {
  constructor(stage, reason, warmup = false) {
    super(stage + ' — ' + reason);
    this.warmup = warmup;
  }
}

export async function checkDemo(request = globalThis.fetch) {
  const started = performance.now();
  const budget = globalThis.AbortSignal.timeout(120000);
  const get = async (stage, path, format, expected = 200) => {
    const ready = stage === 'readiness';
    const signal = globalThis.AbortSignal.any([
      budget,
      globalThis.AbortSignal.timeout(ready ? 75000 : 20000),
    ]);
    let response;
    try {
      response = await request(origin + path, { redirect: 'error', cache: 'no-store', signal });
    } catch {
      throw new ProbeFailure(stage, signal.aborted ? 'timeout' : 'request failed', ready);
    }
    if (response.status !== expected) {
      await response.body?.cancel().catch(() => {});
      const code = Number.isInteger(response.status) ? response.status : 0;
      throw new ProbeFailure(stage, 'HTTP ' + code, ready && code >= 500);
    }
    try {
      if (format === 'json') return await response.json();
      if (format === 'html') return await response.text();
      await response.body?.cancel();
      return response.headers;
    } catch {
      throw new ProbeFailure(stage, signal.aborted ? 'timeout' : 'invalid response', ready);
    }
  };
  const ready = await get('readiness', '/ready', 'json');
  if (
    ready?.service !== 'civicconnect-api' ||
    ready.ok !== true ||
    ready.checks?.mongo !== 'up' ||
    ready.checks?.redis !== 'up'
  ) {
    throw new ProbeFailure('readiness', 'Database or cache unavailable', true);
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
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await probe();
    } catch (error) {
      const known = error instanceof ProbeFailure;
      if (known) reasons.push('Attempt ' + attempt + ' ' + error.message + '.');
      if (attempt === 1) await wait(known && error.warmup ? 60000 : 15000);
    }
  }
  const message = [
    'CivicConnect health check failed twice.',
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
