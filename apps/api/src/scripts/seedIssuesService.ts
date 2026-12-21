import mongoose from 'mongoose';
import {
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  ISSUE_STATUSES,
  type IssueCategory,
  type IssueSeverity,
  type IssueStatus,
} from '@civicconnect/shared';
import { IssueModel } from '../modules/issues/issue.model.js';

interface CitySeedCenter {
  state: string;
  district: string;
  city: string;
  lng: number;
  lat: number;
  spreadDeg: number;
}

const INDIA_SEED_CENTERS: readonly CitySeedCenter[] = [
  {
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    city: 'Bengaluru',
    lng: 77.5946,
    lat: 12.9716,
    spreadDeg: 0.14,
  },
  {
    state: 'Maharashtra',
    district: 'Mumbai Suburban',
    city: 'Mumbai',
    lng: 72.8777,
    lat: 19.076,
    spreadDeg: 0.12,
  },
  {
    state: 'Delhi',
    district: 'New Delhi',
    city: 'New Delhi',
    lng: 77.209,
    lat: 28.6139,
    spreadDeg: 0.13,
  },
  {
    state: 'Telangana',
    district: 'Hyderabad',
    city: 'Hyderabad',
    lng: 78.4867,
    lat: 17.385,
    spreadDeg: 0.12,
  },
  {
    state: 'Tamil Nadu',
    district: 'Chennai',
    city: 'Chennai',
    lng: 80.2707,
    lat: 13.0827,
    spreadDeg: 0.1,
  },
  {
    state: 'West Bengal',
    district: 'Kolkata',
    city: 'Kolkata',
    lng: 88.3639,
    lat: 22.5726,
    spreadDeg: 0.1,
  },
  {
    state: 'Maharashtra',
    district: 'Pune',
    city: 'Pune',
    lng: 73.8567,
    lat: 18.5204,
    spreadDeg: 0.1,
  },
  {
    state: 'Rajasthan',
    district: 'Jaipur',
    city: 'Jaipur',
    lng: 75.7873,
    lat: 26.9124,
    spreadDeg: 0.1,
  },
  { state: 'Bihar', district: 'Patna', city: 'Patna', lng: 85.1376, lat: 25.5941, spreadDeg: 0.08 },
  {
    state: 'Assam',
    district: 'Kamrup Metropolitan',
    city: 'Guwahati',
    lng: 91.7362,
    lat: 26.1445,
    spreadDeg: 0.08,
  },
];

const SAMPLE_TITLES: Record<IssueCategory, string> = {
  ROADS_POTHOLES: 'Surface pothole causing commuter slowdown',
  STREETLIGHTS: 'Streetlight pole dark on main lane',
  WATER_SUPPLY: 'Drinking water pipeline leakage near junction',
  DRAINAGE_SEWAGE: 'Overflowing storm drain along footpath',
  WASTE_SANITATION: 'Uncollected garbage dump near market corner',
  PUBLIC_SAFETY_HAZARD: 'Exposed electrical box on public walkway',
  TRAFFIC_SIGNAGE: 'Damaged pedestrian crossing signal',
  PARKS_PUBLIC_SPACES: 'Broken bench and lighting in neighborhood park',
  OTHER: 'Civic maintenance issue needing inspection',
};

// Deterministic Mulberry32 PRNG for reproducible benchmarks
function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function seedSyntheticIssues(options: {
  count?: number | undefined;
  nodeEnv?: string | undefined;
  reporterId?: mongoose.Types.ObjectId | undefined;
  prefix?: string | undefined;
}): Promise<{ inserted: number; durationMs: number }> {
  const currentEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  if (currentEnv === 'production') {
    throw new Error('Refusing to seed synthetic issues in production environment');
  }

  const count = options.count ?? 10_000;
  const reporterId = options.reporterId ?? new mongoose.Types.ObjectId();
  const prefix = options.prefix ?? 'CC-SEED';
  const rand = createPrng(20261221);
  const started = Date.now();
  const batchSize = 2000;
  let inserted = 0;

  for (let offset = 0; offset < count; offset += batchSize) {
    const size = Math.min(batchSize, count - offset);
    const docs = [];

    for (let i = 0; i < size; i++) {
      const idx = offset + i + 1;
      const center = INDIA_SEED_CENTERS[idx % INDIA_SEED_CENTERS.length] ?? INDIA_SEED_CENTERS[0]!;
      const category =
        ISSUE_CATEGORIES[Math.floor(rand() * ISSUE_CATEGORIES.length)] ?? 'ROADS_POTHOLES';
      const severity: IssueSeverity =
        ISSUE_SEVERITIES[Math.floor(rand() * ISSUE_SEVERITIES.length)] ?? 'MEDIUM';
      const status: IssueStatus = ISSUE_STATUSES[Math.floor(rand() * 5)] ?? 'SUBMITTED';
      const lng =
        Math.round((center.lng + (rand() - 0.5) * 2 * center.spreadDeg) * 1_000_000) / 1_000_000;
      const lat =
        Math.round((center.lat + (rand() - 0.5) * 2 * center.spreadDeg) * 1_000_000) / 1_000_000;
      const priorityScore = Math.round(20 + rand() * 80);

      docs.push({
        publicId: `${prefix}-${String(idx).padStart(6, '0')}`,
        title: `${SAMPLE_TITLES[category]} #${idx}`,
        description: `Synthetic benchmark report in ${center.city} for map clustering and geospatial query validation.`,
        category,
        severity,
        status,
        location: { type: 'Point' as const, coordinates: [lng, lat] },
        locationSource: 'MANUAL_PIN' as const,
        address: {
          state: center.state,
          district: center.district,
          city: center.city,
          locality: `Sector ${(idx % 40) + 1}`,
          pincode: null,
        },
        images: [],
        priorityScore,
        affectedCount: 1 + Math.floor(rand() * 12),
        reportedBy: reporterId,
        reporterFirstName: 'Seed',
        anonymousDisplay: true,
        routingStatus:
          center.city === 'Bengaluru'
            ? ('AUTHORITY_ACTIVE' as const)
            : ('NO_AUTHORITY_ONBOARDED' as const),
        visibility: 'PUBLIC' as const,
      });
    }

    await IssueModel.insertMany(docs, { ordered: false });
    inserted += docs.length;
  }

  return { inserted, durationMs: Date.now() - started };
}
