import {
  AttributionControl,
  type GeoJSONSource,
  Map as MapLibreMap,
  NavigationControl,
  Popup,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { MapClusterFeature, MapIssuesResponse, MapPointFeature } from '@civicconnect/shared';
import {
  ensureMapLibreWorker,
  INDIA_DEFAULT_CENTER,
  isWebGLSupported,
  MAP_ATTRIBUTION,
  MAP_ATTRIBUTION_OPTIONS,
  MAP_STYLE_URL,
} from '../lib/mapConfig';

const SOURCE_ID = 'civic-issues';

export function toGeoJsonFeatures(items: (MapClusterFeature | MapPointFeature)[]) {
  return {
    type: 'FeatureCollection' as const,
    features: items.map((item) =>
      item.type === 'cluster'
        ? {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: item.coordinates },
            properties: {
              kind: 'cluster',
              id: item.id,
              count: item.count,
              dominantCategory: item.dominantCategory,
            },
          }
        : {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: item.coordinates },
            properties: {
              kind: 'point',
              id: item.id,
              publicId: item.publicId,
              title: item.title,
              category: item.category,
              severity: item.severity,
              status: item.status,
              city: item.city ?? '',
            },
          },
    ),
  };
}

export function IssuesMapCanvas({
  data,
  layerMode,
  center,
  zoom,
  onViewportChange,
  onSelectIssue,
}: {
  data: MapIssuesResponse | undefined;
  layerMode: 'clusters' | 'heat';
  center?: [number, number] | undefined;
  zoom?: number | undefined;
  onViewportChange: (next: { bbox: string; zoom: number }) => void;
  onSelectIssue?: ((publicId: string) => void) | undefined;
}) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const onViewportRef = useRef(onViewportChange);
  useEffect(() => {
    onViewportRef.current = onViewportChange;
  }, [onViewportChange]);
  const onSelectRef = useRef(onSelectIssue);
  useEffect(() => {
    onSelectRef.current = onSelectIssue;
  }, [onSelectIssue]);

  const [webglReady] = useState(() => isWebGLSupported());
  const [mapLoaded, setMapLoaded] = useState(false);

  const geoJson = useMemo(() => toGeoJsonFeatures(data?.items ?? []), [data?.items]);

  useEffect(() => {
    if (!webglReady || !containerRef.current || mapRef.current) return;
    ensureMapLibreWorker();

    const map = new MapLibreMap({
      container: containerRef.current,
      style: MAP_STYLE_URL,
      center: center ?? INDIA_DEFAULT_CENTER,
      zoom: zoom ?? 4.5,
      attributionControl: false,
    });
    map.addControl(new NavigationControl(), 'top-right');
    map.addControl(new AttributionControl(MAP_ATTRIBUTION_OPTIONS), 'bottom-right');

    let timer: ReturnType<typeof setTimeout> | null = null;

    map.on('load', () => {
      map.addSource(SOURCE_ID, {
        type: 'geojson',
        data: toGeoJsonFeatures([]),
      });

      map.addLayer({
        id: 'issue-heat',
        type: 'heatmap',
        source: SOURCE_ID,
        layout: { visibility: layerMode === 'heat' ? 'visible' : 'none' },
        paint: {
          'heatmap-weight': [
            'case',
            ['==', ['get', 'kind'], 'cluster'],
            ['min', 1, ['/', ['get', 'count'], 100]],
            0.35,
          ],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 4, 0.8, 12, 2.2],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 18, 12, 32],
          'heatmap-opacity': 0.8,
        },
      });

      map.addLayer({
        id: 'issue-clusters',
        type: 'circle',
        source: SOURCE_ID,
        filter: ['==', ['get', 'kind'], 'cluster'],
        layout: { visibility: layerMode === 'clusters' ? 'visible' : 'none' },
        paint: {
          'circle-color': ['step', ['get', 'count'], '#0d9488', 50, '#d97706', 250, '#e11d48'],
          'circle-radius': ['step', ['get', 'count'], 16, 50, 22, 250, 28],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });

      map.addLayer({
        id: 'issue-cluster-count',
        type: 'symbol',
        source: SOURCE_ID,
        filter: ['==', ['get', 'kind'], 'cluster'],
        layout: {
          visibility: layerMode === 'clusters' ? 'visible' : 'none',
          'text-field': ['to-string', ['get', 'count']],
          'text-size': 12,
        },
        paint: {
          'text-color': '#ffffff',
        },
      });

      map.addLayer({
        id: 'issue-points',
        type: 'circle',
        source: SOURCE_ID,
        filter: ['==', ['get', 'kind'], 'point'],
        layout: { visibility: layerMode === 'clusters' ? 'visible' : 'none' },
        paint: {
          'circle-color': '#0f766e',
          'circle-radius': 7,
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });

      map.on('click', 'issue-clusters', (e) => {
        const feature = e.features?.[0];
        const geom = feature?.geometry as { type?: string; coordinates?: unknown } | undefined;
        if (!geom || geom.type !== 'Point' || !Array.isArray(geom.coordinates)) return;
        const [lng, lat] = geom.coordinates as [number, number];
        map.easeTo({ center: [lng, lat], zoom: Math.min(15, map.getZoom() + 2.5) });
      });

      map.on('click', 'issue-points', (e) => {
        const feature = e.features?.[0];
        const geom = feature?.geometry as { type?: string; coordinates?: unknown } | undefined;
        if (!feature || !geom || geom.type !== 'Point' || !Array.isArray(geom.coordinates)) return;
        const [lng, lat] = geom.coordinates as [number, number];
        const props = (feature.properties ?? {}) as Record<string, unknown>;
        const publicId = typeof props.publicId === 'string' ? props.publicId : '';
        const title = typeof props.title === 'string' ? props.title : publicId;
        const status = typeof props.status === 'string' ? props.status : '';

        // Build popup DOM nodes safely without HTML string injection
        const box = document.createElement('div');
        box.className = 'text-xs space-y-1 p-1';
        const idEl = document.createElement('div');
        idEl.className = 'font-mono font-semibold text-teal-800';
        idEl.textContent = publicId;
        const titleEl = document.createElement('div');
        titleEl.className = 'font-medium text-slate-900';
        titleEl.textContent = title;
        const statusEl = document.createElement('div');
        statusEl.className = 'text-slate-600';
        statusEl.textContent = status;
        const linkEl = document.createElement('a');
        linkEl.href = `/issues/${encodeURIComponent(publicId)}`;
        linkEl.className = 'inline-block font-semibold text-teal-700 underline';
        linkEl.textContent = t('issues.viewIssueBtn');
        linkEl.addEventListener('click', (ev) => {
          if (onSelectRef.current) {
            ev.preventDefault();
            onSelectRef.current(publicId);
          }
        });
        box.append(idEl, titleEl, statusEl, linkEl);

        new Popup({ closeButton: true, maxWidth: '240px' })
          .setLngLat([lng, lat])
          .setDOMContent(box)
          .addTo(map);
      });

      setMapLoaded(true);
    });

    map.on('moveend', () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const bounds = map.getBounds();
        const bbox = [
          bounds.getWest().toFixed(4),
          bounds.getSouth().toFixed(4),
          bounds.getEast().toFixed(4),
          bounds.getNorth().toFixed(4),
        ].join(',');
        onViewportRef.current({ bbox, zoom: Math.round(map.getZoom() * 10) / 10 });
      }, 250);
    });

    mapRef.current = map;

    return () => {
      if (timer) clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      setMapLoaded(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webglReady]);

  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;
    const source = mapRef.current.getSource<GeoJSONSource>(SOURCE_ID);
    void source?.setData(geoJson);
  }, [geoJson, mapLoaded]);

  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;
    const map = mapRef.current;
    map.setLayoutProperty('issue-heat', 'visibility', layerMode === 'heat' ? 'visible' : 'none');
    const showClusters = layerMode === 'clusters' ? 'visible' : 'none';
    map.setLayoutProperty('issue-clusters', 'visibility', showClusters);
    map.setLayoutProperty('issue-cluster-count', 'visibility', showClusters);
    map.setLayoutProperty('issue-points', 'visibility', showClusters);
  }, [layerMode, mapLoaded]);

  useEffect(() => {
    if (!mapLoaded || !mapRef.current || !center) return;
    mapRef.current.easeTo({ center, zoom: zoom ?? mapRef.current.getZoom(), duration: 400 });
  }, [center, zoom, mapLoaded]);

  if (!webglReady) {
    return (
      <div
        role="region"
        aria-label={t('map.exploreMapLabel')}
        className="space-y-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-xs dark:border-slate-700 dark:bg-slate-950"
      >
        <p className="font-semibold text-slate-900 dark:text-slate-100">
          {t('map.webglFallbackTitle')}
        </p>
        <p className="text-slate-600 dark:text-slate-400">{t('map.webglFallbackBody')}</p>
        {data && data.items.length > 0 && (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.slice(0, 12).map((item) => (
              <li
                key={item.id}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900"
              >
                {item.type === 'cluster' ? (
                  <span>
                    <strong>{item.count}</strong> {t('map.clusterIssuesLabel')} —{' '}
                    {t(`categories.${item.dominantCategory}`)}
                  </span>
                ) : (
                  <Link
                    to={`/issues/${item.publicId}`}
                    className="font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    {item.publicId}: {item.title}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] text-slate-500">{MAP_ATTRIBUTION}</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      aria-label={t('map.exploreMapLabel')}
      className="h-[460px] w-full overflow-hidden rounded-2xl border border-slate-300 dark:border-slate-700"
    />
  );
}
