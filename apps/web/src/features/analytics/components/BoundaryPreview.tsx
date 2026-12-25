import { useTranslation } from 'react-i18next';
import {
  createGeoUnitSchema,
  isWithinIndiaBounds,
  type CreateGeoUnitInput,
  type GeoUnitType,
} from '@civicconnect/shared';

function unwrap(value: unknown): unknown {
  if (!value || typeof value !== 'object' || !('type' in value)) return null;
  if (value.type === 'FeatureCollection' && 'features' in value && Array.isArray(value.features)) {
    if (value.features.length !== 1) return null;
    value = value.features[0];
  }
  if (
    value &&
    typeof value === 'object' &&
    'type' in value &&
    value.type === 'Feature' &&
    'geometry' in value
  )
    return value.geometry;
  return value;
}

export function reviewArea(form: FormData, type: GeoUnitType, parentId: string | null) {
  const raw = form.get('boundary');
  if (typeof raw !== 'string') return 'badBoundary';
  let geometry: unknown;
  try {
    geometry = unwrap(JSON.parse(raw));
  } catch {
    return 'badBoundary';
  }
  const result = createGeoUnitSchema.safeParse({
    ...Object.fromEntries(form),
    boundary: geometry,
    type,
    parentId,
  });
  if (!result.success)
    return result.error.issues.some((issue) => issue.path[0] === 'boundary')
      ? 'badBoundary'
      : 'badMetadata';
  const area = result.data;
  if (new TextEncoder().encode(JSON.stringify(area)).length > 100 * 1024) return 'tooLarge';
  const rings =
    area.boundary.type === 'Polygon' ? area.boundary.coordinates : area.boundary.coordinates.flat();
  if (!rings.some((ring) => ring.some(([x, y]) => isWithinIndiaBounds(x, y)))) return 'outside';
  return area;
}

export function BoundaryPreview({
  area,
  parent,
}: {
  area: CreateGeoUnitInput;
  parent?: string | undefined;
}) {
  const { t } = useTranslation();
  const polygons =
    area.boundary.type === 'Polygon' ? [area.boundary.coordinates] : area.boundary.coordinates;
  const points = polygons.flat(2);
  const x = points.map((p) => p[0]);
  const y = points.map((p) => p[1]);
  const west = Math.min(...x),
    east = Math.max(...x),
    north = Math.max(...y),
    south = Math.min(...y);
  const width = east - west,
    height = north - south;
  const pad = Math.max(width, height) * 0.06;
  return (
    <div className="grid items-center gap-4 rounded-xl border border-teal-600 bg-teal-50 p-4 sm:grid-cols-2 dark:bg-teal-950">
      <svg
        className="h-48 w-full"
        role="img"
        aria-label={t('management.outline')}
        viewBox={[-pad, -pad, width + 2 * pad, height + 2 * pad].join(' ')}
      >
        {polygons.map((polygon, i) => (
          <path
            key={i}
            fill="#14b8a6"
            fillOpacity=".3"
            fillRule="evenodd"
            stroke="#0d9488"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            d={polygon
              .map(
                (ring) =>
                  'M' +
                  ring.map(([lng, lat]) => [lng - west, north - lat].join(',')).join(' L') +
                  ' Z',
              )
              .join(' ')}
          />
        ))}
      </svg>
      <div className="space-y-2 break-words">
        <h4 className="font-semibold">
          {parent && parent + ' › '}
          {area.name} ({area.code})
        </h4>
        <p>
          {area.boundary.type} · {t('management.points', { count: points.length })}
        </p>
        <p className="font-mono text-xs">
          {west.toFixed(5)}° E – {east.toFixed(5)}° E<br />
          {south.toFixed(5)}° N – {north.toFixed(5)}° N
        </p>
        <p>
          {area.source} · {area.sourceLicence} · {area.version}
        </p>
        <p className="text-xs">{t('management.reviewNote')}</p>
      </div>
    </div>
  );
}
