import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { seedIndiaGeoAndDemoAuthorities } from '../../scripts/seedService.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { GeoUnitModel } from '../geo/geoUnit.model.js';
import { IssueModel } from '../issues/issue.model.js';

interface Open311ServiceItem {
  service_code: string;
  service_name: string;
  type: string;
}

interface Open311RequestItem {
  service_request_id: string;
  status: string;
  status_notes: string;
  service_code: string;
  agency_responsible: string;
  lat: number;
  long: number;
}

describe('Phase 12a Interoperability — Open311 GeoReport v2 & OpenAPI 3.1', () => {
  let mongoServer: MongoMemoryServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectMongo(mongoServer.getUri());
  }, 60_000);

  afterAll(async () => {
    await disconnectMongo();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      IssueModel.deleteMany({}),
      GeoUnitModel.deleteMany({}),
      AuthorityModel.deleteMany({}),
    ]);
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
  });

  it('serves valid OpenAPI 3.1 spec and Open311 services catalog', async () => {
    const app = createApp({ enableHttpLogs: false });

    const specRes = await request(app).get('/api/v1/openapi.json');
    expect(specRes.status).toBe(200);
    const spec = specRes.body as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/open311/v2/requests.json']).toBeDefined();
    expect(spec.paths['/issues']).toBeDefined();

    const svcRes = await request(app).get('/api/v1/open311/v2/services.json');
    expect(svcRes.status).toBe(200);
    const services = svcRes.body as Open311ServiceItem[];
    expect(services).toHaveLength(9);
    expect(services.some((s) => s.service_code === 'ROADS_POTHOLES' && s.type === 'realtime')).toBe(
      true,
    );
  });

  it('maps Open311 lat/long accurately, filters open/closed, hides non-public issues, and leaks zero PII', async () => {
    const blrAuth = await AuthorityModel.findOne({ name: 'Bengaluru Civic Demo Authority' }).exec();
    const uid = new mongoose.Types.ObjectId();
    await IssueModel.insertMany([
      {
        publicId: 'CC-2026-012001',
        title: 'Open pothole near MG Road',
        description: 'Deep pothole near metro exit.',
        category: 'ROADS_POTHOLES',
        severity: 'HIGH',
        status: 'IN_PROGRESS',
        location: { type: 'Point', coordinates: [77.5946, 12.9716] },
        locationSource: 'MANUAL_PIN',
        address: { state: 'Karnataka', city: 'Bengaluru' },
        reportedBy: uid,
        reporterFirstName: 'PrivateReporterName',
        anonymousDisplay: true,
        routingStatus: 'AUTHORITY_ACTIVE',
        authorityId: blrAuth!._id,
        visibility: 'PUBLIC',
      },
      {
        publicId: 'CC-2026-012002',
        title: 'Closed streetlight report',
        description: 'Fixed and confirmed.',
        category: 'STREETLIGHTS',
        severity: 'LOW',
        status: 'CLOSED',
        location: { type: 'Point', coordinates: [72.8777, 19.076] },
        locationSource: 'MANUAL_PIN',
        address: { state: 'Maharashtra', city: 'Mumbai' },
        reportedBy: uid,
        reporterFirstName: 'HiddenName',
        anonymousDisplay: false,
        routingStatus: 'NO_AUTHORITY_ONBOARDED',
        visibility: 'PUBLIC',
      },
      {
        publicId: 'CC-2026-012003',
        title: 'Moderated hidden report',
        description: 'Should never appear publicly.',
        category: 'OTHER',
        severity: 'LOW',
        status: 'SUBMITTED',
        location: { type: 'Point', coordinates: [77.59, 12.97] },
        locationSource: 'MANUAL_PIN',
        address: {},
        reportedBy: uid,
        reporterFirstName: 'HiddenMod',
        anonymousDisplay: true,
        routingStatus: 'NO_AUTHORITY_ONBOARDED',
        visibility: 'HIDDEN_PENDING_REVIEW',
      },
    ]);

    const app = createApp({ enableHttpLogs: false });

    const openRes = await request(app).get(
      '/api/v1/open311/v2/requests.json?status=open&service_code=ROADS_POTHOLES',
    );
    expect(openRes.status).toBe(200);
    const openItems = openRes.body as Open311RequestItem[];
    expect(openItems).toHaveLength(1);
    expect(openItems[0]?.service_request_id).toBe('CC-2026-012001');
    expect(openItems[0]?.status).toBe('open');
    expect(openItems[0]?.long).toBeCloseTo(77.5946, 4);
    expect(openItems[0]?.lat).toBeCloseTo(12.9716, 4);
    expect(openItems[0]?.agency_responsible).toBe('Bengaluru Civic Demo Authority');
    expect(JSON.stringify(openItems)).not.toContain('PrivateReporterName');

    const closedRes = await request(app).get('/api/v1/open311/v2/requests.json?status=closed');
    const closedItems = closedRes.body as Open311RequestItem[];
    expect(closedItems).toHaveLength(1);
    expect(closedItems[0]?.agency_responsible).toContain('No authority onboarded yet');

    const singleRes = await request(app).get('/api/v1/open311/v2/requests/CC-2026-012001.json');
    expect(singleRes.status).toBe(200);
    expect((singleRes.body as Open311RequestItem[])[0]?.service_request_id).toBe('CC-2026-012001');

    const hiddenRes = await request(app).get('/api/v1/open311/v2/requests/CC-2026-012003.json');
    expect(hiddenRes.status).toBe(404);

    // Date-range & unfiltered query branches
    const startIso = new Date(Date.now() - 86_400_000).toISOString();
    const endIso = new Date(Date.now() + 86_400_000).toISOString();
    const rangedRes = await request(app).get(
      `/api/v1/open311/v2/requests.json?start_date=${encodeURIComponent(startIso)}&end_date=${encodeURIComponent(endIso)}`,
    );
    expect(rangedRes.status).toBe(200);
    expect((rangedRes.body as Open311RequestItem[]).length).toBe(2);

    const closedSingle = await request(app).get('/api/v1/open311/v2/requests/CC-2026-012002.json');
    expect(closedSingle.status).toBe(200);
    expect((closedSingle.body as Open311RequestItem[])[0]?.status).toBe('closed');
  });
});
