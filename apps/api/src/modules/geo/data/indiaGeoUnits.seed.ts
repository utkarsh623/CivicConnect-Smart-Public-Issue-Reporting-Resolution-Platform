import { ensureCcwExteriorPolygonRings, type GeoUnitType } from '@civicconnect/shared';

export interface SeedGeoUnitSpec {
  type: GeoUnitType;
  code: string;
  name: string;
  parentKey?: string | undefined; // `${parentType}:${parentCode}`
  boundary: {
    type: 'Polygon';
    coordinates: [number, number][][];
  };
  center: {
    type: 'Point';
    coordinates: [number, number];
  };
  source: string;
  sourceLicence: string;
  version: string;
}

const SOURCE =
  'Government of India LGD (lgdirectory.gov.in) + simplified development bounding boxes';
const LICENCE = 'GODL-India (Government Open Data License - India)';
const VERSION = '2026.12';

function boxPolygon(
  minLng: number,
  minLat: number,
  maxLng: number,
  maxLat: number,
): {
  boundary: { type: 'Polygon'; coordinates: [number, number][][] };
  center: { type: 'Point'; coordinates: [number, number] };
} {
  const ring = ensureCcwExteriorPolygonRings([
    [minLng, minLat],
    [maxLng, minLat],
    [maxLng, maxLat],
    [minLng, maxLat],
    [minLng, minLat],
  ]);
  return {
    boundary: { type: 'Polygon', coordinates: [ring] },
    center: {
      type: 'Point',
      coordinates: [
        Math.round(((minLng + maxLng) / 2) * 10000) / 10000,
        Math.round(((minLat + maxLat) / 2) * 10000) / 10000,
      ],
    },
  };
}

function makeStateBox(
  code: string,
  name: string,
  minLng: number,
  minLat: number,
  maxLng: number,
  maxLat: number,
): SeedGeoUnitSpec {
  const { boundary, center } = boxPolygon(minLng, minLat, maxLng, maxLat);
  return {
    type: 'STATE',
    code,
    name,
    boundary,
    center,
    source: SOURCE,
    sourceLicence: LICENCE,
    version: VERSION,
  };
}

function makeStatePointBox(code: string, name: string, lng: number, lat: number): SeedGeoUnitSpec {
  return makeStateBox(code, name, lng - 0.05, lat - 0.05, lng + 0.05, lat + 0.05);
}

function makeChildBox(
  type: GeoUnitType,
  code: string,
  name: string,
  parentKey: string,
  minLng: number,
  minLat: number,
  maxLng: number,
  maxLat: number,
): SeedGeoUnitSpec {
  const { boundary, center } = boxPolygon(minLng, minLat, maxLng, maxLat);
  return {
    type,
    code,
    name,
    parentKey,
    boundary,
    center,
    source: SOURCE,
    sourceLicence: LICENCE,
    version: VERSION,
  };
}

/**
 * All 28 States + 8 Union Territories with official LGD state codes (1..38),
 * plus representative Districts, Cities, and Wards for Phase 3 geo routing & tests.
 * Simplified non-overlapping bounding boxes are used locally; full CC-BY DataMeet polygons
 * can be imported via the geo admin importer.
 */
