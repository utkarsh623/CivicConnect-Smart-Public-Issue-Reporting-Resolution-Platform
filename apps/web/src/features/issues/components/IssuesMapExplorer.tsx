import { useQuery } from '@tanstack/react-query';
import { Compass, Flame, Layers, List, Map as MapIcon, Share2 } from 'lucide-react';
import { lazy, Suspense, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  ISSUE_STATUSES,
  type IssueCategory,
  type IssueSeverity,
  type IssueStatus,
} from '@civicconnect/shared';
import { fetchMapIssues, fetchNearbyIssues, fetchPublicIssues } from '../api/issuesApi';
import {
  formatDistance,
  INDIA_CITY_PRESETS,
  INDIA_DEFAULT_BBOX,
  INDIA_DEFAULT_CENTER,
} from '../lib/mapConfig';
import { IssueCard } from './IssueCard';

const IssuesMapCanvas = lazy(() =>
  import('./IssuesMapCanvas').then((m) => ({ default: m.IssuesMapCanvas })),
);

export function IssuesMapExplorer() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [copiedLink, setCopiedLink] = useState(false);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);

  const view = searchParams.get('view') === 'list' ? 'list' : 'map';
  const layerMode = searchParams.get('layer') === 'heat' ? 'heat' : 'clusters';
  const category = searchParams.get('category') ?? '';
  const status = searchParams.get('status') ?? '';
  const severity = searchParams.get('severity') ?? '';
  const stateFilter = searchParams.get('state') ?? '';
  const cityFilter = searchParams.get('city') ?? '';
  const bbox = searchParams.get('bbox') ?? INDIA_DEFAULT_BBOX;
  const zoom = Number(searchParams.get('zoom') ?? '4.5') || 4.5;
  const nearLng = searchParams.get('lng');
  const nearLat = searchParams.get('lat');
  const radius = Number(searchParams.get('radius') ?? '5000') || 5000;

  const hasNearbyPin =
    nearLng !== null &&
    nearLat !== null &&
    Number.isFinite(Number(nearLng)) &&
    Number.isFinite(Number(nearLat));

  const mapCenter: [number, number] = hasNearbyPin
    ? [Number(nearLng), Number(nearLat)]
    : INDIA_DEFAULT_CENTER;

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === '') {
              next.delete(k);
            } else {
              next.set(k, v);
            }
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const mapQuery = useQuery({
    queryKey: [
      'issues',
      'map',
      { bbox, zoom, category, status, severity, stateFilter, cityFilter, layerMode },
    ],
    queryFn: () =>
      fetchMapIssues({
        bbox,
        zoom,
        ...(category ? { category: category as IssueCategory } : {}),
        ...(status ? { status: status as IssueStatus } : {}),
        ...(severity ? { severity: severity as IssueSeverity } : {}),
        ...(stateFilter ? { state: stateFilter } : {}),
        ...(cityFilter ? { city: cityFilter } : {}),
        mode: layerMode === 'heat' ? 'heat' : 'auto',
        limit: 250,
      }),
    enabled: view === 'map',
    placeholderData: (prev) => prev,
  });

  const listQuery = useQuery({
    queryKey: [
      'issues',
      'explore-list',
      { bbox, category, status, severity, stateFilter, cityFilter },
    ],
    queryFn: () =>
      fetchPublicIssues({
        bbox,
        ...(category ? { category: category as IssueCategory } : {}),
        ...(status ? { status: status as IssueStatus } : {}),
        ...(severity ? { severity: severity as IssueSeverity } : {}),
        ...(stateFilter ? { state: stateFilter } : {}),
        ...(cityFilter ? { city: cityFilter } : {}),
        sort: 'newest',
        page: 1,
        limit: 12,
      }),
    enabled: view === 'list',
    placeholderData: (prev) => prev,
  });

  const nearbyQuery = useQuery({
    queryKey: ['issues', 'nearby', { nearLng, nearLat, radius, category, status, severity }],
    queryFn: () =>
      fetchNearbyIssues({
        lng: Number(nearLng),
        lat: Number(nearLat),
        radius,
        ...(category ? { category: category as IssueCategory } : {}),
        ...(status ? { status: status as IssueStatus } : {}),
        ...(severity ? { severity: severity as IssueSeverity } : {}),
        page: 1,
        limit: 10,
      }),
    enabled: hasNearbyPin,
  });

  const handleNearMe = () => {
    setGeoMessage(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoMessage(t('issues.gpsUnavailable'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lng = pos.coords.longitude;
        const lat = pos.coords.latitude;
        const d = 0.06;
        updateParams({
          lng: lng.toFixed(5),
          lat: lat.toFixed(5),
          radius: '5000',
          zoom: '12',
          bbox: `${(lng - d).toFixed(4)},${(lat - d).toFixed(4)},${(lng + d).toFixed(4)},${(lat + d).toFixed(4)}`,
        });
      },
      () => setGeoMessage(t('issues.gpsUnavailable')),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleCityJump = (cityName: string) => {
    const preset = INDIA_CITY_PRESETS.find((c) => c.name === cityName);
    if (!preset) {
      updateParams({
        city: null,
        state: null,
        lng: null,
        lat: null,
        bbox: INDIA_DEFAULT_BBOX,
        zoom: '4.5',
      });
      return;
    }
    const d = 0.2;
    updateParams({
      city: preset.name,
      state: preset.state,
      lng: String(preset.lng),
      lat: String(preset.lat),
      zoom: String(preset.zoom),
      bbox: `${(preset.lng - d).toFixed(4)},${(preset.lat - d).toFixed(4)},${(preset.lng + d).toFixed(4)},${(preset.lat + d).toFixed(4)}`,
    });
  };

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => updateParams({ view: 'map' })}
            aria-pressed={view === 'map'}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              view === 'map'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
            }`}
          >
            <MapIcon className="h-4 w-4" aria-hidden="true" />
            <span>{t('map.viewMap')}</span>
          </button>
          <button
            type="button"
            onClick={() => updateParams({ view: 'list' })}
            aria-pressed={view === 'list'}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              view === 'list'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
            }`}
          >
            <List className="h-4 w-4" aria-hidden="true" />
            <span>{t('map.viewList')}</span>
          </button>
          {view === 'map' && (
            <>
              <button
                type="button"
                onClick={() => updateParams({ layer: 'clusters' })}
                aria-pressed={layerMode === 'clusters'}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                  layerMode === 'clusters'
                    ? 'border-teal-700 bg-teal-50 text-teal-900 dark:bg-teal-950 dark:text-teal-200'
                    : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                }`}
              >
                <Layers className="h-4 w-4" aria-hidden="true" />
                <span>{t('map.layerClusters')}</span>
              </button>
              <button
                type="button"
                onClick={() => updateParams({ layer: 'heat' })}
                aria-pressed={layerMode === 'heat'}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                  layerMode === 'heat'
                    ? 'border-amber-600 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
                    : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                }`}
              >
                <Flame className="h-4 w-4" aria-hidden="true" />
                <span>{t('map.layerHeatmap')}</span>
              </button>
            </>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleNearMe}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Compass className="h-4 w-4" aria-hidden="true" />
            <span>{t('map.nearMe')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyShareLink()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            <span>{copiedLink ? t('map.linkCopied') : t('map.shareLink')}</span>
          </button>
        </div>
      </div>

      {geoMessage && <p className="text-xs text-amber-800 dark:text-amber-300">{geoMessage}</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label htmlFor="map-city" className="block text-xs font-medium">
            {t('map.jumpCityLabel')}
          </label>
          <select
            id="map-city"
            value={cityFilter}
            onChange={(e) => handleCityJump(e.target.value)}
            className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('map.allIndia')}</option>
            {INDIA_CITY_PRESETS.map((city) => (
              <option key={city.name} value={city.name}>
                {city.name}, {city.state}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="map-category" className="block text-xs font-medium">
            {t('issues.categoryLabel')}
          </label>
          <select
            id="map-category"
            value={category}
            onChange={(e) => updateParams({ category: e.target.value || null })}
            className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('issues.allCategories')}</option>
            {ISSUE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {t(`categories.${cat}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="map-status" className="block text-xs font-medium">
            {t('map.statusFilterLabel')}
          </label>
          <select
            id="map-status"
            value={status}
            onChange={(e) => updateParams({ status: e.target.value || null })}
            className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('issues.allStatuses')}</option>
            {ISSUE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {t(`statuses.${st}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="map-severity" className="block text-xs font-medium">
            {t('issues.severityLabel')}
          </label>
          <select
            id="map-severity"
            value={severity}
            onChange={(e) => updateParams({ severity: e.target.value || null })}
            className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('issues.allSeverities')}</option>
            {ISSUE_SEVERITIES.map((sev) => (
              <option key={sev} value={sev}>
                {t(`severities.${sev}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="map-radius" className="block text-xs font-medium">
            {t('map.radiusLabel')}
          </label>
          <select
            id="map-radius"
            value={String(radius)}
            onChange={(e) => updateParams({ radius: e.target.value })}
            className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="1000">1 km</option>
            <option value="2000">2 km</option>
            <option value="5000">5 km</option>
            <option value="10000">10 km</option>
            <option value="25000">25 km</option>
          </select>
        </div>
      </div>

      {view === 'map' && (
        <div className="space-y-3">
          {mapQuery.data && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span>
                {t('map.inViewportCount', { count: mapQuery.data.totalInBbox })} ·{' '}
                {mapQuery.data.mode === 'clusters'
                  ? t('map.modeClustersLabel')
                  : mapQuery.data.mode === 'heat'
                    ? t('map.modeHeatLabel')
                    : t('map.modePointsLabel')}
              </span>
              {mapQuery.data.capped && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                  {t('map.cappedNotice')}
                </span>
              )}
            </div>
          )}

          <Suspense
            fallback={
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950">
                {t('map.loadingMap')}
              </div>
            }
          >
            <IssuesMapCanvas
              data={mapQuery.data}
              layerMode={layerMode}
              center={mapCenter}
              zoom={zoom}
              onViewportChange={({ bbox: nextBbox, zoom: nextZoom }) =>
                updateParams({ bbox: nextBbox, zoom: String(nextZoom) })
              }
              onSelectIssue={(publicId) => void navigate(`/issues/${publicId}`)}
            />
          </Suspense>
        </div>
      )}

      {view === 'list' && (
        <div className="space-y-3">
          {listQuery.isPending && (
            <p className="text-xs text-slate-600 dark:text-slate-400">{t('issues.loadingList')}</p>
          )}
          {listQuery.data && listQuery.data.items.length === 0 && (
            <p className="rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
              {t('issues.emptyList')}
            </p>
          )}
          {listQuery.data && listQuery.data.items.length > 0 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {listQuery.data.items.map((issue) => (
                <IssueCard key={issue.id} issue={issue} />
              ))}
            </div>
          )}
          <Link
            to="/issues"
            className="inline-block text-xs font-semibold text-teal-700 underline dark:text-teal-400"
          >
            {t('map.openFullList')}
          </Link>
        </div>
      )}

      {hasNearbyPin && nearbyQuery.data && (
        <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <h3 className="text-sm font-semibold">
            {t('map.nearbyResultsTitle', {
              count: nearbyQuery.data.total,
              radiusKm: (radius / 1000).toFixed(1),
            })}
          </h3>
          {nearbyQuery.data.items.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-400">{t('issues.emptyList')}</p>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {nearbyQuery.data.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                >
                  <Link
                    to={`/issues/${item.publicId}`}
                    className="font-medium text-teal-700 hover:underline dark:text-teal-400"
                  >
                    {item.publicId}: {item.title}
                  </Link>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] dark:bg-slate-800">
                    {formatDistance(item.distanceM)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
