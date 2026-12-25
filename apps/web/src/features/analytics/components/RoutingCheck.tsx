import { useMutation } from '@tanstack/react-query';
import {
  ISSUE_CATEGORIES,
  INDIA_BOUNDING_BOX,
  type LocationResolutionResult,
} from '@civicconnect/shared';
import { useTranslation } from 'react-i18next';
import { field, primary, read } from './management';

export function RoutingCheck() {
  const { t } = useTranslation();
  const check = useMutation({
    mutationFn: (params: URLSearchParams) =>
      read<LocationResolutionResult>('/geo/resolve?' + params.toString()),
  });
  const routing = check.data?.routing;
  return (
    <div className="space-y-3">
      <p>{t('management.checkHint')}</p>
      <form
        onChange={() => check.reset()}
        onSubmit={(e) => {
          e.preventDefault();
          const params = new URLSearchParams();
          new FormData(e.currentTarget).forEach((value, key) => {
            if (typeof value === 'string') params.set(key, value);
          });
          check.mutate(params);
        }}
      >
        <fieldset
          disabled={check.isPending}
          className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <label>
            {t('management.lng')}
            <input
              name="lng"
              type="number"
              step="any"
              required
              min={INDIA_BOUNDING_BOX.minLng}
              max={INDIA_BOUNDING_BOX.maxLng}
              className={field}
            />
          </label>
          <label>
            {t('management.lat')}
            <input
              name="lat"
              type="number"
              step="any"
              required
              min={INDIA_BOUNDING_BOX.minLat}
              max={INDIA_BOUNDING_BOX.maxLat}
              className={field}
            />
          </label>
          <label>
            {t('issues.categoryLabel')}
            <select name="category" className={field}>
              {ISSUE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t('categories.' + c)}
                </option>
              ))}
            </select>
          </label>
          <button className={primary}>
            {t(check.isPending ? 'management.loading' : 'management.check')}
          </button>
        </fieldset>
      </form>
      {check.error && <p role="alert">{check.error.message}</p>}
      {routing && check.data && (
        <div role="status" className="space-y-2 rounded-xl bg-slate-100 p-4 dark:bg-slate-800">
          <h3 className="font-semibold">{t('management.' + routing.status)}</h3>
          <p>
            {Object.values(check.data.jurisdiction)
              .map((unit) => unit?.name)
              .filter(Boolean)
              .join(' › ') || t('management.noMatch')}
          </p>
          {routing.authority && (
            <p>
              {routing.authority.name} · {t('management.' + routing.authority.onboardingStatus)}
            </p>
          )}
          {routing.status === 'AUTHORITY_ACTIVE' && (
            <p>{routing.department?.name ?? t('management.noDepartment')}</p>
          )}
          {routing.candidateAuthorities.length > 1 && (
            <p>
              {t('management.otherMatches')} ·{' '}
              {routing.candidateAuthorities
                .slice(1)
                .map((a) => a.name)
                .join(', ')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
