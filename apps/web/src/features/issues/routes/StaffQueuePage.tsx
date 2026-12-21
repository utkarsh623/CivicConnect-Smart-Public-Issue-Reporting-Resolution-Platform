import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  ISSUE_CATEGORIES,
  ISSUE_STATUSES,
  type IssueCategory,
  type IssueStatus,
  type PublicUser,
  type StaffQueueQuery,
} from '@civicconnect/shared';
import { bulkAssignIssues, fetchStaffAssignees, fetchStaffQueue } from '../api/issuesApi';
import { IssueStatusBadge } from '../components/IssueStatusBadge';

export function StaffQueuePage({ user = null }: { user?: PublicUser | null | undefined }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<StaffQueueQuery['sort']>('priority');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkAssignee, setBulkAssignee] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const canBulkAssign = Boolean(
    user &&
    (user.role === 'DEPARTMENT_MANAGER' ||
      user.role === 'STATE_ADMIN' ||
      user.role === 'SUPER_ADMIN'),
  );

  const queueQuery = useQuery({
    queryKey: ['staff', 'queue', { status, category, sort, page }],
    queryFn: () =>
      fetchStaffQueue({
        ...(status ? { status: status as IssueStatus } : {}),
        ...(category ? { category: category as IssueCategory } : {}),
        sort,
        page,
        limit: 15,
      }),
    placeholderData: (prev) => prev,
  });

  const assigneesQuery = useQuery({
    queryKey: ['staff', 'assignees'],
    queryFn: fetchStaffAssignees,
    enabled: canBulkAssign,
  });

  const bulkMutation = useMutation({
    mutationFn: async () => {
      const targetAuthorityId =
        user?.authorityId ??
        queueQuery.data?.items.find((item) => selectedIds.includes(item.publicId))?.authority?.id;
      if (!targetAuthorityId) {
        throw new Error('Selected issue does not have an active authority.');
      }
      return bulkAssignIssues({
        issueIds: selectedIds,
        authorityId: targetAuthorityId,
        assignedTo: bulkAssignee || null,
      });
    },
    onSuccess: async (res) => {
      setFeedback(
        `${t('staff.bulkAssignedMsg', { count: res.updatedIds.length })}${res.errors.length ? ` (${res.errors.length} skipped)` : ''}`,
      );
      setSelectedIds([]);
      await queryClient.invalidateQueries({ queryKey: ['staff', 'queue'] });
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : 'Bulk assignment failed.'),
  });

  const toggleSelection = (publicId: string) => {
    setSelectedIds((prev) =>
      prev.includes(publicId) ? prev.filter((id) => id !== publicId) : [...prev, publicId],
    );
  };

  const totalPages = Math.max(1, Math.ceil((queueQuery.data?.total ?? 0) / 15));

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-2xl font-bold">{t('staff.title')}</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t('staff.subtitle')}</p>
      </section>

      <section className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label htmlFor="staff-status" className="block text-xs font-medium">
            {t('map.statusFilterLabel')}
          </label>
          <select
            id="staff-status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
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
          <label htmlFor="staff-category" className="block text-xs font-medium">
            {t('issues.categoryLabel')}
          </label>
          <select
            id="staff-category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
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
          <label htmlFor="staff-sort" className="block text-xs font-medium">
            {t('issues.sortLabel')}
          </label>
          <select
            id="staff-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as StaffQueueQuery['sort'])}
            className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="priority">{t('issues.sortPriority')}</option>
            <option value="sla">{t('staff.sortSla')}</option>
            <option value="newest">{t('issues.sortNewest')}</option>
          </select>
        </div>
      </section>

      {canBulkAssign && selectedIds.length > 0 && (
        <section className="flex flex-wrap items-center gap-3 rounded-xl border border-teal-300 bg-teal-50 p-3 text-xs dark:border-teal-800 dark:bg-teal-950/40">
          <span className="font-semibold">
            {t('staff.selectedCount', { count: selectedIds.length })}
          </span>
          <select
            aria-label={t('workflow.assignStaffLabel')}
            value={bulkAssignee}
            onChange={(e) => setBulkAssignee(e.target.value)}
            className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('workflow.unassignedOption')}</option>
            {assigneesQuery.data?.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={bulkMutation.isPending}
            onClick={() => bulkMutation.mutate()}
            className="min-h-9 rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white"
          >
            {t('staff.bulkAssignBtn')}
          </button>
        </section>
      )}

      {feedback && (
        <p
          role="status"
          className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium dark:bg-slate-800"
        >
          {feedback}
        </p>
      )}

      {queueQuery.isPending && (
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('issues.loadingList')}</p>
      )}

      {queueQuery.data && queueQuery.data.items.length === 0 && (
        <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900">
          {t('staff.emptyQueue')}
        </p>
      )}

      {queueQuery.data && queueQuery.data.items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  {canBulkAssign && <th className="p-3" aria-label="Select" />}
                  <th className="p-3">ID</th>
                  <th className="p-3">{t('issues.titleLabel')}</th>
                  <th className="p-3">{t('map.statusFilterLabel')}</th>
                  <th className="p-3">{t('issues.priorityLabel')}</th>
                  <th className="p-3">{t('staff.assigneeColumn')}</th>
                  <th className="p-3">{t('staff.slaColumn')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {queueQuery.data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    {canBulkAssign && (
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${item.publicId}`}
                          checked={selectedIds.includes(item.publicId)}
                          onChange={() => toggleSelection(item.publicId)}
                        />
                      </td>
                    )}
                    <td className="p-3 font-mono font-semibold text-teal-800 dark:text-teal-300">
                      <Link to={`/issues/${item.publicId}`} className="hover:underline">
                        {item.publicId}
                      </Link>
                    </td>
                    <td className="p-3 font-medium">
                      <Link to={`/issues/${item.publicId}`} className="hover:underline">
                        {item.title}
                      </Link>
                    </td>
                    <td className="p-3">
                      <IssueStatusBadge status={item.status} />
                    </td>
                    <td className="p-3 font-mono">{item.priorityScore}</td>
                    <td className="p-3">{item.assignedToName ?? '—'}</td>
                    <td className="p-3">
                      {item.slaDueAt ? new Date(item.slaDueAt).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="min-h-9 rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-50"
              >
                {t('issues.prevPage')}
              </button>
              <span>{t('issues.pageOf', { page, totalPages })}</span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="min-h-9 rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-50"
              >
                {t('issues.nextPage')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
