import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  MapClusterFeature,
  MapIssuesResponse,
  MapPointFeature,
  NearbyIssuesResponse,
  PublicIssueSummary,
} from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { MemoryMailer } from '../../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { seedSyntheticIssues } from '../../scripts/seedIssuesService.js';
import { IssueModel } from './issue.model.js';

describe('Phase 5 Geospatial Map Clustering, Nearby Search & 10k-Issue Benchmark', () => {
  let mongoServer: MongoMemoryServer;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectMongo(mongoServer.getUri());
    await IssueModel.syncIndexes();
    app = createApp({ enableHttpLogs: false, mailer: new MemoryMailer() });

    const seeded = await seedSyntheticIssues({ count: 10_000, nodeEnv: 'test' });
    expect(seeded.inserted).toBe(10_000);
    console.info(`[Phase 5 benchmark] Seeded 10,000 issues in ${seeded.durationMs}ms`);
  }, 120_000);

  afterAll(async () => {
    await disconnectMongo();
    await mongoServer.stop();
  });

  it('refuses running synthetic issue seed in production', async () => {
    await expect(seedSyntheticIssues({ count: 10, nodeEnv: 'production' })).rejects.toThrow(
      /production/,
    );
  });

  it('clusters 10,000 India-wide issues server-side at low zoom without leaking PII', async () => {
    const start = Date.now();
    const res = await request(app).get('/api/v1/issues/map?bbox=68,6,98,38&zoom=5&limit=50');
    const elapsedMs = Date.now() - start;
    console.info(`[Phase 5 benchmark] GET /issues/map zoom=5 (10k docs): ${elapsedMs}ms`);

    expect(res.status).toBe(200);
    const body = res.body as MapIssuesResponse;
    expect(body.mode).toBe('clusters');
    expect(body.totalInBbox).toBe(10_000);
    expect(body.cellSizeDeg).toBe(2);
    expect(body.items.length).toBeGreaterThanOrEqual(8);
    expect(body.items.length).toBeLessThanOrEqual(50);

    const clusters = body.items as MapClusterFeature[];
    const totalCounted = clusters.reduce((sum, item) => sum + item.count, 0);
    expect(totalCounted).toBe(10_000);
    expect(clusters.every((c) => c.type === 'cluster')).toBe(true);

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('reportedBy');
    expect(serialized).not.toContain('objectKey');
    expect(serialized).not.toContain('email');
    expect(elapsedMs).toBeLessThan(5_000);
  });

  it('caps individual point features at high zoom and supports heat mode + bbox list filtering', async () => {
    const start = Date.now();
    const pointRes = await request(app).get(
      '/api/v1/issues/map?bbox=77.4,12.8,77.8,13.2&zoom=13&limit=100',
    );
    const elapsedMs = Date.now() - start;
    console.info(`[Phase 5 benchmark] GET /issues/map zoom=13 (capped 100): ${elapsedMs}ms`);

    expect(pointRes.status).toBe(200);
    const pointBody = pointRes.body as MapIssuesResponse;
    expect(pointBody.mode).toBe('points');
    expect(pointBody.items).toHaveLength(100);
    expect(pointBody.capped).toBe(true);
    expect(pointBody.totalInBbox).toBeGreaterThan(800);
    expect((pointBody.items as MapPointFeature[]).every((p) => p.type === 'point')).toBe(true);

    const heatRes = await request(app).get(
      '/api/v1/issues/map?bbox=77.4,12.8,77.8,13.2&zoom=10&mode=heat&limit=100',
    );
    expect(heatRes.status).toBe(200);
    expect((heatRes.body as MapIssuesResponse).mode).toBe('heat');

    for (const [zoom, expectedCell] of [
      [7, 0.5],
      [9, 0.15],
      [11, 0.04],
    ] as const) {
      const zRes = await request(app).get(
        `/api/v1/issues/map?bbox=77.4,12.8,77.8,13.2&zoom=${zoom}&state=Karnataka&city=Bengaluru&category=ROADS_POTHOLES`,
      );
      expect(zRes.status).toBe(200);
      expect((zRes.body as MapIssuesResponse).cellSizeDeg).toBe(expectedCell);
    }

    const filteredNearby = await request(app).get(
      '/api/v1/issues/nearby?lng=77.5946&lat=12.9716&radius=15000&category=ROADS_POTHOLES&severity=HIGH&status=SUBMITTED&limit=5',
    );
    expect(filteredNearby.status).toBe(200);

    const listRes = await request(app).get('/api/v1/issues?bbox=77.4,12.8,77.8,13.2&limit=20');
    expect(listRes.status).toBe(200);
    const listBody = listRes.body as { items: PublicIssueSummary[]; total: number };
    expect(listBody.total).toBe(pointBody.totalInBbox);
    expect(
      listBody.items.every(
        (i) =>
          i.location.coordinates[0] >= 77.4 &&
          i.location.coordinates[0] <= 77.8 &&
          i.location.coordinates[1] >= 12.8 &&
          i.location.coordinates[1] <= 13.2,
      ),
    ).toBe(true);
  });

  it('returns sorted spherical distances with accurate pagination on /issues/nearby', async () => {
    const start = Date.now();
    const p1Res = await request(app).get(
      '/api/v1/issues/nearby?lng=77.5946&lat=12.9716&radius=6000&page=1&limit=10',
    );
    const elapsedMs = Date.now() - start;
    console.info(`[Phase 5 benchmark] GET /issues/nearby r=6km (10k docs): ${elapsedMs}ms`);

    expect(p1Res.status).toBe(200);
    const p1 = p1Res.body as NearbyIssuesResponse;
    expect(p1.items).toHaveLength(10);
    expect(p1.total).toBeGreaterThan(10);
    for (let i = 0; i < p1.items.length; i++) {
      expect(p1.items[i]!.distanceM).toBeLessThanOrEqual(6000);
      if (i > 0) {
        expect(p1.items[i]!.distanceM).toBeGreaterThanOrEqual(p1.items[i - 1]!.distanceM);
      }
    }

    const p2Res = await request(app).get(
      '/api/v1/issues/nearby?lng=77.5946&lat=12.9716&radius=6000&page=2&limit=10',
    );
    expect(p2Res.status).toBe(200);
    const p2 = p2Res.body as NearbyIssuesResponse;
    expect(p2.total).toBe(p1.total);
    expect(p2.items[0]?.id).not.toBe(p1.items[0]?.id);
  });

  it('rejects malformed bbox, swapped India coords, and excessive radii with 400', async () => {
    const badBbox = await request(app).get('/api/v1/issues/map?bbox=90,20,70,10&zoom=6');
    expect(badBbox.status).toBe(400);

    const swappedNearby = await request(app).get('/api/v1/issues/nearby?lng=12.97&lat=77.59');
    expect(swappedNearby.status).toBe(400);

    const hugeRadius = await request(app).get(
      '/api/v1/issues/nearby?lng=77.59&lat=12.97&radius=999999',
    );
    expect(hugeRadius.status).toBe(400);
  });
});
