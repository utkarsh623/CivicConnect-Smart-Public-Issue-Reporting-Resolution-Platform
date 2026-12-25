import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectMongo, disconnectMongo } from '../lib/mongo.js';
import { IssueModel } from '../modules/issues/issue.model.js';
import { seedSyntheticIssues } from './seedIssuesService.js';
import { seedIndiaGeoAndDemoAuthorities } from './seedService.js';

function percentile(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((pct / 100) * sorted.length));
  return sorted[idx] ?? 0;
}

async function main(): Promise<void> {
  const mongo = await MongoMemoryServer.create();
  await connectMongo(mongo.getUri());
  // Include the same indexes on slow and fast runners before starting the timer.
  await IssueModel.init();
  await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
  await seedSyntheticIssues({ nodeEnv: 'test', count: 500 });

  const app = createApp({ enableHttpLogs: false, nodeEnv: 'test' });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;

  const baseUrl = `http://127.0.0.1:${port}`;
  const paths = ['/api/v1/health', '/api/v1/issues?limit=20', '/api/v1/issues/map?zoom=5'];
  const concurrency = 20;
  const requestsPerWorker = 30;
  const latencies: number[] = [];
  let errors = 0;

  const startedAt = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async (_unused, workerIdx) => {
      for (let i = 0; i < requestsPerWorker; i++) {
        const target = `${baseUrl}${paths[(workerIdx + i) % paths.length]}`;
        const t0 = performance.now();
        try {
          const res = await fetch(target);
          await res.text();
          if (res.status >= 400) errors += 1;
        } catch {
          errors += 1;
        }
        latencies.push(performance.now() - t0);
      }
    }),
  );
  const totalMs = performance.now() - startedAt;
  latencies.sort((a, b) => a - b);
  const totalReqs = concurrency * requestsPerWorker;
  const rps = Math.round((totalReqs / (totalMs / 1000)) * 10) / 10;

  console.log(
    JSON.stringify(
      {
        seededIssues: 500,
        concurrency,
        totalRequests: totalReqs,
        errors,
        durationMs: Math.round(totalMs),
        rps,
        p50Ms: Math.round(percentile(latencies, 50) * 10) / 10,
        p95Ms: Math.round(percentile(latencies, 95) * 10) / 10,
        p99Ms: Math.round(percentile(latencies, 99) * 10) / 10,
      },
      null,
      2,
    ),
  );

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await disconnectMongo();
  await mongo.stop();
  if (errors > 0) {
    console.error('::error::Loopback benchmark failed on %d of %d requests', errors, totalReqs);
    process.exitCode = 1;
  }
}

void main();
