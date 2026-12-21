import type {
  CreateIssueInput,
  IssueCategory,
  IssueSeverity,
  LocationSource,
} from '@civicconnect/shared';

const DRAFT_KEY = 'cc_issue_draft_v1';
const QUEUE_KEY = 'cc_issue_offline_queue_v1';

export interface IssueFormDraft {
  step: 1 | 2 | 3;
  category: IssueCategory;
  severity: IssueSeverity;
  lng: string;
  lat: string;
  locationSource: LocationSource;
  locationAccuracyM: number | null;
  locality: string;
  pincode: string;
  title: string;
  description: string;
  anonymousDisplay: boolean;
  updatedAt: string;
}

export interface OfflineQueuedReport {
  localId: string;
  payload: Omit<CreateIssueInput, 'images'>;
  savedAt: string;
}

export function createInitialDraft(): IssueFormDraft {
  return {
    step: 1,
    category: 'ROADS_POTHOLES',
    severity: 'MEDIUM',
    lng: '77.5946',
    lat: '12.9716',
    locationSource: 'MANUAL_PIN',
    locationAccuracyM: null,
    locality: '',
    pincode: '',
    title: '',
    description: '',
    anonymousDisplay: true,
    updatedAt: new Date().toISOString(),
  };
}

export function loadDraft(): IssueFormDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<IssueFormDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      ...createInitialDraft(),
      ...parsed,
    };
  } catch {
    return null;
  }
}

export function saveDraft(draft: IssueFormDraft): void {
  try {
    window.localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ ...draft, updatedAt: new Date().toISOString() }),
    );
  } catch {
    // Ignore storage quota restrictions cleanly
  }
}

export function clearDraft(): void {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Ignore
  }
}

export function loadQueuedReports(): OfflineQueuedReport[] {
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as OfflineQueuedReport[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineReport(
  payload: Omit<CreateIssueInput, 'images'>,
): OfflineQueuedReport {
  const entry: OfflineQueuedReport = {
    localId: `offline-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    payload,
    savedAt: new Date().toISOString(),
  };
  const existing = loadQueuedReports();
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify([...existing, entry]));
  } catch {
    // Ignore quota errors
  }
  return entry;
}

export function removeQueuedReport(localId: string): OfflineQueuedReport[] {
  const next = loadQueuedReports().filter((item) => item.localId !== localId);
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}
