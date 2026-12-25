import { setTimeout as delay } from 'node:timers/promises';
import console from 'node:console';
import { performance } from 'node:perf_hooks';

const origin = 'https://civicconnect-demo-b5yh.onrender.com';

export async function checkDemo(request = globalThis.fetch) {
  const started = performance.now();
  const get = async (path, expected = 200) => {
    const response = await request(origin + path, {
      redirect: 'error',
      cache: 'no-store',
      signal: globalThis.AbortSignal.timeout(75000),
    });
    if (response.status !== expected) {
      await response.body?.cancel();
      throw new Error(path + ' returned HTTP ' + response.status);
    }
    return response;
  };
  const ready = await (await get('/ready')).json();
  if (
    ready?.service !== 'civicconnect-api' ||
    ready.ok !== true ||
    ready.checks?.mongo !== 'up' ||
    ready.checks?.redis !== 'up'
  ) {
    throw new Error('Database or cache unavailable');
  }
  const html = await (await get('/report')).text();
  const bundle = html.match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1];
  if (!bundle || !html.includes('CivicConnect')) throw new Error('Missing CivicConnect frontend');
  const asset = await get(bundle);
  await asset.body?.cancel();
  if (!asset.headers.get('content-type')?.includes('javascript'))
    throw new Error('Invalid web bundle');
  const worker = await get('/sw.js');
  await worker.body?.cancel();
  if (!worker.headers.get('content-type')?.includes('javascript'))
    throw new Error('Invalid service worker');
  const manifest = await (await get('/manifest.webmanifest')).json();
  if (
    manifest?.short_name !== 'CivicConnect' ||
    manifest.start_url !== '/' ||
    !manifest.icons?.length
  )
    throw new Error('Invalid web manifest');
  // Read one public page only. Never log report content.
  const listing = await (await get('/api/v1/issues?limit=1')).json();
  if (
    !Array.isArray(listing?.items) ||
    listing.items.length > 1 ||
    !Number.isInteger(listing.total)
  )
    throw new Error('Invalid public reports response');
  await (await get('/metrics', 403)).body?.cancel();
  return Math.round(performance.now() - started);
}

export async function monitor({
  probe = checkDemo,
  wait = delay,
  notify = (message) => console.error('::error::' + message),
} = {}) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await probe();
    } catch {
      // Never relay remote response bodies, URLs or exception details.
      if (attempt === 2) {
        const message =
          'CivicConnect health check failed twice. Review Render health and deployment events.';
        await notify(message);
        throw new Error(message);
      }
      await wait(15000);
    }
  }
}
if (import.meta.main) {
  const ms = await monitor();
  console.log(
    'API, MongoDB, Redis, frontend, PWA, public reports and metrics access checks passed in ' +
      ms +
      ' ms.',
  );
}
