import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { PublicIssueDetail } from '@civicconnect/shared';
import { getTurnstileSiteKey, TurnstileWidget } from '../../../components/ui/TurnstileWidget';
import { createIssueReport } from '../api/issuesApi';
import {
  loadQueuedReports,
  removeQueuedReport,
  type OfflineQueuedReport,
} from '../lib/offlineDraftQueue';

interface OfflineReportsProps {
  userId: string | undefined;
  canSync: boolean;
  reports: OfflineQueuedReport[];
  onChange: (reports: OfflineQueuedReport[]) => void;
}

export function OfflineReports({ userId, canSync, reports, onChange }: OfflineReportsProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const siteKey = getTurnstileSiteKey();
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitted = useRef(new Set<string>());
  const [receipts, setReceipts] = useState<PublicIssueDetail[]>([]);

  function remove(localId: string) {
    try {
      onChange(removeQueuedReport(localId, userId));
      submitted.current.delete(localId);
      setError(null);
      return true;
    } catch {
      setError(t('issues.removeFailed'));
      return false;
    }
  }

  async function sync() {
    if (!canSync || syncing || (siteKey && !token)) return;
    setSyncing(true);
    setError(null);
    const created: PublicIssueDetail[] = [];
    try {
      const pending = loadQueuedReports(userId);
      // Only send reports the user saw when clicking Sync. Each challenge works once.
      for (const item of reports) {
        if (!pending.some((entry) => entry.localId === item.localId)) continue;
        // If storage failed after a successful POST, retry only the local removal.
        if (submitted.current.has(item.localId)) {
          if (!remove(item.localId)) break;
          continue;
        }
        const issue = await createIssueReport(item.payload, token ?? undefined);
        submitted.current.add(item.localId);
        created.push(issue);
        if (!remove(item.localId) || siteKey) break;
      }
    } catch {
      setError(t('issues.syncFailed'));
    } finally {
      if (siteKey) {
        setToken(null);
        setResetKey((k) => k + 1);
      }
      if (created.length) {
        setReceipts((prev) => [...prev, ...created]);
        void queryClient.invalidateQueries({ queryKey: ['issues'] });
        void queryClient.invalidateQueries({ queryKey: ['me', 'issues'] });
      }
      onChange(loadQueuedReports(userId));
      setSyncing(false);
    }
  }

  if (!reports.length && !receipts.length && !error) return null;
  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      {receipts.length > 0 && (
        <div role="status" className="text-sm text-teal-800 dark:text-teal-300">
          <p className="font-semibold">{t('issues.createdHeading')}</p>
          {receipts.map((issue) => (
            <Link key={issue.publicId} to={`/issues/${issue.publicId}`} className="block underline">
              {issue.publicId}
            </Link>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
          {error}
        </p>
      )}
      {reports.length > 0 && (
        <>
          <h2 className="text-sm font-semibold">
            {t('issues.queuedTitle')} ({reports.length})
          </h2>
          <ul className="space-y-2 text-xs">
            {reports.map((item) => (
              <li
                key={item.localId}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800"
              >
                <span className="wrap-anywhere">
                  <strong>{item.payload.title}</strong> ({t(`categories.${item.payload.category}`)})
                </span>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => remove(item.localId)}
                  className="text-rose-700 hover:underline dark:text-rose-400"
                >
                  {t('issues.discardQueued')}
                </button>
              </li>
            ))}
          </ul>
          {canSync && (
            <TurnstileWidget siteKey={siteKey} resetKey={resetKey} onTokenChange={setToken} />
          )}
          <button
            type="button"
            disabled={!canSync || syncing || Boolean(siteKey && !token)}
            onClick={() => void sync()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {t(siteKey ? 'issues.syncNext' : 'issues.syncQueued')}
          </button>
        </>
      )}
    </section>
  );
}
