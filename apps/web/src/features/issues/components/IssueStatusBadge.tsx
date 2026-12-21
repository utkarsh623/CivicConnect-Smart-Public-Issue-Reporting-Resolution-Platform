import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CopyCheck,
  FileCheck,
  RotateCcw,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IssueStatus } from '@civicconnect/shared';

const STATUS_STYLE: Record<IssueStatus, string> = {
  SUBMITTED: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  UNDER_REVIEW: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200',
  ASSIGNED: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  IN_PROGRESS: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200',
  RESOLVED: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  CLOSED: 'bg-slate-200 text-slate-900 dark:bg-slate-800 dark:text-slate-200',
  REJECTED: 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200',
  DUPLICATE: 'bg-purple-100 text-purple-900 dark:bg-purple-950 dark:text-purple-200',
  REOPENED: 'bg-yellow-100 text-yellow-900 dark:bg-yellow-950 dark:text-yellow-200',
};

function StatusIcon({ status }: { status: IssueStatus }) {
  switch (status) {
    case 'SUBMITTED':
    case 'UNDER_REVIEW':
      return <Clock className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'ASSIGNED':
      return <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'IN_PROGRESS':
      return <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'RESOLVED':
      return <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'CLOSED':
      return <FileCheck className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'REJECTED':
      return <XCircle className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'DUPLICATE':
      return <CopyCheck className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'REOPENED':
      return <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

export function IssueStatusBadge({ status }: { status: IssueStatus }) {
  const { t } = useTranslation();
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}
    >
      <StatusIcon status={status} />
      <span>{t(`statuses.${status}`)}</span>
    </span>
  );
}