export const INDIA_SEED_GEO_UNITS: readonly SeedGeoUnitSpec[] = [
  // --- Official LGD 36 States & Union Territories ---
  makeStatePointBox('1', 'Jammu and Kashmir', 74.7973, 34.0837),
  makeStatePointBox('2', 'Himachal Pradesh', 77.1734, 31.1048),
  makeStatePointBox('3', 'Punjab', 75.8573, 30.901),
  makeStatePointBox('4', 'Chandigarh', 76.7794, 30.7333),
  makeStatePointBox('5', 'Uttarakhand', 78.0322, 30.3165),
  makeStatePointBox('6', 'Haryana', 76.6066, 29.0588),
  makeStateBox('7', 'Delhi', 76.84, 28.4, 77.35, 28.88),
  makeStateBox('8', 'Rajasthan', 69.5, 24.7, 76.8, 30.1),
  makeStateBox('9', 'Uttar Pradesh', 77.4, 24.0, 84.5, 29.5),
  makeStateBox('10', 'Bihar', 84.6, 24.3, 88.2, 27.5),
  makeStatePointBox('11', 'Sikkim', 88.6138, 27.3389),
  makeStatePointBox('12', 'Arunachal Pradesh', 93.6053, 27.0844),
  makeStatePointBox('13', 'Nagaland', 94.1086, 25.6751),
  makeStatePointBox('14', 'Manipur', 93.9368, 24.817),
  makeStatePointBox('15', 'Mizoram', 92.7176, 23.7271),
  makeStatePointBox('16', 'Tripura', 91.2868, 23.8315),
  makeStatePointBox('17', 'Meghalaya', 91.8933, 25.5788),
  makeStatePointBox('18', 'Assam', 91.7362, 26.1445),
  makeStateBox('19', 'West Bengal', 85.8, 21.6, 89.8, 24.2),
  makeStatePointBox('20', 'Jharkhand', 85.3096, 23.3441),
  makeStatePointBox('21', 'Odisha', 85.8245, 20.2961),
  makeStatePointBox('22', 'Chhattisgarh', 81.6296, 21.2514),
  makeStatePointBox('23', 'Madhya Pradesh', 77.4126, 23.2599),
  makeStateBox('24', 'Gujarat', 68.2, 21.9, 74.4, 24.6),
  makeStateBox('27', 'Maharashtra', 72.6, 16.0, 77.85, 21.8),
  makeStatePointBox('28', 'Andhra Pradesh', 80.648, 16.5062),
  makeStateBox('29', 'Karnataka', 74.1, 11.6, 77.8, 15.8),
  makeStatePointBox('30', 'Goa', 73.8278, 15.4909),
  makeStatePointBox('31', 'Lakshadweep', 72.642, 10.5667),
  makeStatePointBox('32', 'Kerala', 76.2711, 10.8505),
  makeStateBox('33', 'Tamil Nadu', 77.9, 8.2, 80.4, 13.4),
  makeStatePointBox('34', 'Puducherry', 79.8083, 11.9416),
  makeStatePointBox('35', 'Andaman and Nicobar Islands', 92.7265, 11.6234),
  makeStateBox('36', 'Telangana', 77.9, 15.9, 81.0, 19.5),
  makeStatePointBox('37', 'Ladakh', 77.5771, 34.1526),
  makeStatePointBox('38', 'The Dadra and Nagar Haveli and Daman and Diu', 72.8397, 20.3974),

  // --- Representative Districts ---
  makeChildBox('DISTRICT', '525', 'Bengaluru Urban', 'STATE:29', 77.35, 12.75, 77.8, 13.2),
  makeChildBox('DISTRICT', '490', 'Mumbai Suburban', 'STATE:27', 72.75, 18.88, 73.05, 19.28),
  makeChildBox('DISTRICT', '491', 'Pune', 'STATE:27', 73.7, 18.4, 74.0, 18.65),
  makeChildBox('DISTRICT', '568', 'Chennai', 'STATE:33', 80.15, 12.95, 80.35, 13.2),
  makeChildBox('DISTRICT', '094', 'New Delhi', 'STATE:7', 77.12, 28.54, 77.29, 28.68),
  makeChildBox('DISTRICT', '536', 'Hyderabad', 'STATE:36', 78.35, 17.28, 78.6, 17.52),
  makeChildBox('DISTRICT', '212', 'Patna', 'STATE:10', 84.95, 25.48, 85.3, 25.7),
  makeChildBox('DISTRICT', '326', 'Kolkata', 'STATE:19', 88.25, 22.45, 88.45, 22.68),

  // --- Representative Cities / ULBs ---
  makeChildBox('CITY', 'BLR', 'Bengaluru', 'DISTRICT:525', 77.48, 12.88, 77.72, 13.08),
  makeChildBox('CITY', 'MUM', 'Mumbai', 'DISTRICT:490', 72.78, 18.92, 72.98, 19.22),
  makeChildBox('CITY', 'NDLS', 'New Delhi', 'DISTRICT:094', 77.15, 28.57, 77.26, 28.65),
  makeChildBox('CITY', 'MAA', 'Chennai', 'DISTRICT:568', 80.18, 13.0, 80.32, 13.15),
  makeChildBox('CITY', 'PAT', 'Patna', 'DISTRICT:212', 85.05, 25.54, 85.22, 25.66),

  // --- Representative Ward (Bengaluru Demo) ---
  makeChildBox(
    'WARD',
    'BLR-W111',
    'Shanthala Nagar (Ward 111)',
    'CITY:BLR',
    77.57,
    12.95,
    77.62,
    12.99,
  ),
];
