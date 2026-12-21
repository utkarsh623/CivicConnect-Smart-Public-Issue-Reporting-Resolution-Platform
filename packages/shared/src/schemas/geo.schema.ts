import { z } from 'zod';
import {
  isWithinIndiaBounds,
  issueCategorySchema,
  issueSeveritySchema,
} from '../constants/categories.js';

export const GEO_UNIT_TYPES = ['STATE', 'DISTRICT', 'CITY', 'WARD'] as const;
export const geoUnitTypeSchema = z.enum(GEO_UNIT_TYPES);
export type GeoUnitType = z.infer<typeof geoUnitTypeSchema>;

export const AUTHORITY_TYPES = [
  'MUNICIPAL_CORPORATION',
  'PANCHAYAT',
  'WATER_BOARD',
  'DISCOM',
  'PWD',
  'OTHER',
] as const;
export const authorityTypeSchema = z.enum(AUTHORITY_TYPES);
export type AuthorityType = z.infer<typeof authorityTypeSchema>;

export const ONBOARDING_STATUSES = ['LISTED', 'INVITED', 'ACTIVE'] as const;
export const onboardingStatusSchema = z.enum(ONBOARDING_STATUSES);
export type OnboardingStatus = z.infer<typeof onboardingStatusSchema>;

export const ROUTING_STATUSES = [
  'AUTHORITY_ACTIVE',
  'AUTHORITY_NOT_ACTIVE',
  'NO_AUTHORITY_ONBOARDED',
] as const;
export const routingStatusSchema = z.enum(ROUTING_STATUSES);
export type RoutingStatus = z.infer<typeof routingStatusSchema>;

export const lngLatTupleSchema = z
  .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
  .refine(([lng, lat]) => isWithinIndiaBounds(lng, lat), {
    message:
      'Coordinates must be [longitude, latitude] inside India bounds (lng 68..98, lat 6..38)',
  });

export function isRingClosed(ring: readonly (readonly [number, number])[]): boolean {
  if (ring.length < 4) return false;
  const first = ring[0];
  const last = ring[ring.length - 1];
  return Boolean(first && last && first[0] === last[0] && first[1] === last[1]);
}

/**
 * Shoelace signed area in planar [lng, lat] order:
 * positive => counter-clockwise (RFC 7946 exterior ring),
 * negative => clockwise (RFC 7946 interior hole).
 */
export function ringSignedArea(ring: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const p1 = ring[i];
    const p2 = ring[i + 1];
    if (p1 && p2) {
      sum += (p2[0] - p1[0]) * (p2[1] + p1[1]);
    }
  }
  return -sum / 2;
}

export function ensureCcwExteriorPolygonRings(
  rings: readonly (readonly [number, number])[],
): [number, number][] {
  const closed = rings.map(([lng, lat]): [number, number] => [lng, lat]);
  if (closed.length > 0 && !isRingClosed(closed)) {
    const first = closed[0];
    if (first) {
      closed.push([first[0], first[1]]);
    }
  }
  return ringSignedArea(closed) < 0 ? closed.reverse() : closed;
}

export const linearRingSchema = z
  .array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]))
  .min(4)
  .refine((ring) => isRingClosed(ring), 'Polygon ring must be closed (first === last point)');

export const geoPolygonSchema = z.object({
  type: z.literal('Polygon'),
  coordinates: z
    .array(linearRingSchema)
    .min(1)
    .refine(
      (rings) => (rings[0] ? ringSignedArea(rings[0]) > 0 : false),
      'Exterior polygon ring must be wound counter-clockwise (RFC 7946 Right-Hand Rule)',
    ),
});

export const geoMultiPolygonSchema = z.object({
  type: z.literal('MultiPolygon'),
  coordinates: z
    .array(
      z
        .array(linearRingSchema)
        .min(1)
        .refine(
          (rings) => (rings[0] ? ringSignedArea(rings[0]) > 0 : false),
          'Exterior polygon ring must be wound counter-clockwise (RFC 7946 Right-Hand Rule)',
        ),
    )
    .min(1),
});

export const geoBoundarySchema = z.union([geoPolygonSchema, geoMultiPolygonSchema]);
export type GeoBoundary = z.infer<typeof geoBoundarySchema>;

