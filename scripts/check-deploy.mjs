import { setTimeout as delay } from 'node:timers/promises';
import process from 'node:process';
import console from 'node:console';
import { URL } from 'node:url';
const { fetch, AbortSignal } = globalThis;

export async function verifyDeploy({ API_URL, EXPECTED_REVISION }, request = fetch, pause = delay) {
  if (!API_URL || !/^[0-9a-f]{40}$/.test(EXPECTED_REVISION ?? '')) {
    throw new Error('Set API_URL and EXPECTED_REVISION to the API origin and full Git SHA.');
  }
  const origin = URL.parse(API_URL);
  if (
    !origin ||
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.href !== origin.origin + '/'
  ) {
    throw new Error('Use a bare HTTPS API origin without credentials, path or query.');
  }

  // A successful response may still come from the previous instance during a rolling deploy.
  const deadline = Date.now() + 10 * 60_000;
  let reason = 'no response';
  while (Date.now() < deadline) {
    try {
      const response = await request(new URL('/ready', origin), {
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      const ready = await response.json();
      if (
        !response.ok ||
        ready?.service !== 'civicconnect-api' ||
        ready.ok !== true ||
        ready.checks?.mongo !== 'up' ||
        ready.checks?.redis !== 'up'
      ) {
        reason = 'API or dependencies not ready';
      } else if (response.headers.get('x-civicconnect-revision') !== EXPECTED_REVISION) {
        reason = 'waiting for the expected revision';
      } else {
        console.log('Verified requested CivicConnect revision, MongoDB and Redis.');
        return;
      }
    } catch {
      reason = 'readiness request failed or returned invalid JSON';
    }
    console.log(reason);
    await pause(10_000);
  }
  throw new Error('Deploy verification timed out. Last result was ' + reason);
}

if (import.meta.main) await verifyDeploy(process.env);
