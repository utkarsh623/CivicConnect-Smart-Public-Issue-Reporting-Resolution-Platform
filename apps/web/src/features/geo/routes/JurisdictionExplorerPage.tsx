import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ISSUE_CATEGORIES } from '@civicconnect/shared';
import { fetchGeoUnits, fetchPublicAuthorities, resolveCoordinates } from '../api/geoApi';

export function JurisdictionExplorerPage({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation();
  const [lng, setLng] = useState('77.5946');
  const [lat, setLat] = useState('12.9716');
  const [category, setCategory] = useState<string>('ROADS_POTHOLES');
  const [queryCoords, setQueryCoords] = useState<{
    lng: number;
    lat: number;
    category: string;
  } | null>(null);

  const statesQuery = useQuery({
    queryKey: ['geo', 'states'],
    queryFn: () => fetchGeoUnits({ type: 'STATE' }),
  });

  const authoritiesQuery = useQuery({
    queryKey: ['authorities', 'public'],
    queryFn: fetchPublicAuthorities,
  });

  const resolutionQuery = useQuery({
    queryKey: ['geo', 'resolve', queryCoords],
    queryFn: () => resolveCoordinates(queryCoords!.lng, queryCoords!.lat, queryCoords!.category),
    enabled: queryCoords !== null,
  });

  const triggerPreset = (nextLng: string, nextLat: string) => {
    setLng(nextLng);
    setLat(nextLat);
    setQueryCoords({ lng: Number(nextLng), lat: Number(nextLat), category });
  };

  const handleResolveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedLng = Number(lng);
    const parsedLat = Number(lat);
    if (!Number.isFinite(parsedLng) || !Number.isFinite(parsedLat)) {
      return;
    }
    setQueryCoords({ lng: parsedLng, lat: parsedLat, category });
  };

  const statusBadge = (status: string) => {
    if (status === 'AUTHORITY_ACTIVE') {
      return {
        label: t('geo.statusActive'),
        cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
      };
    }
    if (status === 'AUTHORITY_NOT_ACTIVE') {
      return {
        label: t('geo.statusNotActive'),
        cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
      };
    }
    return {
      label: t('geo.statusNone'),
      cls: 'bg-slate-200 text-slate-900 dark:bg-slate-800 dark:text-slate-200',
    };
  };

  return (
    <div className="space-y-6">
      {embedded ? (
        statesQuery.data && (
          <p className="text-xs text-slate-500">
            {t('geo.statesCount')}: {statesQuery.data.length}
          </p>
        )
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-2xl font-bold">{t('pages.exploreTitle')}</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {t('pages.exploreSubtitle')}
          </p>
          {statesQuery.data && (
            <p className="mt-2 text-xs text-slate-500">
              {t('geo.statesCount')}: {statesQuery.data.length}
            </p>
          )}
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <MapPin className="h-5 w-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          <h2 className="text-lg font-semibold">{t('geo.checkerTitle')}</h2>
        </div>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{t('geo.checkerHint')}</p>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => triggerPreset('77.5946', '12.9716')}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {t('geo.presetBlr')}
          </button>
          <button
            type="button"
            onClick={() => triggerPreset('72.8777', '19.0760')}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {t('geo.presetMum')}
          </button>
          <button
            type="button"
            onClick={() => triggerPreset('85.1376', '25.5941')}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {t('geo.presetPat')}
          </button>
        </div>

        <form onSubmit={handleResolveSubmit} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="geo-lng" className="block text-xs font-medium">
              {t('geo.lngLabel')}
            </label>
            <input
              id="geo-lng"
              type="text"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label htmlFor="geo-lat" className="block text-xs font-medium">
              {t('geo.latLabel')}
            </label>
            <input
              id="geo-lat"
              type="text"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label htmlFor="geo-cat" className="block text-xs font-medium">
              Category
            </label>
            <select
              id="geo-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              {ISSUE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="min-h-10 w-full rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950"
            >
              {resolutionQuery.isFetching ? t('geo.checking') : t('geo.checkBtn')}
            </button>
          </div>
        </form>

        {resolutionQuery.data && (
          <div className="mt-5 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            {(() => {
              const badge = statusBadge(resolutionQuery.data.routing.status);
              return (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badge.cls}`}>
                    {badge.label}
                  </span>
                  {resolutionQuery.data.routing.authority && (
                    <span className="text-sm font-semibold">
                      {resolutionQuery.data.routing.authority.name}
                    </span>
                  )}
                </div>
              );
            })()}

            <p className="text-sm text-slate-700 dark:text-slate-300">
              {resolutionQuery.data.routing.message}
            </p>

            {resolutionQuery.data.routing.department && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {t('geo.departmentLabel')}:{' '}
                <strong>{resolutionQuery.data.routing.department.name}</strong>
              </p>
            )}

            <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-slate-500">{t('geo.stateLabel')}</dt>
                <dd className="font-medium">
                  {resolutionQuery.data.jurisdiction.state?.name ?? t('geo.unmapped')}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('geo.districtLabel')}</dt>
                <dd className="font-medium">
                  {resolutionQuery.data.jurisdiction.district?.name ?? t('geo.unmapped')}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('geo.cityLabel')}</dt>
                <dd className="font-medium">
                  {resolutionQuery.data.jurisdiction.city?.name ?? t('geo.unmapped')}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('geo.wardLabel')}</dt>
                <dd className="font-medium">
                  {resolutionQuery.data.jurisdiction.ward?.name ?? t('geo.unmapped')}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-semibold">{t('geo.directoryTitle')}</h2>
        {authoritiesQuery.data && authoritiesQuery.data.items.length === 0 && (
          <p className="mt-2 text-sm text-slate-500">{t('geo.noAuthorities')}</p>
        )}
        {authoritiesQuery.data && authoritiesQuery.data.items.length > 0 && (
          <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
            {authoritiesQuery.data.items.map((auth) => (
              <li
                key={auth.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
              >
                <div>
                  <span className="font-medium">{auth.name}</span>
                  <span className="ml-2 text-xs text-slate-500">({auth.stateName})</span>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium dark:bg-slate-800">
                  {auth.onboardingStatus}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
