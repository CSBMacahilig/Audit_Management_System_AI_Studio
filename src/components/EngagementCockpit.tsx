import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ModalPortal } from './ModalPortal';
import type {
  AuditDivisionRiskScale,
  AuditEngagement,
  AuditRiskLevel,
  EngagementMilestone,
  EngagementTeamMember,
  EngagementTeamRole,
  PreFieldworkDoc,
  PreFieldworkDocKey,
  PreFieldworkDocStatus,
  SizingConfig,
  UniverseEntity,
} from '../data/auditData';
import { formatDateForDisplay, toDateInputValue } from '../utils/date';
import {
  AutoAssignPoolMember,
  autoAssignPlanEngagements,
  buildDefaultDocumentRequests,
  buildDefaultMilestones,
  computeReadinessChecks,
  ensureIsoEngagementDates,
  hydrateEngagementWorkflow,
  PRE_DOC_STATUSES,
  rescheduleEngagementData,
} from '../utils/engagementWorkflow';
import { canTransitionEngagementStatus, EngagementStatus } from '../utils/brw';
import { getAuditRiskLevel } from '../utils/riskScale';
import { sanitizeText } from '../utils/security';
import { fetchMasterData } from '../utils/db';
import {
  buildDocumentText,
  COCKPIT_DOCS,
  countWorkDays,
  DEFAULT_LETTERHEAD,
  defaultSubject,
  docCode,
  documentFileName,
  documentToWordHtml,
  getDocDef,
  Letterhead,
  longDate,
} from '../utils/engagementDocuments';
import { createZipBlob, downloadBlob } from '../utils/zip';

type CockpitTab = 'details' | 'team' | 'timeline' | 'documents' | 'history';

const TEAM_ROLES: EngagementTeamRole[] = [
  'Engagement supervisor',
  'Audit-in-charge',
  'Staff auditor',
  'IT auditor',
  'Subject-matter expert',
];

const READINESS_TAB: Record<string, CockpitTab> = {
  scope: 'details',
  addressee: 'details',
  aic: 'team',
  team2: 'team',
  indep: 'team',
  dates: 'timeline',
  nl: 'documents',
  ta: 'documents',
  drl: 'documents',
};

const INPUT =
  'w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 text-xs disabled:opacity-60 disabled:cursor-not-allowed';
const LABEL = 'block text-[11px] font-semibold text-slate-600 dark:text-purple-200/80 mb-1';
const BTN_PRIMARY =
  'px-3.5 py-1.5 rounded-md bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const BTN_SECONDARY =
  'px-3.5 py-1.5 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/85 dark:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-white/15 disabled:opacity-50 disabled:cursor-not-allowed';
const CARD =
  'bg-white/80 dark:bg-[#1B1330]/80 border border-slate-200/85 dark:border-purple-300/15 rounded-lg shadow-2xs';

export interface CockpitAuditor {
  name: string;
  role: string;
  skills?: string;
  canApproveHead?: boolean;
  canApproveIndependent?: boolean;
}

export interface CockpitAuditee {
  key: string;
  head: string;
  unit: string;
  title: string;
}

export interface EngagementCockpitProps {
  engagement: AuditEngagement;
  allEngagements: AuditEngagement[];
  universe: UniverseEntity[];
  auditors: CockpitAuditor[];
  auditees: CockpitAuditee[];
  auditTypes: string[];
  statuses: string[];
  sizingConfigs: SizingConfig[];
  riskScales: AuditDivisionRiskScale[];
  actor: string;
  canEdit: boolean;
  onUpdate: (engagement: AuditEngagement) => void;
  onDelete: (engagementId: string) => void;
  onBack: () => void;
  onOpenFieldwork: (engagement: AuditEngagement) => void;
}

const isoOf = (value: string | undefined, year: number): string =>
  toDateInputValue(value) || toDateInputValue(`${value ?? ''} ${year}`);

const stamp = (): string =>
  new Date().toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const statusTone = (status: string): string => {
  switch (status) {
    case 'Closed':
      return 'bg-slate-200 text-slate-700';
    case 'In progress':
      return 'bg-blue-100 text-blue-800';
    case 'Reporting':
      return 'bg-amber-100 text-amber-900';
    case 'Scheduled':
      return 'bg-indigo-100 text-indigo-800';
    case 'Deferred':
      return 'bg-orange-100 text-orange-800';
    case 'Cancelled':
      return 'bg-rose-100 text-rose-800';
    default:
      return 'bg-white text-slate-700 border border-slate-300';
  }
};

const riskTone = (level: AuditRiskLevel): string =>
  level === 'High'
    ? 'bg-rose-200 text-rose-900'
    : level === 'Medium'
    ? 'bg-amber-200 text-amber-900'
    : 'bg-emerald-200 text-emerald-900';

const docStatusTone = (status: PreFieldworkDocStatus): string =>
  status === 'Sent'
    ? 'bg-[#DCEFE2] text-[#1E6339]'
    : status === 'Signed'
    ? 'bg-[#DCE8FB] text-[#1D4ED8]'
    : status === 'For signature'
    ? 'bg-amber-100 text-amber-900'
    : 'bg-white text-slate-700 border border-slate-300';

/** Drops team rows where no auditor was chosen so empty rows are never saved. */
function withCleanTeam(eng: AuditEngagement): AuditEngagement {
  if (!eng.teamMembers) return eng;
  return { ...eng, teamMembers: eng.teamMembers.filter((m) => m.name?.trim()) };
}

function describeChanges(before: AuditEngagement, after: AuditEngagement): string {
  const parts: string[] = [];
  if (before.status !== after.status) parts.push(`status ${before.status} → ${after.status}`);
  const detailKeys: (keyof AuditEngagement)[] = [
    'title', 'category', 'entityName', 'objectives', 'scope', 'criteria',
    'addresseeName', 'addresseeTitle', 'copyFurnished', 'budgetedHours',
  ];
  if (detailKeys.some((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))) parts.push('details');
  if (JSON.stringify(before.teamMembers) !== JSON.stringify(after.teamMembers)) parts.push('audit team');
  if (JSON.stringify(before.workflowMilestones) !== JSON.stringify(after.workflowMilestones)) parts.push('timeline');
  if (JSON.stringify(before.preFieldworkDocs) !== JSON.stringify(after.preFieldworkDocs)) parts.push('documents');
  return parts.length ? `Engagement updated: ${parts.join(', ')}` : 'Engagement updated';
}

