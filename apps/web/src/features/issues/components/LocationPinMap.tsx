import { AttributionControl, Map as MapLibreMap, Marker, NavigationControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ensureMapLibreWorker,
  INDIA_DEFAULT_CENTER,
  isWebGLSupported,
  MAP_ATTRIBUTION,
  MAP_ATTRIBUTION_OPTIONS,
  MAP_STYLE_URL,
} from '../lib/mapConfig';

export function LocationPinMap({
  pin,
  onChange,
}: {
  pin: [number, number] | null;
  onChange: (nextLng: number, nextLat: number) => void;
}) {
  const [lng, lat] = pin ?? INDIA_DEFAULT_CENTER;
  const selected = Boolean(pin);
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const hasMarker = useRef(selected);
  const markerRef = useRef<Marker | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const [webglReady] = useState(() => isWebGLSupported());

  useEffect(() => {
    if (!webglReady || !containerRef.current || mapRef.current) return;
    ensureMapLibreWorker();

    const map = new MapLibreMap({
      container: containerRef.current,
      style: MAP_STYLE_URL,
      center: [lng, lat],
      zoom: selected ? 13 : 4,
      attributionControl: false,
    });
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new AttributionControl(MAP_ATTRIBUTION_OPTIONS), 'bottom-right');

    const marker = new Marker({ color: '#0f766e', draggable: true }).setLngLat([lng, lat]);
    if (selected) marker.addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLngLat();
      onChangeRef.current(
        Math.round(pos.lng * 1_000_000) / 1_000_000,
        Math.round(pos.lat * 1_000_000) / 1_000_000,
      );
    });

    map.on('click', (e) => {
      onChangeRef.current(
        Math.round(e.lngLat.lng * 1_000_000) / 1_000_000,
        Math.round(e.lngLat.lat * 1_000_000) / 1_000_000,
      );
    });

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      marker.remove();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // Initial mount creates map once; subsequent coordinate updates move marker below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webglReady]);

  useEffect(() => {
    if (!markerRef.current || !mapRef.current) return;
    if (!selected) {
      markerRef.current.remove();
      hasMarker.current = false;
      return;
    }
    markerRef.current.setLngLat([lng, lat]);
    if (!hasMarker.current) markerRef.current.addTo(mapRef.current);
    mapRef.current.easeTo({
      center: [lng, lat],
      ...(!hasMarker.current ? { zoom: 13 } : {}),
      duration: 350,
    });
    hasMarker.current = true;
  }, [lng, lat, selected]);

  if (!webglReady) {
    return (
      <div
        role="region"
        aria-label={t('map.pinPickerLabel')}
        className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400"
      >
        <p className="font-semibold">{t('map.webglFallbackTitle')}</p>
        <p className="mt-1">{t('map.webglFallbackBody')}</p>
        <p className="mt-1 font-mono">
          {selected ? `[${lng.toFixed(5)}, ${lat.toFixed(5)}]` : t('issues.locationRequired')}
        </p>
        <p className="mt-1 text-[11px]">{MAP_ATTRIBUTION}</p>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div
        ref={containerRef}
        aria-label={t('map.pinPickerLabel')}
        className="h-64 w-full overflow-hidden rounded-xl border border-slate-300 dark:border-slate-700"
      />
      <p className="text-xs text-slate-600 dark:text-slate-400">{t('map.pinPickerHint')}</p>
    </div>
  );
}
