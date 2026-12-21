import { z } from 'zod';

export const ISSUE_CATEGORIES = [
  'ROADS_POTHOLES',
  'STREETLIGHTS',
  'WATER_SUPPLY',
  'DRAINAGE_SEWAGE',
  'WASTE_SANITATION',
  'PUBLIC_SAFETY_HAZARD',
  'TRAFFIC_SIGNAGE',
  'PARKS_PUBLIC_SPACES',
  'OTHER',
] as const;

export const issueCategorySchema = z.enum(ISSUE_CATEGORIES);
export type IssueCategory = z.infer<typeof issueCategorySchema>;

export const ISSUE_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export const issueSeveritySchema = z.enum(ISSUE_SEVERITIES);
export type IssueSeverity = z.infer<typeof issueSeveritySchema>;

export const INDIA_BOUNDING_BOX = {
  minLat: 6.0,
  maxLat: 38.0,
  minLng: 68.0,
  maxLng: 98.0,
} as const;

export function isWithinIndiaBounds(lng: number, lat: number): boolean {
  return (
    lng >= INDIA_BOUNDING_BOX.minLng &&
    lng <= INDIA_BOUNDING_BOX.maxLng &&
    lat >= INDIA_BOUNDING_BOX.minLat &&
    lat <= INDIA_BOUNDING_BOX.maxLat
  );
}