export const EngagementCockpit: React.FC<EngagementCockpitProps> = ({
  engagement,
  allEngagements,
  universe,
  auditors,
  auditees,
  auditTypes,
  statuses,
  sizingConfigs,
  riskScales,
  actor,
  canEdit,
  onUpdate,
  onDelete,
  onBack,
  onOpenFieldwork,
}) => {
  const [baseline, setBaseline] = useState<AuditEngagement>(() => hydrateEngagementWorkflow(engagement));
  const [draft, setDraft] = useState<AuditEngagement>(baseline);
  const [tab, setTab] = useState<CockpitTab>('details');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<PreFieldworkDocKey>('NL');
  const [editText, setEditText] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [drlInput, setDrlInput] = useState('');
  const [showReschedule, setShowReschedule] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [rsStart, setRsStart] = useState('');
  const [rsEnd, setRsEnd] = useState('');
  const [rsReason, setRsReason] = useState('');
  const [rsStatus, setRsStatus] = useState('Keep current');
  const [rsError, setRsError] = useState<string | null>(null);
  const [letterhead, setLetterhead] = useState<Letterhead>(DEFAULT_LETTERHEAD);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(baseline), [draft, baseline]);

  // Follow changes made elsewhere (e.g. saved by another screen) unless the user has pending edits.
  useEffect(() => {
    const incoming = hydrateEngagementWorkflow(engagement);
    setBaseline((prevBaseline) => {
      if (JSON.stringify(incoming) === JSON.stringify(prevBaseline)) return prevBaseline;
      setDraft((prevDraft) =>
        JSON.stringify(prevDraft) === JSON.stringify(prevBaseline) ? incoming : prevDraft
      );
      return incoming;
    });
  }, [engagement]);

  useEffect(() => {
    fetchMasterData<Partial<Letterhead>>('letterhead_config', {}).then((lh) => {
      if (lh && typeof lh === 'object') {
        setLetterhead({
          orgName: lh.orgName?.trim() || DEFAULT_LETTERHEAD.orgName,
          iaUnit: lh.iaUnit?.trim() || DEFAULT_LETTERHEAD.iaUnit,
        });
      }
    });
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const readiness = useMemo(() => computeReadinessChecks(withCleanTeam(draft)), [draft]);
  const year = draft.year || 2026;
  const docs = draft.preFieldworkDocs!;
  const team = draft.teamMembers ?? [];
  const milestones = draft.workflowMilestones ?? [];
  const todayIso = new Date().toISOString().slice(0, 10);

  const patch = (changes: Partial<AuditEngagement>) => setDraft((prev) => ({ ...prev, ...changes }));

  /** Saves everything in the draft. Section "Save" buttons and the top "Save" all use this. */
  const commit = (source: AuditEngagement = draft, options?: { skipLog?: boolean; message?: string }) => {
    const cleaned = withCleanTeam(source);
    const checks = computeReadinessChecks(cleaned);
    const now = new Date().toISOString();
    const logEntry = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: stamp(),
      actor,
      action: options?.message ?? describeChanges(baseline, cleaned),
    };
    const next: AuditEngagement = {
      ...cleaned,
      readyRatio: checks.ratio,
      modifiedBy: actor,
      modifiedAt: now,
      activityLog: options?.skipLog ? cleaned.activityLog : [logEntry, ...(cleaned.activityLog ?? [])],
    };
    onUpdate(next);
    const hydrated = hydrateEngagementWorkflow(next);
    setBaseline(hydrated);
    setDraft(hydrated);
    return hydrated;
  };

  const saveWithNotice = (message: string) => {
    if (!dirty) {
      setNotice({ tone: 'ok', text: 'Nothing to save. Everything is already up to date.' });
      return;
    }
    commit();
    setNotice({ tone: 'ok', text: message });
  };

  const discard = () => {
    setDraft(baseline);
    setDocError(null);
    setEditText(false);
    setNotice({ tone: 'ok', text: 'Unsaved changes discarded.' });
  };

  const goBack = () => {
    if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) return;
    onBack();
  };

  // ── Status ────────────────────────────────────────────────────────────────
  const statusOptions = useMemo(() => {
    const all = [...new Set([...statuses, baseline.status, draft.status])];
    return all.filter(
      (s) =>
        s === baseline.status ||
        canTransitionEngagementStatus(baseline.status as EngagementStatus, s as EngagementStatus)
    );
  }, [statuses, baseline.status, draft.status]);

  // ── Entity link ───────────────────────────────────────────────────────────
  const linkedEntity = universe.find(
    (u) => u.name.trim().toLowerCase() === draft.entityName.trim().toLowerCase()
  );
  const entityOptions = linkedEntity || !draft.entityName
    ? universe
    : [
        {
          id: '__current',
          code: '—',
          name: draft.entityName,
          riskLevel: draft.riskLevel,
        } as UniverseEntity,
        ...universe,
      ];

  const changeEntity = (entityId: string) => {
    const entity = universe.find((u) => u.id === entityId);
    if (!entity) return;
    const level = getAuditRiskLevel(entity.riskScore, entity.auditDivisionId, riskScales);
    patch({
      entityName: entity.name,
      department: entity.division || draft.department,
      auditDivisionId: entity.auditDivisionId ?? draft.auditDivisionId,
      likelihood: entity.likelihood,
      impact: entity.impact,
      riskScore: entity.riskScore,
      riskLevel: level,
    });
  };

  // ── Team ──────────────────────────────────────────────────────────────────
  const sizing = useMemo(() => {
    if (sizingConfigs.length === 0) return null;
    const complexity = (draft.complexity ?? '').trim().toLowerCase();
    const byName = sizingConfigs.find(
      (s) => s.sizeName.toLowerCase() === complexity || s.code.toLowerCase() === complexity
    );
    if (byName) return byName;
    return [...sizingConfigs].sort(
      (a, b) =>
        Math.abs(a.budgetedHours - (draft.budgetedHours || 0)) -
        Math.abs(b.budgetedHours - (draft.budgetedHours || 0))
    )[0];
  }, [sizingConfigs, draft.complexity, draft.budgetedHours]);

  const assignedHours = team.reduce((sum, m) => sum + (Number(m.hours) || 0), 0);
  const namedTeamNames = team.map((m) => m.name.trim().toLowerCase()).filter(Boolean);
  const duplicateAuditors = namedTeamNames.filter((n, i) => namedTeamNames.indexOf(n) !== i);

  const syncLeadership = (members: EngagementTeamMember[]): Partial<AuditEngagement> => {
    const named = members.filter((m) => m.name.trim());
    const aic = named.find((m) => m.role === 'Audit-in-charge');
    const sup = named.find((m) => m.role === 'Engagement supervisor');
    return {
      teamMembers: members,
      lead: aic?.name ?? 'Unassigned',
      ...(sup ? { headReviewer: sup.name } : {}),
    };
  };

  const updateMember = (index: number, change: Partial<EngagementTeamMember>) => {
    const next = team.map((m, i) => (i === index ? { ...m, ...change } : m));
    patch(syncLeadership(next));
  };

  const addMember = () => {
    const role: EngagementTeamRole = team.some((m) => m.role === 'Audit-in-charge') ? 'Staff auditor' : 'Audit-in-charge';
    patch(syncLeadership([...team, { name: '', role, hours: 0, indep: false }]));
  };

  const removeMember = (index: number) => patch(syncLeadership(team.filter((_, i) => i !== index)));

  const autoAssign = () => {
    if (draft.status !== 'Planned' && draft.status !== 'Scheduled') {
      setNotice({ tone: 'error', text: 'Auto-assign is only available while the engagement is Planned or Scheduled.' });
      return;
    }
    if (auditors.length < 2) {
      setNotice({ tone: 'error', text: 'Add at least two active auditors in Access & permissions before using auto-assign.' });
      return;
    }
    if (team.some((m) => m.name.trim()) && !window.confirm('Replace the current team with an automatic assignment?')) return;
    const pool: AutoAssignPoolMember[] = auditors.map((a) => ({
      name: a.name,
      role: a.role || 'Auditor',
      skills: a.skills || '',
      canApproveHead: Boolean(a.canApproveHead),
      canApproveIndependent: Boolean(a.canApproveIndependent),
      annualCapacity: 1200,
    }));
    const result = autoAssignPlanEngagements(
      [{ ...draft, teamMembers: [] }],
      allEngagements.filter((e) => e.id !== draft.id),
      pool,
      sizingConfigs,
      actor,
      true
    );
    const assigned = result.updatedEngagements[0];
    if (!assigned || result.assignedCount === 0 || !assigned.teamMembers?.length) {
      setNotice({ tone: 'error', text: 'Auto-assign could not build a team from the available auditors.' });
      return;
    }
    patch({
      teamMembers: assigned.teamMembers,
      lead: assigned.lead,
      headReviewer: assigned.headReviewer,
      independentReviewer: assigned.independentReviewer,
    });
    setNotice({ tone: 'ok', text: 'Team assigned. Review the hours, then choose Save team.' });
  };

  const saveTeam = () => {
    if (team.some((m) => !m.name.trim() && (Number(m.hours) || 0) > 0)) {
      setNotice({ tone: 'error', text: 'Choose an auditor for every row that has hours, or remove the row.' });
      return;
    }
    if (duplicateAuditors.length > 0) {
      setNotice({ tone: 'error', text: `${duplicateAuditors[0]} is listed more than once. Each auditor can appear once.` });
      return;
    }
    saveWithNotice('Audit team saved.');
  };

  // ── Timeline ──────────────────────────────────────────────────────────────
  const rebuildTimeline = () => {
    const someDone = milestones.some((m) => m.done);
    if (
      milestones.length > 0 &&
      !window.confirm(
        `Rebuild all activity dates from the engagement dates (${draft.startDate} – ${draft.endDate})?${
          someDone ? ' Completed activities keep their done status.' : ''
        } Your date edits will be replaced.`
      )
    ) {
      return;
    }
    const fresh = buildDefaultMilestones({ ...draft, workflowMilestones: undefined });
    const merged = fresh.map((m) => {
      const old = milestones.find((o) => o.key === m.key);
      return old?.done ? { ...m, done: true, doneAt: old.doneAt } : { ...m, done: old?.done ?? false, doneAt: old?.doneAt };
    });
    patch({ workflowMilestones: merged });
  };

  const updateMilestone = (id: string, change: Partial<EngagementMilestone>) =>
    patch({ workflowMilestones: milestones.map((m) => (m.id === id ? { ...m, ...change } : m)) });

  const milestoneProblem = (m: EngagementMilestone): string | null => {
    const s = isoOf(m.startDate, year);
    const e = isoOf(m.endDate, year);
    if (!s || !e) return 'Start and end dates are required.';
    if (e < s) return 'End date is before start date.';
    return null;
  };

  const saveTimeline = () => {
    const bad = milestones.find((m) => milestoneProblem(m));
    if (bad) {
      setNotice({ tone: 'error', text: `${bad.label}: ${milestoneProblem(bad)}` });
      return;
    }
    if (milestones.some((m) => !m.label.trim())) {
      setNotice({ tone: 'error', text: 'Every activity needs a name.' });
      return;
    }
    saveWithNotice('Timeline saved.');
  };

  const gantt = useMemo(() => {
    const rows = milestones
      .map((m) => ({ m, s: isoOf(m.startDate, year), e: isoOf(m.endDate, year) }))
      .filter((r) => r.s && r.e && r.e >= r.s);
    if (rows.length === 0) return null;
    const min = rows.reduce((a, r) => (r.s < a ? r.s : a), rows[0].s);
    const max = rows.reduce((a, r) => (r.e > a ? r.e : a), rows[0].e);
    const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
    const span = Math.max(1, day(max) - day(min) + 1);
    const ticks: { label: string; pct: number }[] = [];
    const cursor = new Date(`${min}T00:00:00Z`);
    const step = span > 90 ? 14 : 7;
    for (let d = 0; d < span; d += step) {
      if ((d / span) * 100 > 92) break; // keep the last label inside the chart
      const at = new Date(cursor);
      at.setUTCDate(at.getUTCDate() + d);
      ticks.push({
        label: at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
        pct: (d / span) * 100,
      });
    }
    const todayPct = ((day(todayIso) - day(min)) / span) * 100;
    return { rows, min, span, day, ticks, todayPct: todayPct >= 0 && todayPct <= 100 ? todayPct : null };
  }, [milestones, year, todayIso]);

  // ── Documents ─────────────────────────────────────────────────────────────
  const doc: PreFieldworkDoc = docs[selectedDoc];
  const def = getDocDef(selectedDoc);
  const generatedText = useMemo(
    () => buildDocumentText(draft, selectedDoc, letterhead),
    [draft, selectedDoc, letterhead]
  );
  const shownText = doc.bodyText?.trim() ? doc.bodyText : generatedText;
  const usingCustomText = Boolean(doc.bodyText?.trim());

  const updateDoc = (key: PreFieldworkDocKey, change: Partial<PreFieldworkDoc>) => {
    setDraft((prev) => {
      const current = prev.preFieldworkDocs![key];
      return { ...prev, preFieldworkDocs: { ...prev.preFieldworkDocs!, [key]: { ...current, ...change } } };
    });
  };

  const setDocStatus = (key: PreFieldworkDocKey, status: PreFieldworkDocStatus) => {
    const current = docs[key];
    const needsSigner = status === 'Signed' || status === 'Sent';
    if (needsSigner && !current.signer?.trim()) {
      setDocError('Choose who signs this document before marking it Signed or Sent.');
      return;
    }
    if (key === 'NL' && status === 'Sent' && !draft.addresseeName?.trim()) {
      setDocError('The notification letter needs an addressee. Add one in Details first.');
      return;
    }
    setDocError(null);
    const todayDisplay = formatDateForDisplay(todayIso);
    const nextDoc: PreFieldworkDoc = {
      ...current,
      status,
      signedAt: needsSigner ? current.signedAt || todayDisplay : status === 'Draft' || status === 'For signature' ? undefined : current.signedAt,
      sentAt: status === 'Sent' ? current.sentAt || todayDisplay : undefined,
      ...(key === 'NL' && status === 'Sent'
        ? { sentTo: `${draft.addresseeName}${draft.addresseeTitle ? ` (${draft.addresseeTitle})` : ''}` }
        : {}),
    };
    const nextDocs = { ...docs, [key]: nextDoc };
    let nextMilestones = milestones;
    if (key === 'NL' && status === 'Sent') {
      nextMilestones = milestones.map((m) => (m.key === 'notify' ? { ...m, done: true, doneAt: todayDisplay } : m));
    }
    let nextRequests = draft.documentRequests ?? [];
    if (key === 'DRL' && status === 'Sent' && nextRequests.length === 0) {
      nextRequests = buildDefaultDocumentRequests(draft, nextDocs);
    }
    patch({ preFieldworkDocs: nextDocs, workflowMilestones: nextMilestones, documentRequests: nextRequests });
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(shownText);
      setNotice({ tone: 'ok', text: 'Document text copied.' });
    } catch {
      setNotice({ tone: 'error', text: 'Copy is blocked by the browser. Select the text and copy it manually.' });
    }
  };

  const wordHtmlFor = (key: PreFieldworkDocKey): string => {
    const d = docs[key];
    const text = d.bodyText?.trim() ? d.bodyText : buildDocumentText(draft, key, letterhead);
    return documentToWordHtml(draft, key, text, letterhead, d.status);
  };

  const downloadWord = () => {
    downloadBlob(
      new Blob(['\ufeff', wordHtmlFor(selectedDoc)], { type: 'application/msword' }),
      documentFileName(draft, selectedDoc)
    );
  };

  const downloadAll = () => {
    const blob = createZipBlob(
      COCKPIT_DOCS.map((d) => ({ name: documentFileName(draft, d.key), content: wordHtmlFor(d.key) }))
    );
    downloadBlob(blob, `${docCode(draft, 'NL').replace(/-NL$/, '')}-documents.zip`);
  };

  const saveDocument = () => {
    if (!dirty) {
      setNotice({ tone: 'ok', text: 'Nothing to save. Everything is already up to date.' });
      return;
    }
    commit();
    setEditText(false);
    setNotice({ tone: 'ok', text: `${def.title} saved.` });
  };

  // ── Reschedule & delete ───────────────────────────────────────────────────
  const openReschedule = () => {
    const { startIso, endIso } = ensureIsoEngagementDates(draft);
    setRsStart(startIso);
    setRsEnd(endIso);
    setRsReason('');
    setRsStatus('Keep current');
    setRsError(null);
    setShowReschedule(true);
  };

  const rescheduleStatusOptions = ['Planned', 'Scheduled', 'Deferred'].filter(
    (s) => s !== draft.status && canTransitionEngagementStatus(draft.status as EngagementStatus, s as EngagementStatus)
  );

  const applyReschedule = () => {
    if (!rsStart || !rsEnd) return setRsError('Choose both a start and an end date.');
    if (rsEnd < rsStart) return setRsError('The end date must be on or after the start date.');
    if (rsReason.trim().length < 5) return setRsError('Give a reason (at least 5 characters) so the change is traceable.');
    const { startIso, endIso } = ensureIsoEngagementDates(draft);
    if (rsStart === startIso && rsEnd === endIso && rsStatus === 'Keep current') {
      return setRsError('The dates are unchanged.');
    }
    const rescheduled = rescheduleEngagementData(
      withCleanTeam(draft),
      rsStart,
      rsEnd,
      sanitizeText(rsReason, 300),
      rsStatus,
      actor
    );
    commit(rescheduled, { skipLog: true });
    setShowReschedule(false);
    setNotice({ tone: 'ok', text: 'Engagement rescheduled. Open activities moved with the new dates.' });
  };

  const deleteBlockers: string[] = [];
  if (['In progress', 'Reporting', 'Closed'].includes(baseline.status)) {
    deleteBlockers.push(`The engagement is ${baseline.status.toLowerCase()}. Set it to Cancelled instead to keep the record.`);
  }
  if (baseline.workingNotes.length > 0 || baseline.findings.length > 0 || baseline.files.length > 0) {
    deleteBlockers.push('It already has working notes, findings or files. Set it to Cancelled instead to keep the record.');
  }

  // ── Render ────────────────────────────────────────────────────────────────
  const tabs: { id: CockpitTab; label: string }[] = [
    { id: 'details', label: 'Details' },
    { id: 'team', label: 'Audit team' },
    { id: 'timeline', label: 'Timeline' },
    { id: 'documents', label: 'Documents' },
    { id: 'history', label: 'History' },
  ];
  const progressPct = Math.round((readiness.doneCount / readiness.totalCount) * 100);
  const dateRange = `${formatDateForDisplay(draft.startDate)} – ${formatDateForDisplay(draft.endDate)}`;
  const typeOptions = [...new Set([...auditTypes, draft.category].filter(Boolean))];
  const addresseeOptions = auditees.filter((a) => a.head);

  return (
    <div className="space-y-4 text-xs text-slate-800 dark:text-purple-100">
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={goBack} className="inline-flex items-center gap-1.5 text-[#492785] dark:text-purple-300 font-semibold cursor-pointer hover:underline">
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Annual plan
        </button>
        {dirty && canEdit && (
          <div role="status" className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-400/40">
            <span className="font-semibold text-amber-900 dark:text-amber-100">Unsaved changes</span>
            <button type="button" onClick={discard} className={BTN_SECONDARY}>Discard</button>
            <button type="button" onClick={() => saveWithNotice('Changes saved.')} className={BTN_PRIMARY}>Save</button>
          </div>
        )}
      </div>

      {notice && (
        <div
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`px-3 py-2 rounded-md border text-xs font-medium ${
            notice.tone === 'error'
              ? 'bg-rose-50 border-rose-300 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200'
              : 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Header + readiness */}
      <section className={`${CARD} overflow-hidden`}>
        <div className="p-4 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="font-mono-tabular text-[11px] font-semibold tracking-wide text-slate-500 dark:text-purple-300/80 uppercase">
              {draft.ref} · {draft.category}
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-purple-50 mt-0.5 break-words">{draft.title || 'Untitled engagement'}</h2>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span className={`px-2 py-0.5 rounded-full font-semibold ${statusTone(draft.status)}`}>● {draft.status}</span>
              <span className={`px-1.5 py-0.5 rounded font-mono-tabular font-bold ${riskTone(draft.riskLevel)}`}>
                {draft.likelihood}×{draft.impact}={draft.riskScore}
              </span>
              <span className="font-semibold">{draft.riskLevel}</span>
              <span className="text-slate-500 dark:text-purple-300/80">{draft.entityName} · {dateRange}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="cockpit-status" className={LABEL}>Status</label>
              <select
                id="cockpit-status"
                value={draft.status}
                disabled={!canEdit}
                onChange={(e) => patch({ status: e.target.value })}
                className={`${INPUT} min-w-[140px]`}
              >
                {statusOptions.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <button type="button" disabled={!canEdit || ['Closed', 'Cancelled'].includes(baseline.status)} onClick={openReschedule} className={BTN_SECONDARY}>
              Reschedule
            </button>
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => setShowDelete(true)}
              className="px-3.5 py-1.5 rounded-md border border-rose-400 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Delete
            </button>
          </div>
        </div>
        <div className="border-t border-slate-200/85 dark:border-purple-300/15 px-4 py-3 space-y-2.5">
          <div className="flex items-center gap-3">
            <span className="font-mono-tabular text-[11px] font-semibold tracking-wider text-slate-500 dark:text-purple-300/80">READINESS</span>
            <span className="font-mono-tabular font-bold">{readiness.doneCount} of {readiness.totalCount}</span>
            <div
              className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={readiness.totalCount}
              aria-valuenow={readiness.doneCount}
              aria-label="Engagement readiness"
            >
              <div className="h-full bg-[#492785] transition-all" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-1.5">
            {readiness.checks.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setTab(READINESS_TAB[c.id] ?? 'details')}
                  title={c.done ? 'Done' : c.hint}
                  className="inline-flex items-center gap-1.5 text-left cursor-pointer hover:underline"
                >
                  <span aria-hidden="true" className={c.done ? 'text-emerald-700 dark:text-emerald-300 font-bold' : 'text-slate-400'}>{c.done ? '✓' : '○'}</span>
                  <span className={c.done ? '' : 'text-slate-700 dark:text-purple-100'}>{c.label}</span>
                  <span className="sr-only">{c.done ? '(done)' : '(not done)'}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Tabs */}
      <div role="tablist" aria-label="Engagement sections" className="flex flex-wrap gap-5 border-b border-slate-200 dark:border-purple-300/15">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            id={`cockpit-tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls={`cockpit-panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`pb-2 -mb-px border-b-2 font-semibold cursor-pointer ${
              tab === t.id
                ? 'border-[#492785] text-[#492785] dark:text-purple-200 dark:border-purple-300'
                : 'border-transparent text-slate-500 dark:text-purple-300/70 hover:text-slate-800'
            }`}
          >
            <span className="font-mono-tabular text-[10px] mr-1 opacity-70">{i + 1}</span>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`cockpit-panel-${tab}`} aria-labelledby={`cockpit-tab-${tab}`}>
        <fieldset disabled={!canEdit} className="min-w-0 border-0 p-0 m-0">
          {/* DETAILS */}
          {tab === 'details' && (
            <div className={`${CARD} p-4 space-y-4`}>
              <div>
                <label htmlFor="cockpit-entity" className={LABEL}>Auditable entity</label>
                <select
                  id="cockpit-entity"
                  value={linkedEntity?.id ?? '__current'}
                  onChange={(e) => changeEntity(e.target.value)}
                  className={INPUT}
                >
                  {entityOptions.map((u) => (
                    <option key={u.id} value={u.id} disabled={u.id === '__current'}>
                      {u.code} · {u.name} ({u.riskLevel})
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-purple-300/70">
                  Changing the entity updates the division and the risk score, which is recalculated against that division&apos;s scale.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cockpit-title" className={LABEL}>Engagement title</label>
                  <input id="cockpit-title" className={INPUT} value={draft.title} maxLength={160} onChange={(e) => patch({ title: e.target.value })} />
                  {!draft.title.trim() && <p className="mt-1 text-[11px] text-rose-600">A title is required.</p>}
                </div>
                <div>
                  <label htmlFor="cockpit-type" className={LABEL}>Audit type</label>
                  <select id="cockpit-type" className={INPUT} value={draft.category} onChange={(e) => patch({ category: e.target.value })}>
                    {typeOptions.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL}>Engagement dates</label>
                  <div className={`${INPUT} flex items-center justify-between`}>
                    <span>{dateRange}</span>
                    <span className="text-[11px] text-slate-500">Use Reschedule to change</span>
                  </div>
                </div>
                <div>
                  <label htmlFor="cockpit-hours" className={LABEL}>Budgeted hours</label>
                  <input
                    id="cockpit-hours"
                    type="number"
                    min={0}
                    className={INPUT}
                    value={draft.budgetedHours}
                    onChange={(e) => patch({ budgetedHours: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cockpit-objectives" className={LABEL}>Objectives</label>
                  <textarea id="cockpit-objectives" rows={4} className={INPUT} value={draft.objectives ?? ''} onChange={(e) => patch({ objectives: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="cockpit-scope" className={LABEL}>Scope</label>
                  <textarea id="cockpit-scope" rows={4} className={INPUT} value={draft.scope ?? ''} onChange={(e) => patch({ scope: e.target.value })} />
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="cockpit-criteria" className={LABEL}>Criteria</label>
                  <textarea id="cockpit-criteria" rows={2} className={INPUT} value={draft.criteria ?? ''} onChange={(e) => patch({ criteria: e.target.value })} />
                </div>
              </div>
              <div>
                <h3 className="font-bold text-slate-900 dark:text-purple-50 mb-2">Auditee details</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="cockpit-addressee" className={LABEL}>Addressee</label>
                    <input
                      id="cockpit-addressee"
                      list="cockpit-auditee-list"
                      className={INPUT}
                      value={draft.addresseeName ?? ''}
                      placeholder="Select or type a name"
                      onChange={(e) => {
                        const name = e.target.value;
                        const match = addresseeOptions.find((a) => a.head === name);
                        patch({
                          addresseeName: name,
                          ...(match ? { addresseeTitle: match.title } : {}),
                        });
                      }}
                    />
                    <datalist id="cockpit-auditee-list">
                      {addresseeOptions.map((a) => (
                        <option key={a.key} value={a.head}>{a.unit}</option>
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label htmlFor="cockpit-addressee-title" className={LABEL}>Addressee title</label>
                    <input id="cockpit-addressee-title" className={INPUT} value={draft.addresseeTitle ?? ''} onChange={(e) => patch({ addresseeTitle: e.target.value })} />
                  </div>
                  <div>
                    <label htmlFor="cockpit-cc" className={LABEL}>Copy furnished</label>
                    <input id="cockpit-cc" className={INPUT} value={draft.copyFurnished ?? ''} onChange={(e) => patch({ copyFurnished: e.target.value })} />
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" className={BTN_SECONDARY} onClick={() => onOpenFieldwork(baseline)}>Open in Fieldwork</button>
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={!draft.title.trim()}
                  onClick={() => saveWithNotice('Engagement details saved.')}
                >
                  Save details
                </button>
              </div>
            </div>
          )}

          {/* TEAM */}
          {tab === 'team' && (
            <div className={`${CARD} p-4`}>
              <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">Audit team</h3>
                  <p className="text-slate-500 dark:text-purple-300/75 mt-0.5">Assign the team, their roles and hours. Each member declares independence before fieldwork.</p>
                  {sizing && (
                    <p className="text-slate-500 dark:text-purple-300/75 mt-0.5">
                      Standard for this engagement · {sizing.sizeName}: {sizing.budgetedHours} h · field team of {sizing.auditors} + supervisor · {sizing.calendarSpan}
                    </p>
                  )}
                </div>
                <div className="flex gap-2">
                  <button type="button" className={BTN_PRIMARY} onClick={autoAssign}>Auto-assign team</button>
                  <button type="button" className={BTN_SECONDARY} onClick={addMember}>Add member</button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-[10.5px] tracking-wider uppercase text-slate-500 dark:text-purple-300/75 border-b border-slate-200 dark:border-purple-300/15">
                      <th className="py-2 pr-3 font-semibold">Auditor</th>
                      <th className="py-2 pr-3 font-semibold">Engagement role</th>
                      <th className="py-2 pr-3 font-semibold w-24">Hours</th>
                      <th className="py-2 pr-3 font-semibold">Independence declared</th>
                      <th className="py-2 font-semibold text-right">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {team.map((m, i) => {
                      const dup = m.name && duplicateAuditors.includes(m.name.trim().toLowerCase());
                      const names = [...new Set([m.name, ...auditors.map((a) => a.name)].filter(Boolean))];
                      return (
                        <tr key={i} className="border-b border-slate-100 dark:border-purple-300/10 align-top">
                          <td className="py-2 pr-3">
                            <select
                              aria-label={`Auditor ${i + 1}`}
                              value={m.name}
                              onChange={(e) => updateMember(i, { name: e.target.value, indep: false, indepDate: undefined })}
                              className={`${INPUT} min-w-[180px]`}
                            >
                              <option value="">Choose auditor</option>
                              {names.map((n) => <option key={n} value={n}>{n}</option>)}
                            </select>
                            {dup && <p className="mt-1 text-[11px] text-rose-600">Already on the team.</p>}
                          </td>
                          <td className="py-2 pr-3">
                            <select
                              aria-label={`Role for auditor ${i + 1}`}
                              value={m.role}
                              onChange={(e) => updateMember(i, { role: e.target.value as EngagementTeamRole })}
                              className={`${INPUT} min-w-[170px]`}
                            >
                              {TEAM_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                            </select>
                          </td>
                          <td className="py-2 pr-3">
                            <input
                              type="number"
                              min={0}
                              aria-label={`Hours for auditor ${i + 1}`}
                              value={m.hours || ''}
                              onChange={(e) => updateMember(i, { hours: Math.max(0, Number(e.target.value) || 0) })}
                              className={INPUT}
                            />
                          </td>
                          <td className="py-2 pr-3">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={!m.name}
                                checked={m.indep}
                                onChange={(e) =>
                                  updateMember(i, {
                                    indep: e.target.checked,
                                    indepDate: e.target.checked ? formatDateForDisplay(todayIso) : undefined,
                                  })
                                }
                              />
                              <span>{m.indep ? `Declared${m.indepDate ? ` ${m.indepDate}` : ''}` : 'Not yet'}</span>
                            </label>
                          </td>
                          <td className="py-2 text-right">
                            <button type="button" onClick={() => removeMember(i)} className="font-semibold text-rose-700 dark:text-rose-300 cursor-pointer hover:underline">Remove</button>
                          </td>
                        </tr>
                      );
                    })}
                    {team.length === 0 && (
                      <tr><td colSpan={5} className="py-6 text-center text-slate-500">No team yet. Use Auto-assign team or Add member.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                <div className="text-slate-600 dark:text-purple-200">
                  Assigned {assignedHours} hours
                  {draft.budgetedHours > 0 && (
                    <span className={assignedHours === draft.budgetedHours ? 'text-slate-500' : 'text-amber-700 dark:text-amber-300'}>
                      {' '}· budget {draft.budgetedHours} h{assignedHours > draft.budgetedHours ? ' (over budget)' : ''}
                    </span>
                  )}
                </div>
                <button type="button" className={BTN_PRIMARY} onClick={saveTeam}>Save team</button>
              </div>
            </div>
          )}

          {/* TIMELINE */}
          {tab === 'timeline' && (
            <div className={`${CARD} p-4 space-y-4`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">Engagement timeline</h3>
                  <p className="text-slate-500 dark:text-purple-300/75 mt-0.5">Each activity has a start and end date, from planning to the final report. Open activities move automatically when the audit is rescheduled.</p>
                </div>
                <button type="button" className={BTN_SECONDARY} onClick={rebuildTimeline}>Rebuild from engagement dates</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-[10.5px] tracking-wider uppercase text-slate-500 dark:text-purple-300/75 border-b border-slate-200 dark:border-purple-300/15">
                      <th className="py-2 pr-2 font-semibold w-10">No.</th>
                      <th className="py-2 pr-3 font-semibold">Activity</th>
                      <th className="py-2 pr-3 font-semibold">Start</th>
                      <th className="py-2 pr-3 font-semibold">End</th>
                      <th className="py-2 pr-3 font-semibold">Work days</th>
                      <th className="py-2 pr-3 font-semibold">Responsible</th>
                      <th className="py-2 font-semibold">Done</th>
                    </tr>
                  </thead>
                  <tbody>
                    {milestones.map((m, i) => {
                      const s = isoOf(m.startDate, year);
                      const e = isoOf(m.endDate, year);
                      const problem = milestoneProblem(m);
                      return (
                        <tr key={m.id} className="border-b border-slate-100 dark:border-purple-300/10 align-top">
                          <td className="py-2 pr-2 font-mono-tabular text-slate-500">{i + 1}</td>
                          <td className="py-2 pr-3">
                            <input
                              aria-label={`Activity ${i + 1} name`}
                              className={`${INPUT} min-w-[220px]`}
                              value={m.label}
                              onChange={(ev) => updateMilestone(m.id, { label: ev.target.value })}
                            />
                            {problem && <p className="mt-1 text-[11px] text-rose-600">{problem}</p>}
                          </td>
                          <td className="py-2 pr-3">
                            <input
                              type="date"
                              aria-label={`Activity ${i + 1} start`}
                              className={INPUT}
                              value={s}
                              onChange={(ev) => updateMilestone(m.id, { startDate: formatDateForDisplay(ev.target.value) })}
                            />
                          </td>
                          <td className="py-2 pr-3">
                            <input
                              type="date"
                              aria-label={`Activity ${i + 1} end`}
                              className={INPUT}
                              value={e}
                              min={s || undefined}
                              onChange={(ev) => updateMilestone(m.id, { endDate: formatDateForDisplay(ev.target.value) })}
                            />
                          </td>
                          <td className="py-2 pr-3 font-mono-tabular">{s && e && e >= s ? countWorkDays(s, e) : '—'}</td>
                          <td className="py-2 pr-3">
                            <input
                              aria-label={`Activity ${i + 1} responsible`}
                              list="cockpit-responsible"
                              className={`${INPUT} min-w-[150px]`}
                              value={m.owner}
                              onChange={(ev) => updateMilestone(m.id, { owner: ev.target.value })}
                            />
                          </td>
                          <td className="py-2">
                            <input
                              type="checkbox"
                              aria-label={`Activity ${i + 1} done`}
                              checked={m.done}
                              onChange={(ev) =>
                                updateMilestone(m.id, {
                                  done: ev.target.checked,
                                  doneAt: ev.target.checked ? formatDateForDisplay(todayIso) : undefined,
                                })
                              }
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <datalist id="cockpit-responsible">
                  {['Audit-in-charge', 'Audit team', 'Auditee', 'Chief Audit Executive', ...team.map((m) => m.name)]
                    .filter((v, i, arr) => v && arr.indexOf(v) === i)
                    .map((v) => <option key={v} value={v} />)}
                </datalist>
              </div>

              <div>
                <h4 className="font-bold text-slate-900 dark:text-purple-50 mb-2">Schedule</h4>
                {gantt ? (
                  <div className="overflow-x-auto">
                    <div className="min-w-[640px]">
                      <div className="grid" style={{ gridTemplateColumns: '200px 1fr' }}>
                        <div />
                        <div className="relative h-5 border-b border-slate-200 dark:border-purple-300/15 text-[10px] text-slate-500 dark:text-purple-300/75">
                          {gantt.ticks.map((t) => (
                            <span key={t.pct} className="absolute -translate-x-0" style={{ left: `${t.pct}%` }}>{t.label}</span>
                          ))}
                        </div>
                        {gantt.rows.map(({ m, s, e }) => {
                          const left = ((gantt.day(s) - gantt.day(gantt.min)) / gantt.span) * 100;
                          const width = ((gantt.day(e) - gantt.day(s) + 1) / gantt.span) * 100;
                          const oneDay = s === e;
                          const pastDue = !m.done && e < todayIso;
                          const color = m.done ? '#2E8B57' : pastDue ? '#C0392B' : '#492785';
                          const state = m.done ? 'done' : pastDue ? 'past due' : 'open';
                          return (
                            <React.Fragment key={m.id}>
                              <div className="pr-2 py-1 truncate text-[11px]" title={m.label}>{m.label}</div>
                              <div className="relative h-6 border-b border-slate-100 dark:border-purple-300/10">
                                {gantt.ticks.map((t) => (
                                  <span key={t.pct} aria-hidden="true" className="absolute top-0 bottom-0 border-l border-slate-100 dark:border-purple-300/10" style={{ left: `${t.pct}%` }} />
                                ))}
                                {oneDay ? (
                                  <span
                                    role="img"
                                    aria-label={`${m.label}: ${longDate(s)}, one-day event, ${state}`}
                                    title={`${m.label} · ${longDate(s)}`}
                                    className="absolute top-1/2 w-3 h-3 rotate-45 -translate-y-1/2 -translate-x-1/2"
                                    style={{ left: `${left + width / 2}%`, background: color }}
                                  />
                                ) : (
                                  <span
                                    role="img"
                                    aria-label={`${m.label}: ${longDate(s)} to ${longDate(e)}, ${state}`}
                                    title={`${m.label} · ${longDate(s)} – ${longDate(e)}`}
                                    className="absolute top-1.5 h-3 rounded-sm"
                                    style={{ left: `${left}%`, width: `${width}%`, background: color }}
                                  />
                                )}
                              </div>
                            </React.Fragment>
                          );
                        })}
                      </div>
                      {gantt.todayPct !== null && (
                        <div className="grid" style={{ gridTemplateColumns: '200px 1fr' }}>
                          <div />
                          <div className="relative h-0">
                            <span
                              aria-hidden="true"
                              className="absolute w-px bg-slate-700 dark:bg-purple-200"
                              style={{ left: `${gantt.todayPct}%`, top: `-${gantt.rows.length * 24}px`, height: `${gantt.rows.length * 24}px` }}
                            />
                          </div>
                        </div>
                      )}
                      <ul className="flex flex-wrap gap-4 mt-3 text-[11px] text-slate-600 dark:text-purple-200">
                        <li className="inline-flex items-center gap-1.5"><span className="w-3 h-2 rounded-sm" style={{ background: '#492785' }} />Open</li>
                        <li className="inline-flex items-center gap-1.5"><span className="w-3 h-2 rounded-sm" style={{ background: '#2E8B57' }} />Done</li>
                        <li className="inline-flex items-center gap-1.5"><span className="w-3 h-2 rounded-sm" style={{ background: '#C0392B' }} />Past due</li>
                        <li className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rotate-45" style={{ background: '#492785' }} />One-day event</li>
                        <li className="inline-flex items-center gap-1.5"><span className="w-px h-3 bg-slate-700 dark:bg-purple-200" />Today</li>
                      </ul>
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-500">Add valid start and end dates to see the schedule.</p>
                )}
              </div>
              <div className="flex justify-end">
                <button type="button" className={BTN_PRIMARY} onClick={saveTimeline}>Save timeline</button>
              </div>
            </div>
          )}

          {/* DOCUMENTS */}
          {tab === 'documents' && (
            <div className="grid grid-cols-1 lg:grid-cols-[250px_1fr] gap-4 items-start">
              <div className="space-y-2">
                {COCKPIT_DOCS.map((d) => {
                  const active = d.key === selectedDoc;
                  return (
                    <button
                      key={d.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => { setSelectedDoc(d.key); setEditText(false); setDocError(null); }}
                      className={`w-full text-left p-3 rounded-lg border cursor-pointer ${
                        active
                          ? 'border-[#492785] bg-purple-50 dark:bg-purple-500/15'
                          : 'border-slate-200 dark:border-purple-300/15 bg-white/80 dark:bg-white/[0.04] hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-mono-tabular text-[10.5px] text-slate-500 dark:text-purple-300/80">{docCode(draft, d.key)}</div>
                      <div className="font-bold text-slate-900 dark:text-purple-50 mt-0.5">{d.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-purple-300/75">To: {d.recipient}</div>
                      <span className={`inline-block mt-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${docStatusTone(docs[d.key].status)}`}>● {docs[d.key].status}</span>
                    </button>
                  );
                })}
                <button type="button" className={`${BTN_SECONDARY} w-full`} onClick={downloadAll}>Download all (.zip)</button>
              </div>

              <div className="space-y-4 min-w-0">
                <div className={`${CARD} p-4 space-y-4`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">{def.title}</h3>
                      <p className="text-slate-500 dark:text-purple-300/75 mt-0.5">Filled from the engagement details, team and timeline. Use Edit text to change the wording.</p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" className={BTN_SECONDARY} onClick={copyText}>Copy text</button>
                      <button type="button" className={BTN_PRIMARY} onClick={downloadWord}>Download Word</button>
                    </div>
                  </div>

                  <div role="group" aria-label="Document status" className="inline-flex rounded-md border border-slate-300/90 dark:border-purple-300/25 overflow-hidden">
                    {PRE_DOC_STATUSES.map((st, i) => (
                      <button
                        key={st}
                        type="button"
                        aria-pressed={doc.status === st}
                        onClick={() => setDocStatus(selectedDoc, st)}
                        className={`px-3 py-1.5 font-semibold cursor-pointer border-l first:border-l-0 border-slate-300/90 dark:border-purple-300/25 ${
                          doc.status === st ? 'bg-[#E4DDF8] text-[#492785]' : 'bg-white/80 dark:bg-white/5 text-slate-700 dark:text-purple-200 hover:bg-slate-50'
                        }`}
                      >
                        <span className="font-mono-tabular text-[10px] mr-1 opacity-70">{i + 1}</span>{st}
                      </button>
                    ))}
                  </div>
                  {docError && <p role="alert" className="text-[11px] text-rose-600">{docError}</p>}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="doc-signer" className={LABEL}>Signed by</label>
                      <select id="doc-signer" className={INPUT} value={doc.signer ?? ''} onChange={(e) => updateDoc(selectedDoc, { signer: e.target.value })}>
                        <option value="">— None —</option>
                        {[...new Set([doc.signer, ...auditors.map((a) => a.name)].filter(Boolean) as string[])].map((n) => {
                          const a = auditors.find((x) => x.name === n);
                          return <option key={n} value={n}>{a ? `${n} – ${a.role}` : n}</option>;
                        })}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="doc-noted" className={LABEL}>Noted by</label>
                      <select id="doc-noted" className={INPUT} value={doc.notedBy ?? ''} onChange={(e) => updateDoc(selectedDoc, { notedBy: e.target.value })}>
                        <option value="">— None —</option>
                        {[...new Set([doc.notedBy, ...auditors.map((a) => a.name)].filter(Boolean) as string[])].map((n) => {
                          const a = auditors.find((x) => x.name === n);
                          return <option key={n} value={n}>{a ? `${n} – ${a.role}` : n}</option>;
                        })}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="doc-issue" className={LABEL}>Date of issue</label>
                      <input id="doc-issue" type="date" className={INPUT} value={toDateInputValue(doc.issueDate)} onChange={(e) => updateDoc(selectedDoc, { issueDate: e.target.value })} />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="doc-subject" className={LABEL}>Subject</label>
                    <input
                      id="doc-subject"
                      className={INPUT}
                      value={doc.subject ?? defaultSubject(draft, selectedDoc)}
                      onChange={(e) => updateDoc(selectedDoc, { subject: e.target.value })}
                    />
                  </div>

                  {selectedDoc === 'DRL' && (
                    <div>
                      <div className={LABEL}>Requested items ({(doc.drlItems ?? []).length})</div>
                      <ul className="space-y-1 mb-2">
                        {(doc.drlItems ?? []).map((item, i) => (
                          <li key={`${item}-${i}`} className="flex items-center justify-between gap-2 px-2.5 py-1 rounded bg-slate-50 dark:bg-white/5">
                            <span>{i + 1}. {item}</span>
                            <button
                              type="button"
                              aria-label={`Remove item ${i + 1}`}
                              className="text-rose-600 font-bold cursor-pointer"
                              onClick={() => updateDoc('DRL', { drlItems: (doc.drlItems ?? []).filter((_, idx) => idx !== i) })}
                            >✕</button>
                          </li>
                        ))}
                      </ul>
                      <div className="flex gap-2">
                        <input
                          aria-label="New document request item"
                          className={INPUT}
                          value={drlInput}
                          placeholder="Add an item to the document request list"
                          onChange={(e) => setDrlInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const clean = sanitizeText(drlInput, 200);
                              if (clean) { updateDoc('DRL', { drlItems: [...(doc.drlItems ?? []), clean] }); setDrlInput(''); }
                            }
                          }}
                        />
                        <button
                          type="button"
                          className={BTN_SECONDARY}
                          onClick={() => {
                            const clean = sanitizeText(drlInput, 200);
                            if (!clean) return;
                            updateDoc('DRL', { drlItems: [...(doc.drlItems ?? []), clean] });
                            setDrlInput('');
                          }}
                        >Add item</button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 dark:border-purple-300/15 pt-3">
                    <div>
                      <span className="font-bold">Document text</span>{' '}
                      <span className="text-slate-500 dark:text-purple-300/75">
                        {usingCustomText ? 'Custom wording.' : `Text follows the default template “${def.templateName}”.`}
                      </span>
                      {usingCustomText && (
                        <button type="button" className="ml-2 text-[#492785] dark:text-purple-300 font-semibold underline cursor-pointer" onClick={() => updateDoc(selectedDoc, { bodyText: undefined })}>
                          Reset to template
                        </button>
                      )}
                    </div>
                    <div role="group" aria-label="Preview or edit" className="inline-flex rounded-md overflow-hidden border border-slate-300/90 dark:border-purple-300/25">
                      <button type="button" aria-pressed={!editText} onClick={() => setEditText(false)} className={`px-3 py-1.5 font-semibold cursor-pointer ${!editText ? 'bg-[#492785] text-white' : 'bg-white/80 dark:bg-white/5'}`}>Preview</button>
                      <button type="button" aria-pressed={editText} onClick={() => setEditText(true)} className={`px-3 py-1.5 font-semibold cursor-pointer ${editText ? 'bg-[#492785] text-white' : 'bg-white/80 dark:bg-white/5'}`}>Edit text</button>
                    </div>
                  </div>
                  {editText && (
                    <textarea
                      aria-label="Document text"
                      rows={16}
                      className={`${INPUT} font-mono-tabular leading-relaxed`}
                      value={shownText}
                      onChange={(e) => updateDoc(selectedDoc, { bodyText: e.target.value === generatedText ? undefined : e.target.value })}
                    />
                  )}
                  <div className="flex justify-end">
                    <button type="button" className={BTN_PRIMARY} onClick={saveDocument}>Save document</button>
                  </div>
                </div>

                {/* Paper preview */}
                <div className="rounded-lg bg-slate-200/70 dark:bg-black/30 p-4 sm:p-6 overflow-x-auto">
                  <article
                    aria-label={`${def.title} preview`}
                    className="relative mx-auto max-w-[680px] bg-white text-slate-900 shadow-lg px-8 sm:px-12 py-10 text-[12.5px] leading-relaxed"
                    style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
                  >
                    <span className="absolute top-4 right-4 px-2 py-0.5 border border-rose-500 text-rose-600 text-[10px] tracking-widest font-sans">
                      {doc.status === 'Draft' ? 'DRAFT' : doc.status.toUpperCase()}
                    </span>
                    <header className="text-center mt-4 pb-3 border-b-2 border-slate-800">
                      <div className="text-xl font-bold">{letterhead.orgName}</div>
                      <div className="text-slate-600">{letterhead.iaUnit}</div>
                    </header>
                    <div className="text-right mt-3 text-[11.5px]">{docCode(draft, selectedDoc)}</div>
                    <div className="mt-3 whitespace-pre-wrap break-words">{shownText}</div>
                  </article>
                </div>
              </div>
            </div>
          )}

          {/* HISTORY */}
          {tab === 'history' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <section className={CARD}>
                <h3 className="px-4 py-3 text-sm font-bold border-b border-slate-200/85 dark:border-purple-300/15">Schedule changes</h3>
                <div className="p-4">
                  {(draft.rescheduleHistory ?? []).length === 0 ? (
                    <p className="text-slate-500">Not rescheduled. Original dates stand.</p>
                  ) : (
                    <ol className="space-y-3">
                      {(draft.rescheduleHistory ?? []).map((r) => (
                        <li key={r.id} className="border-l-2 border-[#492785] pl-3">
                          <div className="font-mono-tabular text-[11px] text-slate-500">{r.at} · {r.by}</div>
                          <div className="font-semibold">{r.oldStart} – {r.oldEnd} → {r.newStart} – {r.newEnd}</div>
                          <div className="text-slate-600 dark:text-purple-200">{r.reason}</div>
                          {r.newStatus && r.newStatus !== 'Keep current' && <div className="text-[11px] text-slate-500">Status: {r.newStatus}</div>}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </section>
              <section className={CARD}>
                <h3 className="px-4 py-3 text-sm font-bold border-b border-slate-200/85 dark:border-purple-300/15">Activity</h3>
                <div className="p-4">
                  {(draft.activityLog ?? []).length === 0 ? (
                    <p className="text-slate-500">No activity recorded yet.</p>
                  ) : (
                    <ol className="space-y-3 max-h-[480px] overflow-y-auto">
                      {draft.activityLog.map((a) => (
                        <li key={a.id} className="border-l-2 border-slate-300 dark:border-purple-300/30 pl-3">
                          <div className="font-mono-tabular text-[11px] text-slate-500">{a.timestamp}{a.actor ? ` · ${a.actor}` : ''}</div>
                          <div className="font-medium">{a.action}</div>
                          {a.detail && <div className="text-slate-600 dark:text-purple-200">{a.detail}</div>}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </section>
            </div>
          )}
        </fieldset>
      </div>

      {/* Reschedule modal */}
      {showReschedule && (
        <ModalPortal>
          <div className="fixed inset-0 z-[80] bg-slate-950/55 flex items-center justify-center p-4">
            <div role="dialog" aria-modal="true" aria-labelledby="rs-title" className="w-full max-w-md bg-white dark:bg-[#1B1330] rounded-xl shadow-2xl p-5 space-y-3 text-xs">
              <h3 id="rs-title" className="text-base font-bold">Reschedule engagement</h3>
              <p className="text-slate-500 dark:text-purple-300/75">Open activities shift by the same number of days. Completed activities stay where they are. Any other unsaved edits are saved too.</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="rs-start" className={LABEL}>New start</label>
                  <input id="rs-start" type="date" className={INPUT} value={rsStart} onChange={(e) => setRsStart(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="rs-end" className={LABEL}>New end</label>
                  <input id="rs-end" type="date" className={INPUT} min={rsStart || undefined} value={rsEnd} onChange={(e) => setRsEnd(e.target.value)} />
                </div>
              </div>
              {rescheduleStatusOptions.length > 0 && (
                <div>
                  <label htmlFor="rs-status" className={LABEL}>Status after rescheduling</label>
                  <select id="rs-status" className={INPUT} value={rsStatus} onChange={(e) => setRsStatus(e.target.value)}>
                    <option value="Keep current">Keep current ({draft.status})</option>
                    {rescheduleStatusOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="rs-reason" className={LABEL}>Reason</label>
                <textarea id="rs-reason" rows={3} className={INPUT} value={rsReason} onChange={(e) => setRsReason(e.target.value)} />
              </div>
              {rsError && <p role="alert" className="text-rose-600">{rsError}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" className={BTN_SECONDARY} onClick={() => setShowReschedule(false)}>Cancel</button>
                <button type="button" className={BTN_PRIMARY} onClick={applyReschedule}>Reschedule</button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Delete modal */}
      {showDelete && (
        <ModalPortal>
          <div className="fixed inset-0 z-[80] bg-slate-950/55 flex items-center justify-center p-4">
            <div role="alertdialog" aria-modal="true" aria-labelledby="del-title" className="w-full max-w-md bg-white dark:bg-[#1B1330] rounded-xl shadow-2xl p-5 space-y-3 text-xs">
              <h3 id="del-title" className="text-base font-bold">Delete {baseline.ref}?</h3>
              {deleteBlockers.length > 0 ? (
                <ul className="list-disc pl-5 space-y-1 text-slate-700 dark:text-purple-100">
                  {deleteBlockers.map((b) => <li key={b}>{b}</li>)}
                </ul>
              ) : (
                <p className="text-slate-700 dark:text-purple-100">
                  This permanently removes “{baseline.title}” with its team, timeline and documents. This cannot be undone.
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" className={BTN_SECONDARY} onClick={() => setShowDelete(false)}>Keep engagement</button>
                <button
                  type="button"
                  disabled={deleteBlockers.length > 0}
                  className="px-3.5 py-1.5 rounded-md bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  onClick={() => {
                    setShowDelete(false);
                    onDelete(baseline.id);
                    onBack();
                  }}
                >
                  Delete engagement
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

