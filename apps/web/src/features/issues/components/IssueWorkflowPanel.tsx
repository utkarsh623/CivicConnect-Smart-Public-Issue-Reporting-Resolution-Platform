import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, RotateCcw, Shield } from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  REJECTION_REASON_CODES,
  type AllowedTransitionSummary,
  type IssueImageRef,
  type PublicIssueDetail,
  type PublicUser,
  type RejectionReasonCode,
} from '@civicconnect/shared';
import {
  assignIssue,
  confirmIssueResolution,
  fetchStaffAssignees,
  reopenIssue,
  transitionIssueStatus,
  uploadAndVerifyIssuePhoto,
} from '../api/issuesApi';
import { compressIssueImage } from '../lib/imageCompress';

export function IssueWorkflowPanel({
  issue,
  user = null,
}: {
  issue: PublicIssueDetail;
  user?: PublicUser | null | undefined;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const staffTransitions = issue.allowedTransitions.filter(
    (tr) => tr.to !== 'CLOSED' && tr.to !== 'REOPENED',
  );
  const canAssign = Boolean(
    user &&
    (user.role === 'DEPARTMENT_MANAGER' ||
      user.role === 'STATE_ADMIN' ||
      user.role === 'SUPER_ADMIN') &&
    issue.authority &&
    (issue.status === 'UNDER_REVIEW' ||
      issue.status === 'REOPENED' ||
      issue.status === 'ASSIGNED' ||
      issue.status === 'IN_PROGRESS'),
  );

  const [selectedTransition, setSelectedTransition] = useState<AllowedTransitionSummary | null>(
    null,
  );
  const [remarks, setRemarks] = useState('');
  const [reasonCode, setReasonCode] = useState<RejectionReasonCode>('OUT_OF_SCOPE');
  const [masterIssueId, setMasterIssueId] = useState('');
  const [proofImages, setProofImages] = useState<IssueImageRef[]>([]);
  const [uploadingProof, setUploadingProof] = useState(false);

  const [assigneeId, setAssigneeId] = useState(issue.assignedTo ?? '');
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenRemarks, setReopenRemarks] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const assigneesQuery = useQuery({
    queryKey: ['staff', 'assignees'],
    queryFn: fetchStaffAssignees,
    enabled: canAssign,
  });

  const refreshIssue = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['issues', 'detail', issue.publicId] }),
      queryClient.invalidateQueries({ queryKey: ['issues', 'detail', issue.id] }),
      queryClient.invalidateQueries({ queryKey: ['staff', 'queue'] }),
    ]);
  };

  const transitionMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTransition) throw new Error('Choose a transition action first.');
      return transitionIssueStatus(issue.publicId, {
        to: selectedTransition.to,
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
        ...(selectedTransition.to === 'REJECTED' ? { rejectionReasonCode: reasonCode } : {}),
        ...(selectedTransition.requiresMasterIssueId
          ? { masterIssueId: masterIssueId.trim() }
          : {}),
        resolutionImages: proofImages,
      });
    },
    onSuccess: async (updated) => {
      setErrorMsg(null);
      setSuccessMsg(`${t('workflow.updatedPrefix')}: ${t(`statuses.${updated.status}`)}`);
      setSelectedTransition(null);
      setRemarks('');
      setProofImages([]);
      await refreshIssue();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Status update failed.'),
  });

  const assignMutation = useMutation({
    mutationFn: async () => {
      if (!issue.authority) throw new Error('No authority linked to this issue.');
      return assignIssue(issue.publicId, {
        authorityId: issue.authority.id,
        assignedTo: assigneeId || null,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('workflow.assignedSuccess'));
      await refreshIssue();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Assignment failed.'),
  });

  const confirmMutation = useMutation({
    mutationFn: () => confirmIssueResolution(issue.publicId),
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('workflow.confirmedSuccess'));
      await refreshIssue();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Confirmation failed.'),
  });

  const reopenMutation = useMutation({
    mutationFn: () =>
      reopenIssue(issue.publicId, { remarks: reopenRemarks.trim(), attachments: [] }),
    onSuccess: async () => {
      setErrorMsg(null);
      setReopenOpen(false);
      setReopenRemarks('');
      setSuccessMsg(t('workflow.reopenedSuccess'));
      await refreshIssue();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Reopen failed.'),
  });

  const handleProofUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingProof(true);
    setErrorMsg(null);
    try {
      const compressed = await compressIssueImage(file);
      const uploaded = await uploadAndVerifyIssuePhoto(compressed.blob, compressed.contentType);
      setProofImages((prev) => [...prev, uploaded].slice(0, 3));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Proof photo upload failed.');
    } finally {
      setUploadingProof(false);
    }
  };

  if (!issue.canConfirm && !issue.canReopen && staffTransitions.length === 0 && !canAssign) {
    return null;
  }

  return (
    <section className="space-y-4 rounded-2xl border border-teal-200 bg-teal-50/40 p-6 dark:border-teal-900 dark:bg-teal-950/20">
      <div className="flex items-center gap-2">
        <Shield className="h-4 w-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
        <h2 className="text-base font-semibold">{t('workflow.panelTitle')}</h2>
      </div>

      {successMsg && (
        <p
          role="status"
          className="rounded-lg bg-emerald-100 px-3 py-2 text-xs font-medium text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
        >
          {successMsg}
        </p>
      )}
      {errorMsg && (
        <p
          role="alert"
          className="rounded-lg bg-rose-100 px-3 py-2 text-xs font-medium text-rose-900 dark:bg-rose-950 dark:text-rose-200"
        >
          {errorMsg}
        </p>
      )}

      {/* Reporter Confirm / Reopen */}
      {(issue.canConfirm || issue.canReopen) && (
        <div className="flex flex-wrap gap-3">
          {issue.canConfirm && (
            <button
              type="button"
              disabled={confirmMutation.isPending}
              onClick={() => confirmMutation.mutate()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{t('workflow.confirmBtn')}</span>
            </button>
          )}
          {issue.canReopen && (
            <button
              type="button"
              onClick={() => setReopenOpen((v) => !v)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-amber-500 bg-white px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-50 dark:bg-slate-900 dark:text-amber-200"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>{t('workflow.reopenBtn')}</span>
            </button>
          )}
        </div>
      )}

      {reopenOpen && (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            reopenMutation.mutate();
          }}
          className="space-y-2 rounded-xl border border-amber-300 bg-white p-4 dark:border-amber-800 dark:bg-slate-900"
        >
          <label htmlFor="reopen-reason" className="block text-xs font-medium">
            {t('workflow.reopenReasonLabel')}
          </label>
          <textarea
            id="reopen-reason"
            required
            minLength={5}
            rows={2}
            value={reopenRemarks}
            onChange={(e) => setReopenRemarks(e.target.value)}
            className="w-full rounded-lg border border-slate-300 p-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={reopenMutation.isPending}
            className="min-h-9 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
          >
            {t('workflow.submitReopenBtn')}
          </button>
        </form>
      )}

      {/* Manager Quick Assignment */}
      {canAssign && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-52 flex-1">
            <label htmlFor="assign-staff-select" className="block text-xs font-medium">
              {t('workflow.assignStaffLabel')}
            </label>
            <select
              id="assign-staff-select"
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">{t('workflow.unassignedOption')}</option>
              {assigneesQuery.data?.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name} ({person.role})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={assignMutation.isPending}
            onClick={() => assignMutation.mutate()}
            className="min-h-10 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            {t('workflow.assignBtn')}
          </button>
        </div>
      )}

      {/* Staff / Mod / Admin State Transitions */}
      {staffTransitions.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {staffTransitions.map((tr) => {
              const active = selectedTransition?.to === tr.to;
              return (
                <button
                  key={tr.to}
                  type="button"
                  onClick={() => {
                    setSelectedTransition(active ? null : tr);
                    setErrorMsg(null);
                  }}
                  className={`min-h-10 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    active
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-300 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900'
                  }`}
                >
                  {t('workflow.moveToPrefix')} {t(`statuses.${tr.to}`)}
                </button>
              );
            })}
          </div>

          {selectedTransition && (
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                transitionMutation.mutate();
              }}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              {selectedTransition.to === 'REJECTED' && (
                <div>
                  <label htmlFor="reject-reason-code" className="block text-xs font-medium">
                    {t('workflow.rejectionReasonLabel')}
                  </label>
                  <select
                    id="reject-reason-code"
                    value={reasonCode}
                    onChange={(e) => setReasonCode(e.target.value as RejectionReasonCode)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {REJECTION_REASON_CODES.map((code) => (
                      <option key={code} value={code}>
                        {t(`rejectionReasons.${code}`)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedTransition.requiresMasterIssueId && (
                <div>
                  <label htmlFor="master-issue-id" className="block text-xs font-medium">
                    {t('workflow.masterIssueLabel')}
                  </label>
                  <input
                    id="master-issue-id"
                    type="text"
                    required
                    placeholder="CC-2026-000001"
                    value={masterIssueId}
                    onChange={(e) => setMasterIssueId(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              )}

              {selectedTransition.requiresResolutionPhoto && (
                <div>
                  <label htmlFor="resolution-proof" className="block text-xs font-medium">
                    <span className="inline-flex items-center gap-1.5">
                      <Camera className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      <span>{t('workflow.proofPhotoLabel')}</span>
                    </span>
                  </label>
                  <input
                    id="resolution-proof"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingProof}
                    onChange={(e) => void handleProofUpload(e)}
                    className="mt-1 block w-full text-xs file:mr-2 file:rounded file:border-0 file:bg-teal-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                  />
                  {proofImages.length > 0 && (
                    <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                      {proofImages.length} proof photo(s) uploaded and EXIF-stripped.
                    </p>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="transition-remarks" className="block text-xs font-medium">
                  {t('workflow.remarksLabel')}
                  {selectedTransition.requiresRemarks ? ' *' : ''}
                </label>
                <textarea
                  id="transition-remarks"
                  rows={2}
                  required={selectedTransition.requiresRemarks}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <button
                type="submit"
                disabled={transitionMutation.isPending || uploadingProof}
                className="min-h-10 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {t('workflow.applyTransitionBtn')}
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
