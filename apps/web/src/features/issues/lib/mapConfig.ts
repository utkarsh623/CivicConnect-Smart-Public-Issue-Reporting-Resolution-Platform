import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

let workerConfigured = false;

export function ensureMapLibreWorker(): void {
  if (!workerConfigured && typeof window !== 'undefined') {
    setWorkerUrl(workerUrl);
    workerConfigured = true;
  }
}

export const MAP_STYLE_URL =
  import.meta.env.VITE_MAP_TILE_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty';

// MapLibre already displays the attribution supplied by the active sources.
export const MAP_ATTRIBUTION_OPTIONS = import.meta.env.VITE_MAP_ATTRIBUTION
  ? { customAttribution: import.meta.env.VITE_MAP_ATTRIBUTION }
  : {};
export const MAP_ATTRIBUTION =
  import.meta.env.VITE_MAP_ATTRIBUTION || '© OpenFreeMap © OpenMapTiles Data from OpenStreetMap';

export const INDIA_DEFAULT_CENTER: [number, number] = [78.9629, 20.5937];
export const INDIA_DEFAULT_BBOX = '68,6,98,38';

export interface CityPreset {
  name: string;
  state: string;
  lng: number;
  lat: number;
  zoom: number;
}

export const INDIA_CITY_PRESETS: readonly CityPreset[] = [
  { name: 'Bengaluru', state: 'Karnataka', lng: 77.5946, lat: 12.9716, zoom: 11 },
  { name: 'Mumbai', state: 'Maharashtra', lng: 72.8777, lat: 19.076, zoom: 11 },
  { name: 'New Delhi', state: 'Delhi', lng: 77.209, lat: 28.6139, zoom: 11 },
  { name: 'Hyderabad', state: 'Telangana', lng: 78.4867, lat: 17.385, zoom: 11 },
  { name: 'Chennai', state: 'Tamil Nadu', lng: 80.2707, lat: 13.0827, zoom: 11 },
  { name: 'Kolkata', state: 'West Bengal', lng: 88.3639, lat: 22.5726, zoom: 11 },
  { name: 'Pune', state: 'Maharashtra', lng: 73.8567, lat: 18.5204, zoom: 11 },
  { name: 'Jaipur', state: 'Rajasthan', lng: 75.7873, lat: 26.9124, zoom: 11 },
  { name: 'Patna', state: 'Bihar', lng: 85.1376, lat: 25.5941, zoom: 11 },
  { name: 'Guwahati', state: 'Assam', lng: 91.7362, lat: 26.1445, zoom: 11 },
];

export function isWebGLSupported(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}