export const resolveLocationQuerySchema = z.object({
  lng: z.coerce.number().min(-180).max(180),
  lat: z.coerce.number().min(-90).max(90),
  category: issueCategorySchema.optional(),
});
export type ResolveLocationQuery = z.infer<typeof resolveLocationQuerySchema>;

export const listGeoUnitsQuerySchema = z.object({
  type: geoUnitTypeSchema.optional(),
  parentId: z.string().trim().min(1).optional(),
  q: z.string().trim().max(80).optional(),
});
export type ListGeoUnitsQuery = z.infer<typeof listGeoUnitsQuerySchema>;

export const createGeoUnitSchema = z.object({
  type: geoUnitTypeSchema,
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(2).max(120),
  parentId: z.string().trim().min(1).nullable().default(null),
  boundary: geoBoundarySchema,
  center: z
    .object({
      type: z.literal('Point'),
      coordinates: lngLatTupleSchema,
    })
    .optional(),
  source: z.string().trim().min(2).max(120),
  sourceLicence: z.string().trim().min(2).max(120),
  version: z.string().trim().min(1).max(32),
});
export type CreateGeoUnitInput = z.infer<typeof createGeoUnitSchema>;

export const slaOverrideSchema = z.object({
  category: issueCategorySchema,
  severity: issueSeveritySchema,
  hours: z.number().int().min(1).max(720),
});

export const createAuthoritySchema = z.object({
  name: z.string().trim().min(2).max(150),
  type: authorityTypeSchema,
  stateName: z.string().trim().min(2).max(80),
  geoUnitIds: z.array(z.string().trim().min(1)).min(1),
  coverage: geoBoundarySchema.optional(),
  contactEmails: z.array(z.string().trim().toLowerCase().email()).default([]),
  categories: z.array(issueCategorySchema).min(1),
  onboardingStatus: onboardingStatusSchema.default('LISTED'),
  defaultSlaHours: z.number().int().min(1).max(720).default(72),
  slaRules: z.array(slaOverrideSchema).default([]),
});
export type CreateAuthorityInput = z.infer<typeof createAuthoritySchema>;

export const updateAuthoritySchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  type: authorityTypeSchema.optional(),
  geoUnitIds: z.array(z.string().trim().min(1)).min(1).optional(),
  coverage: geoBoundarySchema.nullable().optional(),
  contactEmails: z.array(z.string().trim().toLowerCase().email()).optional(),
  categories: z.array(issueCategorySchema).min(1).optional(),
  onboardingStatus: onboardingStatusSchema.optional(),
  defaultSlaHours: z.number().int().min(1).max(720).optional(),
  slaRules: z.array(slaOverrideSchema).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateAuthorityInput = z.infer<typeof updateAuthoritySchema>;

export const createDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(120),
  categories: z.array(issueCategorySchema).min(1),
});
export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;

export const listAuthoritiesQuerySchema = z.object({
  stateName: z.string().trim().max(80).optional(),
  onboardingStatus: onboardingStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ListAuthoritiesQuery = z.infer<typeof listAuthoritiesQuerySchema>;

export interface GeoUnitSummary {
  id: string;
  type: GeoUnitType;
  code: string;
  name: string;
  parentId: string | null;
}

export const authorityPublicSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  type: authorityTypeSchema,
  stateName: z.string(),
  onboardingStatus: onboardingStatusSchema,
  categories: z.array(z.string()),
  defaultSlaHours: z.number(),
});

export type AuthorityPublicSummary = z.infer<typeof authorityPublicSummarySchema>;

export interface LocationResolutionResult {
  ok: true;
  coordinates: [number, number];
  inIndiaBounds: boolean;
  jurisdiction: {
    state: GeoUnitSummary | null;
    district: GeoUnitSummary | null;
    city: GeoUnitSummary | null;
    ward: GeoUnitSummary | null;
  };
  routing: {
    status: RoutingStatus;
    message: string;
    authority: AuthorityPublicSummary | null;
    department: { id: string; name: string } | null;
    candidateAuthorities: AuthorityPublicSummary[];
  };
}
