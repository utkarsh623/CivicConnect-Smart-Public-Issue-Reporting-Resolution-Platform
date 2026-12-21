import { describe, expect, it } from 'vitest';
import {
  createAuthoritySchema,
  ensureCcwExteriorPolygonRings,
  geoPolygonSchema,
  lngLatTupleSchema,
  ringSignedArea,
} from './geo.schema.js';

describe('Geo schemas and RFC 7946 winding validation', () => {
  it('accepts [lng, lat] inside India and rejects swapped [lat, lng]', () => {
    // Bengaluru: lng 77.5946, lat 12.9716
    expect(lngLatTupleSchema.safeParse([77.5946, 12.9716]).success).toBe(true);
    // Swapped [lat, lng] rejected
    expect(lngLatTupleSchema.safeParse([12.9716, 77.5946]).success).toBe(false);
  });

  it('enforces counter-clockwise exterior polygon ring and rewinds clockwise input', () => {
    const ccwBox: [number, number][] = [
      [77.4, 12.8],
      [77.8, 12.8],
      [77.8, 13.2],
      [77.4, 13.2],
      [77.4, 12.8],
    ];
    const cwBox = [...ccwBox].reverse();

    expect(ringSignedArea(ccwBox)).toBeGreaterThan(0);
    expect(ringSignedArea(cwBox)).toBeLessThan(0);

    expect(geoPolygonSchema.safeParse({ type: 'Polygon', coordinates: [ccwBox] }).success).toBe(
      true,
    );
    expect(geoPolygonSchema.safeParse({ type: 'Polygon', coordinates: [cwBox] }).success).toBe(
      false,
    );

    const fixed = ensureCcwExteriorPolygonRings(cwBox);
    expect(ringSignedArea(fixed)).toBeGreaterThan(0);
  });

  it('validates authority creation schema defaults', () => {
    const parsed = createAuthoritySchema.parse({
      name: 'Bengaluru Civic Demo Authority',
      type: 'MUNICIPAL_CORPORATION',
      stateName: 'Karnataka',
      geoUnitIds: ['geo-1'],
      categories: ['ROADS_POTHOLES', 'STREETLIGHTS'],
    });
    expect(parsed.onboardingStatus).toBe('LISTED');
    expect(parsed.defaultSlaHours).toBe(72);
  });
});
