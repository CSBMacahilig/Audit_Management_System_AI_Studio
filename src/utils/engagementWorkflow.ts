import {
  AuditDivisionRiskScale,
  AuditEngagement,
  AuditRiskLevel,
  EngagementDocumentRequest,
  EngagementMilestone,
  EngagementReportWorkflow,
  EngagementTeamMember,
  EngagementTeamRole,
  IssueRegisterItem,
  IssueWorkflowStatus,
  LifecycleStageId,
  PreFieldworkDoc,
  PreFieldworkDocKey,
  PreFieldworkDocStatus,
  SizingConfig,
  UniverseEntity,
  UserProfile,
} from '../data/auditData';
import { formatDateForDisplay, toDateInputValue } from './date';
import { nextUniqueYearIdentifier } from './identifiers';
import { getAuditCycleMonths, getAuditFieldworkWeeks, getAuditRiskLevel } from './riskScale';

export interface MilestoneDef {
  key: string;
  label: string;
  rel: 'start' | 'end';
  offStart: number;
  offEnd: number;
  owner: string;
  stageId: LifecycleStageId;
}

export const MILESTONE_DEFS: MilestoneDef[] = [
  { key: 'plan', label: 'Engagement planning & work programme', rel: 'start', offStart: -14, offEnd: -1, owner: 'Audit-in-charge', stageId: 1 },
  { key: 'notify', label: 'Notification letter sent to auditee', rel: 'start', offStart: -14, offEnd: -14, owner: 'Chief Audit Executive', stageId: 1 },
  { key: 'drl', label: 'Auditee provides requested documents', rel: 'start', offStart: -14, offEnd: -5, owner: 'Auditee', stageId: 1 },
  { key: 'entrance', label: 'Entrance meeting', rel: 'start', offStart: 0, offEnd: 0, owner: 'Audit-in-charge', stageId: 2 },
  { key: 'fieldwork', label: 'Fieldwork', rel: 'start', offStart: 1, offEnd: 0, owner: 'Audit team', stageId: 2 },
  { key: 'exit', label: 'Exit meeting – discussion of findings', rel: 'end', offStart: 0, offEnd: 0, owner: 'Audit-in-charge', stageId: 3 },
  { key: 'draft', label: 'Draft report preparation and issue', rel: 'end', offStart: 1, offEnd: 10, owner: 'Audit-in-charge', stageId: 3 },
  { key: 'mgmt', label: 'Management responses', rel: 'end', offStart: 11, offEnd: 20, owner: 'Auditee', stageId: 4 },
  { key: 'final', label: 'Final report review and issue', rel: 'end', offStart: 21, offEnd: 30, owner: 'Chief Audit Executive', stageId: 3 },
];

export const DOC_TYPE_DEFS: { key: PreFieldworkDocKey; label: string; purpose: string }[] = [
  { key: 'NL', label: 'Notification letter', purpose: 'Formal notice of engagement scope, timing, and team' },
  { key: 'TA', label: 'Team assignment memo', purpose: 'Internal assignment memo authorizing engagement team & hours' },
  { key: 'TL', label: 'Audit timeline & work schedule', purpose: 'Timeline and work schedule shared with the auditee and audit team' },
  { key: 'DRL', label: 'Document request list (PBC)', purpose: 'Initial list of records and files requested from the auditee' },
];

export const PRE_DOC_STATUSES: PreFieldworkDocStatus[] = ['Draft', 'For signature', 'Signed', 'Sent'];

const DEFAULT_DRL_BY_DEPARTMENT: { match: string; items: string[] }[] = [
  {
    match: 'it',
    items: [
      'Current user & privileged access listing (with role assignments)',
      'Production change & release log for the review period',
      'Vulnerability scan / patch compliance & backup verification logs',
      'Relevant IT policies, SOPs, and system architecture diagrams',
    ],
  },
  {
    match: 'credit',
    items: [
      'Loan origination register & override/exception log for the period',
      'Sample credit evaluation files & NTHP calculation sheets',
      'Credit policy circulars, underwriting authority matrix, and SLAs',
    ],
  },
  {
    match: 'branch',
    items: [
      'Branch cash count sheets, vault dual-custody logs & teller blotters',
      'List of active tellers/officers and specimen signature cards',
      'Exceptions, stale checks, and unclaimed card registers',
    ],
  },
  {
    match: 'compliance',
    items: [
      'Compliance testing matrix, regulatory correspondence & BSP examination log',
      'AML alert disposition register & STR filing proof within SLA',
      'Updated compliance manuals, training attendance, and policy sign-offs',
    ],
  },
];

export function getSuggestedDrlItems(department = '', category = ''): string[] {
  const haystack = `${department} ${category}`.toLowerCase();
  const matched = DEFAULT_DRL_BY_DEPARTMENT.find((entry) => haystack.includes(entry.match));
  if (matched) return [...matched.items];
  return [
    'Department organizational chart, process flowcharts, and current SOPs',
    'Population listing / transaction register covering the audit period',
    'Prior audit or self-assessment issue tracker & exception logs',
    'Key reconciliations, maker-checker sign-offs, and management monitoring reports',
  ];
}

export function addDaysIso(isoDate: string, days: number, snapWeekday = true): string {
  const iso = toDateInputValue(isoDate);
  if (!iso) return '';
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  dt.setUTCDate(dt.getUTCDate() + days);
  if (snapWeekday) {
    const dow = dt.getUTCDay();
    if (dow === 6) dt.setUTCDate(dt.getUTCDate() + 2);
    if (dow === 0) dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return dt.toISOString().slice(0, 10);
}

export function diffDaysBetweenIso(startIso: string, endIso: string): number {
  const a = toDateInputValue(startIso);
  const b = toDateInputValue(endIso);
  if (!a || !b) return 0;
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function ensureIsoEngagementDates(eng: AuditEngagement): { startIso: string; endIso: string } {
  const year = eng.year || 2026;
  const parsedStart = toDateInputValue(eng.startDate) || toDateInputValue(`${eng.startDate} ${year}`);
  const parsedEnd = toDateInputValue(eng.endDate) || toDateInputValue(`${eng.endDate} ${year}`);
  if (parsedStart && parsedEnd) {
    return { startIso: parsedStart, endIso: parsedEnd };
  }
  if (parsedStart) {
    return { startIso: parsedStart, endIso: addDaysIso(parsedStart, Math.max(10, eng.durationDays || 26), false) };
  }
  const fallbackStart = `${year}-02-02`;
  const fallbackEnd = addDaysIso(fallbackStart, Math.max(10, eng.durationDays || 26), false);
  return { startIso: fallbackStart, endIso: fallbackEnd };
}

export function buildDefaultMilestones(eng: AuditEngagement): EngagementMilestone[] {
  const { startIso, endIso } = ensureIsoEngagementDates(eng);
  return MILESTONE_DEFS.map((m, idx) => {
    const base = m.rel === 'start' ? startIso : endIso;
    const msStart = addDaysIso(base, m.offStart, true);
    const msEnd = m.key === 'fieldwork' ? addDaysIso(endIso, -3, true) : addDaysIso(base, m.offEnd, true);
    const existingLegacy = eng.timelineActivities?.find((t) =>
      t.name.toLowerCase().includes(m.label.toLowerCase().slice(0, 14))
    );
    const isClosed = eng.status === 'Closed';
    const isInProgress = eng.status === 'In progress' || eng.status === 'Reporting';
    const inferredDone =
      isClosed ||
      existingLegacy?.status === 'Completed' ||
      (isInProgress && (m.key === 'plan' || m.key === 'notify' || m.key === 'entrance')) ||
      (eng.status === 'Reporting' && (m.key === 'fieldwork' || m.key === 'drl'));

    return {
      id: `ms-${eng.id}-${idx + 1}`,
      key: m.key,
      label: m.label,
      startDate: formatDateForDisplay(msStart) || msStart,
      endDate: formatDateForDisplay(msEnd) || msEnd,
      owner: m.owner,
      stageId: m.stageId,
      done: Boolean(inferredDone),
      doneAt: inferredDone ? existingLegacy?.completedDate || formatDateForDisplay(msEnd) : undefined,
    };
  });
}

export function buildDefaultPreFieldworkDocs(eng: AuditEngagement): Record<PreFieldworkDocKey, PreFieldworkDoc> {
  const { startIso } = ensureIsoEngagementDates(eng);
  const drlDueIso = addDaysIso(startIso, -5, true);
  const isClosed = eng.status === 'Closed';
  const isActive = eng.status === 'In progress' || eng.status === 'Reporting';
  const defaultStatus: PreFieldworkDocStatus = isClosed || isActive ? 'Sent' : eng.status === 'Scheduled' ? 'Signed' : 'Draft';

  return {
    NL: {
      key: 'NL',
      label: 'Notification letter',
      status: defaultStatus,
      signer: defaultStatus === 'Sent' || defaultStatus === 'Signed' ? eng.headReviewer || 'M. Santos' : '',
      sentTo: defaultStatus === 'Sent' && eng.addresseeName ? `${eng.addresseeName}${eng.addresseeTitle ? ` (${eng.addresseeTitle})` : ''}` : '',
      sentAt: defaultStatus === 'Sent' ? formatDateForDisplay(addDaysIso(startIso, -14, true)) : undefined,
      signedAt: defaultStatus === 'Sent' || defaultStatus === 'Signed' ? formatDateForDisplay(addDaysIso(startIso, -14, true)) : undefined,
    },
    TA: {
      key: 'TA',
      label: 'Team assignment memo',
      status: isClosed || isActive ? 'Signed' : eng.status === 'Scheduled' ? 'Signed' : 'Draft',
      signer: isClosed || isActive || eng.status === 'Scheduled' ? eng.headReviewer || 'M. Santos' : '',
      signedAt: isClosed || isActive || eng.status === 'Scheduled' ? formatDateForDisplay(addDaysIso(startIso, -12, true)) : undefined,
    },
    TL: {
      key: 'TL',
      label: 'Audit timeline & work schedule',
      status: isClosed ? 'Sent' : 'Draft',
      signer: isClosed ? eng.headReviewer || 'M. Santos' : '',
      sentAt: isClosed ? eng.endDate : undefined,
    },
    DRL: {
      key: 'DRL',
      label: 'Document request list (PBC)',
      status: defaultStatus,
      signer: defaultStatus === 'Sent' || defaultStatus === 'Signed' ? eng.lead || 'Audit-in-charge' : '',
      drlDue: formatDateForDisplay(drlDueIso),
      drlItems: getSuggestedDrlItems(eng.department, eng.category),
      sentAt: defaultStatus === 'Sent' ? formatDateForDisplay(addDaysIso(startIso, -14, true)) : undefined,
    },
  };
}

export function buildDefaultTeamMembers(eng: AuditEngagement): EngagementTeamMember[] {
  const members: EngagementTeamMember[] = [];
  const totalHours = Math.max(40, eng.budgetedHours || 160);
  const supName = eng.headReviewer && eng.headReviewer !== 'Unassigned' ? eng.headReviewer : '';
  const leadName = eng.lead && eng.lead !== 'Unassigned' ? eng.lead : '';
  const isAlreadyActive = eng.status === 'In progress' || eng.status === 'Reporting' || eng.status === 'Closed';
  const indepAt = formatDateForDisplay(ensureIsoEngagementDates(eng).startIso);

  if (supName) {
    members.push({
      name: supName,
      role: 'Engagement supervisor',
      hours: Math.round(totalHours * 0.2),
      indep: isAlreadyActive || eng.status === 'Scheduled',
      indepDate: isAlreadyActive || eng.status === 'Scheduled' ? indepAt : undefined,
    });
  }
  if (leadName && leadName.toLowerCase() !== supName.toLowerCase()) {
    members.push({
      name: leadName,
      role: 'Audit-in-charge',
      hours: Math.round(totalHours * (supName ? 0.8 : 1.0)),
      indep: isAlreadyActive || eng.status === 'Scheduled',
      indepDate: isAlreadyActive || eng.status === 'Scheduled' ? indepAt : undefined,
    });
  }
  return members;
}

export function buildDefaultDocumentRequests(
  eng: AuditEngagement,
  docs: Record<PreFieldworkDocKey, PreFieldworkDoc>
): EngagementDocumentRequest[] {
  const drl = docs.DRL;
  if (!drl || !Array.isArray(drl.drlItems) || drl.drlItems.length === 0) return [];
  const isClosed = eng.status === 'Closed';
  const isReporting = eng.status === 'Reporting';
  const due = drl.drlDue || eng.startDate;
  return drl.drlItems.map((title, idx) => ({
    id: `req-${eng.id}-${idx + 1}`,
    title,
    source: 'Pre-fieldwork DRL',
    requestedAt: drl.sentAt || formatDateForDisplay(new Date().toISOString().slice(0, 10)),
    requestedBy: eng.lead || 'Internal Audit',
    dueDate: due,
    status: isClosed ? 'Accepted' : isReporting && idx === 0 ? 'Accepted' : 'Requested',
    fileIds: [],
    messages: [],
  }));
}

export function buildDefaultReportWorkflow(eng: AuditEngagement): EngagementReportWorkflow {
  const includedFindings: Record<string, { included: boolean; exclusionReason?: string }> = {};
  (eng.findings || []).forEach((f) => {
    includedFindings[f.id] = { included: true };
  });
  return { includedFindings };
}

export function hydrateEngagementWorkflow(eng: AuditEngagement): AuditEngagement {
  const workflowMilestones =
    eng.workflowMilestones && eng.workflowMilestones.length > 0
      ? eng.workflowMilestones
      : buildDefaultMilestones(eng);
  const preFieldworkDocs =
    eng.preFieldworkDocs && eng.preFieldworkDocs.NL
      ? eng.preFieldworkDocs
      : buildDefaultPreFieldworkDocs(eng);
  const teamMembers =
    // An empty array is a deliberate choice (everyone removed); only build defaults when never set.
    eng.teamMembers ?? buildDefaultTeamMembers(eng);
  const documentRequests =
    eng.documentRequests !== undefined
      ? eng.documentRequests
      : preFieldworkDocs.DRL.status === 'Sent' || eng.status === 'In progress' || eng.status === 'Reporting' || eng.status === 'Closed'
      ? buildDefaultDocumentRequests(eng, preFieldworkDocs)
      : [];
  const auditeeContacts =
    eng.auditeeContacts && eng.auditeeContacts.length > 0
      ? eng.auditeeContacts
      : eng.addresseeName
      ? [eng.addresseeName]
      : [];
  const reportWorkflow = eng.reportWorkflow?.includedFindings
    ? {
        ...eng.reportWorkflow,
        includedFindings: {
          ...buildDefaultReportWorkflow(eng).includedFindings,
          ...eng.reportWorkflow.includedFindings,
        },
      }
    : buildDefaultReportWorkflow(eng);

  const hydratedBase: AuditEngagement = {
    ...eng,
    workflowMilestones,
    preFieldworkDocs,
    teamMembers,
    documentRequests,
    auditeeContacts,
    rescheduleHistory: eng.rescheduleHistory ?? [],
    reportWorkflow,
  };
  const readiness = computeReadinessChecks(hydratedBase);
  return {
    ...hydratedBase,
    readyRatio: readiness.ratio,
  };
}

export interface ReadinessCheckItem {
  id: string;
  label: string;
  done: boolean;
  hint: string;
}

export function computeReadinessChecks(eng: AuditEngagement): {
  checks: ReadinessCheckItem[];
  doneCount: number;
  totalCount: number;
  ratio: string;
} {
  const team = eng.teamMembers ?? [];
  const docs = eng.preFieldworkDocs;
  const milestones = eng.workflowMilestones ?? [];

  const namedTeam = team.filter((m) => m.name?.trim());
  const hasTwoMembers = eng.teamMembers
    ? new Set(namedTeam.map((m) => m.name.trim().toLowerCase())).size >= 2
    : new Set(
      [eng.lead, eng.headReviewer, eng.independentReviewer]
        .filter((n) => Boolean(n && n !== 'Unassigned' && n !== 'Not needed'))
        .map((n) => n.trim().toLowerCase())
    ).size >= 2;

  const hasAic = eng.teamMembers
    ? namedTeam.some((m) => m.role === 'Audit-in-charge')
    : Boolean(eng.lead && eng.lead !== 'Unassigned');
  const allIndepSigned = namedTeam.length > 0 ? namedTeam.every((m) => m.indep) : false;
  const allMilestonesDated =
    milestones.length >= 9
      ? milestones.every((m) => Boolean(m.startDate?.trim() && m.endDate?.trim()))
      : (eng.timelineActivities?.length ?? 0) >= 9;

  const checks: ReadinessCheckItem[] = [
    {
      id: 'scope',
      label: 'Objectives and scope written',
      done: Boolean(eng.objectives?.trim() && eng.scope?.trim()),
      hint: 'Complete both Objectives and Scope in Engagement details.',
    },
    {
      id: 'aic',
      label: 'Audit-in-charge assigned',
      done: hasAic,
      hint: 'Assign an Audit-in-charge to lead the engagement.',
    },
    {
      id: 'team2',
      label: 'Team of two or more assigned',
      done: hasTwoMembers,
      hint: 'Add at least two auditors (e.g. Supervisor + Audit-in-charge).',
    },
    {
      id: 'indep',
      label: 'Independence declared by every member',
      done: allIndepSigned,
      hint: 'Every assigned team member must sign their independence declaration.',
    },
    {
      id: 'dates',
      label: 'Every activity has start and end dates',
      done: allMilestonesDated,
      hint: 'Verify all 9 engagement milestones carry start and end dates.',
    },
    {
      id: 'addressee',
      label: 'Addressee identified',
      done: Boolean(eng.addresseeName?.trim() && eng.addresseeTitle?.trim()),
      hint: 'Specify the Notification Addressee name and title.',
    },
    {
      id: 'nl',
      label: 'Notification letter sent',
      done: docs?.NL?.status === 'Sent',
      hint: 'Move Pre-fieldwork Notification letter (NL) to Sent.',
    },
    {
      id: 'ta',
      label: 'Team assignment memo signed',
      done: docs?.TA?.status === 'Signed' || docs?.TA?.status === 'Sent',
      hint: 'Sign the Team assignment memo (TA).',
    },
    {
      id: 'drl',
      label: 'Document request list sent',
      done: docs?.DRL?.status === 'Sent',
      hint: 'Send the initial Document request list (DRL) to seed auditee PBC requests.',
    },
  ];

  const doneCount = checks.filter((c) => c.done).length;
  return {
    checks,
    doneCount,
    totalCount: checks.length,
    ratio: `${doneCount}/${checks.length} ready`,
  };
}

export function canStartFieldwork(eng: AuditEngagement): {
  allowed: boolean;
  reason?: string;
} {
  const nlStatus = eng.preFieldworkDocs?.NL?.status;
  const taStatus = eng.preFieldworkDocs?.TA?.status;
  if (nlStatus !== 'Sent') {
    return {
      allowed: false,
      reason: 'Notification letter (NL) must reach "Sent" status before fieldwork can start.',
    };
  }
  if (taStatus !== 'Signed' && taStatus !== 'Sent') {
    return {
      allowed: false,
      reason: 'Team assignment memo (TA) must be "Signed" before fieldwork can start.',
    };
  }
  return { allowed: true };
}

export function isEngagementOngoingInFieldwork(eng: AuditEngagement): boolean {
  if (eng.status === 'In progress' || eng.status === 'Reporting') return true;
  if (eng.status === 'Planned' || eng.status === 'Scheduled') {
    return canStartFieldwork(eng).allowed;
  }
  return false;
}

export function rescheduleEngagementData(
  eng: AuditEngagement,
  newStartIso: string,
  newEndIso: string,
  reason: string,
  newStatus: string,
  actor: string
): AuditEngagement {
  const { startIso: oldStartIso, endIso: oldEndIso } = ensureIsoEngagementDates(eng);
  const startDelta = diffDaysBetweenIso(oldStartIso, newStartIso);
  const formattedStart = formatDateForDisplay(newStartIso) || newStartIso;
  const formattedEnd = formatDateForDisplay(newEndIso) || newEndIso;
  const durationDays = Math.max(1, diffDaysBetweenIso(newStartIso, newEndIso) + 1);

  const shiftedMilestones = (eng.workflowMilestones ?? buildDefaultMilestones(eng)).map((m) => {
    if (m.done) return m;
    const msStartIso = toDateInputValue(m.startDate) || toDateInputValue(`${m.startDate} ${eng.year}`);
    const msEndIso = toDateInputValue(m.endDate) || toDateInputValue(`${m.endDate} ${eng.year}`);
    return {
      ...m,
      startDate: msStartIso ? formatDateForDisplay(addDaysIso(msStartIso, startDelta, true)) : m.startDate,
      endDate: msEndIso ? formatDateForDisplay(addDaysIso(msEndIso, startDelta, true)) : m.endDate,
    };
  });

  const shiftedRequests = (eng.documentRequests ?? []).map((req) => {
    if (req.status === 'Accepted' || req.status === 'Not applicable') return req;
    const reqDueIso = toDateInputValue(req.dueDate) || toDateInputValue(`${req.dueDate} ${eng.year}`);
    return {
      ...req,
      dueDate: reqDueIso ? formatDateForDisplay(addDaysIso(reqDueIso, startDelta, true)) : req.dueDate,
    };
  });

  const historyEntry = {
    id: `rsch-${Date.now()}`,
    at: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    by: actor,
    oldStart: eng.startDate,
    oldEnd: eng.endDate,
    newStart: formattedStart,
    newEnd: formattedEnd,
    reason: reason.trim(),
    newStatus: newStatus || eng.status,
  };

  const resolvedStatus =
    newStatus && newStatus !== 'Keep current' ? newStatus : eng.status;

  return {
    ...eng,
    startDate: formattedStart,
    endDate: formattedEnd,
    durationDays,
    status: resolvedStatus,
    workflowMilestones: shiftedMilestones,
    documentRequests: shiftedRequests,
    rescheduleHistory: [historyEntry, ...(eng.rescheduleHistory ?? [])],
    activityLog: [
      {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }),
        actor,
        action: 'Engagement rescheduled',
        detail: `${eng.startDate}–${eng.endDate} → ${formattedStart}–${formattedEnd} · ${reason.trim()}`,
      },
      ...(eng.activityLog ?? []),
    ],
    modifiedBy: actor,
    modifiedAt: new Date().toISOString(),
  };
}

export function buildNextCycleEngagement(
  closedEng: AuditEngagement,
  cycleMonths: number,
  allEngagements: AuditEngagement[],
  actor: string
): AuditEngagement {
  const { startIso, endIso } = ensureIsoEngagementDates(closedEng);
  const startDt = new Date(`${startIso}T00:00:00Z`);
  startDt.setUTCMonth(startDt.getUTCMonth() + Math.max(6, cycleMonths));
  const endDt = new Date(`${endIso}T00:00:00Z`);
  endDt.setUTCMonth(endDt.getUTCMonth() + Math.max(6, cycleMonths));

  const nextStartIso = addDaysIso(startDt.toISOString().slice(0, 10), 0, true);
  const nextEndIso = addDaysIso(endDt.toISOString().slice(0, 10), 0, true);
  const nextYear = Number(nextStartIso.slice(0, 4)) || closedEng.year + 1;
  const nextRef = nextUniqueYearIdentifier(allEngagements, 'AE', nextYear);

  const resetTeam: EngagementTeamMember[] = (closedEng.teamMembers ?? buildDefaultTeamMembers(closedEng)).map(
    (m) => ({
      ...m,
      indep: false,
      indepDate: undefined,
    })
  );

  const draftBase: AuditEngagement = {
    id: `aud-${nextYear}-${Date.now().toString(36)}`,
    ref: nextRef,
    year: nextYear,
    title: closedEng.title,
    category: closedEng.category,
    department: closedEng.department,
    auditDivisionId: closedEng.auditDivisionId,
    entityName: closedEng.entityName,
    likelihood: closedEng.likelihood,
    impact: closedEng.impact,
    riskScore: closedEng.riskScore,
    riskLevel: closedEng.riskLevel,
    lead: closedEng.lead,
    headReviewer: closedEng.headReviewer,
    independentReviewer: closedEng.independentReviewer,
    startDate: formatDateForDisplay(nextStartIso),
    endDate: formatDateForDisplay(nextEndIso),
    objectives: closedEng.objectives ?? '',
    scope: closedEng.scope ?? '',
    criteria: closedEng.criteria ?? '',
    addresseeName: closedEng.addresseeName ?? '',
    addresseeTitle: closedEng.addresseeTitle ?? '',
    copyFurnished: closedEng.copyFurnished ?? '',
    durationDays: closedEng.durationDays,
    budgetedHours: closedEng.budgetedHours,
    status: 'Planned',
    readyRatio: '0/9 ready',
    lifecycleStage: 1,
    fieldworkPct: 0,
    fieldworkDayCurrent: 0,
    fieldworkDayTotal: closedEng.fieldworkDayTotal,
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [
      {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
        actor,
        action: `Scheduled next cycle audit from ${closedEng.ref}`,
        detail: `${cycleMonths}-month cyclical follow-up planned for ${formatDateForDisplay(nextStartIso)}`,
      },
    ],
    reportStatus: 'Draft',
    reportRef: nextRef.replace(/^AE-/i, 'IA-') + '-RPT',
    executiveSummary: '',
    complexity: closedEng.complexity,
    cycleOf: closedEng.ref,
    teamMembers: resetTeam,
    auditeeContacts: [...(closedEng.auditeeContacts ?? [])],
    addedBy: actor,
    modifiedBy: actor,
    modifiedAt: new Date().toISOString(),
  };

  return hydrateEngagementWorkflow({
    ...draftBase,
    preFieldworkDocs: buildDefaultPreFieldworkDocs(draftBase),
    workflowMilestones: buildDefaultMilestones(draftBase),
  });
}

export type UniverseDueKey = 'scheduled' | 'never' | 'overdue' | 'due' | 'ok';

export interface UniverseEntityDueState {
  key: UniverseDueKey;
  label: string;
  openEngagement?: AuditEngagement;
  nextDueIso: string;
}

export function computeUniverseEntityDueState(
  entity: {
    name: string;
    lastAudited?: string;
    nextDue?: string;
    cycleMonths?: number;
  },
  engagements: AuditEngagement[]
): UniverseEntityDueState {
  const normalizedName = entity.name.trim().toLowerCase();
  const openEngagement = engagements.find(
    (e) =>
      e.status !== 'Closed' &&
      e.status !== 'Cancelled' &&
      (e.entityName.trim().toLowerCase() === normalizedName ||
        e.title.trim().toLowerCase() === normalizedName)
  );
  if (openEngagement) {
    return {
      key: 'scheduled',
      label: `Scheduled (${openEngagement.ref} · ${openEngagement.status})`,
      openEngagement,
      nextDueIso: toDateInputValue(entity.nextDue) || '',
    };
  }

  const lastTrim = (entity.lastAudited || '').trim();
  if (!lastTrim || lastTrim === '—' || lastTrim.toLowerCase() === 'never audited') {
    return {
      key: 'never',
      label: 'Never audited',
      nextDueIso: '',
    };
  }

  const nextTrim = (entity.nextDue || '').trim();
  if (nextTrim.toLowerCase().includes('overdue')) {
    return {
      key: 'overdue',
      label: 'Overdue',
      nextDueIso: toDateInputValue(nextTrim) || '',
    };
  }

  const nextIso = toDateInputValue(nextTrim);
  if (!nextIso) {
    return { key: 'ok', label: 'Not due', nextDueIso: '' };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const diffDays = Math.ceil((Date.parse(`${nextIso}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000);
  if (diffDays < 0) {
    return { key: 'overdue', label: 'Overdue', nextDueIso: nextIso };
  }
  if (diffDays <= 90) {
    return { key: 'due', label: `Due within 90d`, nextDueIso: nextIso };
  }
  return { key: 'ok', label: 'Not due', nextDueIso: nextIso };
}

export interface UniversePlanCandidate {
  entity: UniverseEntity;
  dueState: UniverseEntityDueState;
  reasonTag: 'Never audited' | 'Overdue' | 'Due in plan year';
  suggestedStartIso: string;
  suggestedEndIso: string;
  suggestedWeeks: number;
  suggestedHours: number;
}

export function findEligibleUniverseCandidates(
  universe: UniverseEntity[],
  engagements: AuditEngagement[],
  targetYear: number,
  scales: AuditDivisionRiskScale[]
): UniversePlanCandidate[] {
  const candidates: UniversePlanCandidate[] = [];

  universe.forEach((entity, idx) => {
    const entityNameLower = entity.name.trim().toLowerCase();
    const alreadyInTargetYear = engagements.some(
      (e) =>
        e.year === targetYear &&
        e.status !== 'Cancelled' &&
        (e.entityName.trim().toLowerCase() === entityNameLower ||
          e.title.trim().toLowerCase() === entityNameLower)
    );
    if (alreadyInTargetYear) return;

    const dueState = computeUniverseEntityDueState(entity, engagements);
    if (dueState.key === 'scheduled') return;

    const dueYear = dueState.nextDueIso ? Number(dueState.nextDueIso.slice(0, 4)) : NaN;
    const isDueInYear = !Number.isNaN(dueYear) && dueYear <= targetYear;

    if (dueState.key !== 'never' && dueState.key !== 'overdue' && dueState.key !== 'due' && !isDueInYear) {
      return;
    }

    const reasonTag: UniversePlanCandidate['reasonTag'] =
      dueState.key === 'never'
        ? 'Never audited'
        : dueState.key === 'overdue'
        ? 'Overdue'
        : 'Due in plan year';

    const riskLevel = getAuditRiskLevel(entity.riskScore, entity.auditDivisionId, scales);
    const weeks = getAuditFieldworkWeeks(riskLevel, entity.auditDivisionId, scales);
    const suggestedHours = Math.max(80, weeks * 40);

    // Smart Monday-aligned start date staggered across Q1–Q4
    const baseMonth = dueState.key === 'overdue' || dueState.key === 'never'
      ? (idx % 6) + 1
      : Math.max(1, Math.min(11, (!Number.isNaN(dueYear) && dueYear === targetYear && dueState.nextDueIso ? Number(dueState.nextDueIso.slice(5, 7)) : 3)));
    const rawStart = `${targetYear}-${String(baseMonth).padStart(2, '0')}-01`;
    const dt = new Date(`${rawStart}T00:00:00Z`);
    while (dt.getUTCDay() !== 1) {
      dt.setUTCDate(dt.getUTCDate() + 1);
    }
    const suggestedStartIso = dt.toISOString().slice(0, 10);
    const suggestedEndIso = addDaysIso(suggestedStartIso, weeks * 7 - 3, true);

    candidates.push({
      entity,
      dueState,
      reasonTag,
      suggestedStartIso,
      suggestedEndIso,
      suggestedWeeks: weeks,
      suggestedHours,
    });
  });

  const priorityOrder: Record<AuditRiskLevel, number> = { High: 0, Medium: 1, Low: 2 };
  return candidates.sort((a, b) => {
    const reasonScore = (r: UniversePlanCandidate['reasonTag']) =>
      r === 'Overdue' ? 0 : r === 'Never audited' ? 1 : 2;
    if (reasonScore(a.reasonTag) !== reasonScore(b.reasonTag)) {
      return reasonScore(a.reasonTag) - reasonScore(b.reasonTag);
    }
    if (priorityOrder[a.entity.riskLevel] !== priorityOrder[b.entity.riskLevel]) {
      return priorityOrder[a.entity.riskLevel] - priorityOrder[b.entity.riskLevel];
    }
    return b.entity.riskScore - a.entity.riskScore;
  });
}

export interface AutoAssignPoolMember {
  name: string;
  role: string;
  skills: string;
  canApproveHead: boolean;
  canApproveIndependent: boolean;
  annualCapacity: number;
}

export interface AutoAssignUtilizationRow {
  name: string;
  role: string;
  assignedHours: number;
  annualCapacity: number;
  engagementsCount: number;
}

export function autoAssignPlanEngagements(
  targetEngagements: AuditEngagement[],
  allYearEngagements: AuditEngagement[],
  auditorsPool: AutoAssignPoolMember[],
  sizingConfigs: SizingConfig[],
  actor: string,
  includeAllEditableStatuses = false
): {
  updatedEngagements: AuditEngagement[];
  assignedCount: number;
  utilization: AutoAssignUtilizationRow[];
} {
  if (auditorsPool.length === 0) {
    return { updatedEngagements: targetEngagements, assignedCount: 0, utilization: [] };
  }

  const hoursMap: Record<string, number> = {};
  const countMap: Record<string, number> = {};
  auditorsPool.forEach((p) => {
    hoursMap[p.name] = 0;
    countMap[p.name] = 0;
  });

  // Seed existing hours from engagements not being overwritten
  allYearEngagements.forEach((eng) => {
    const willReassign =
      targetEngagements.some((t) => t.id === eng.id) &&
      (eng.status === 'Planned' || eng.status === 'Scheduled') &&
      (includeAllEditableStatuses || !eng.lead || eng.lead === 'Unassigned');
    if (willReassign) return;
    if (eng.status === 'Cancelled') return;
    const team = eng.teamMembers && eng.teamMembers.length > 0 ? eng.teamMembers : buildDefaultTeamMembers(eng);
    team.forEach((m) => {
      if (m.name in hoursMap) {
        hoursMap[m.name] += m.hours || 0;
        countMap[m.name] += 1;
      }
    });
  });

  const pickLeastLoaded = (
    candidates: AutoAssignPoolMember[],
    categoryHint = ''
  ): AutoAssignPoolMember | undefined => {
    if (candidates.length === 0) return undefined;
    const catLower = categoryHint.toLowerCase();
    return [...candidates].sort((a, b) => {
      const aRatio = (hoursMap[a.name] || 0) / Math.max(1, a.annualCapacity);
      const bRatio = (hoursMap[b.name] || 0) / Math.max(1, b.annualCapacity);
      const aMatch = catLower && a.skills.toLowerCase().includes(catLower.split(' ')[0]) ? -0.15 : 0;
      const bMatch = catLower && b.skills.toLowerCase().includes(catLower.split(' ')[0]) ? -0.15 : 0;
      return aRatio + aMatch - (bRatio + bMatch);
    })[0];
  };

  let assignedCount = 0;
  const supervisors = auditorsPool.filter((a) => a.canApproveHead || a.canApproveIndependent || a.role.toLowerCase().includes('supervisor') || a.role.toLowerCase().includes('head'));
  const aicPool = auditorsPool.filter((a) => !a.role.toLowerCase().includes('chief audit executive'));

  const updatedEngagements = targetEngagements.map((eng) => {
    const canAssign =
      (eng.status === 'Planned' || eng.status === 'Scheduled') &&
      (includeAllEditableStatuses || !eng.lead || eng.lead === 'Unassigned');
    if (!canAssign) return eng;

    const totalHours = Math.max(80, eng.budgetedHours || 160);
    const matchingSizing = sizingConfigs.find(
      (s) => Math.abs(s.budgetedHours - totalHours) <= 80
    );
    const targetFieldTeamSize = Math.max(2, matchingSizing?.auditors || (eng.riskLevel === 'High' ? 3 : 2));

    const sup = pickLeastLoaded(supervisors.length > 0 ? supervisors : auditorsPool, eng.category);
    const aicCandidates = (aicPool.length > 0 ? aicPool : auditorsPool).filter((a) => a.name !== sup?.name);
    const aic = pickLeastLoaded(aicCandidates.length > 0 ? aicCandidates : auditorsPool, eng.category);

    const team: EngagementTeamMember[] = [];
    const supHours = Math.round(totalHours * 0.15);
    const aicHours = Math.round(totalHours * 0.45);
    let remainingHours = Math.max(0, totalHours - supHours - aicHours);

    if (sup) {
      team.push({ name: sup.name, role: 'Engagement supervisor', hours: supHours, indep: false });
      hoursMap[sup.name] = (hoursMap[sup.name] || 0) + supHours;
      countMap[sup.name] = (countMap[sup.name] || 0) + 1;
    }
    if (aic) {
      team.push({ name: aic.name, role: 'Audit-in-charge', hours: aicHours, indep: false });
      hoursMap[aic.name] = (hoursMap[aic.name] || 0) + aicHours;
      countMap[aic.name] = (countMap[aic.name] || 0) + 1;
    }

    const usedNames = new Set(team.map((m) => m.name));
    const isItAudit = `${eng.category} ${eng.department} ${eng.title}`.toLowerCase().includes('it') ||
      `${eng.category} ${eng.department} ${eng.title}`.toLowerCase().includes('security');

    const staffSlots = Math.max(0, targetFieldTeamSize - team.length);
    for (let i = 0; i < staffSlots; i++) {
      const remainingPool = auditorsPool.filter((a) => !usedNames.has(a.name));
      if (remainingPool.length === 0) break;
      const picked = pickLeastLoaded(remainingPool, isItAudit && i === 0 ? 'IT' : eng.category);
      if (!picked) break;
      usedNames.add(picked.name);
      const share = i === staffSlots - 1 ? remainingHours : Math.round(remainingHours / (staffSlots - i));
      remainingHours = Math.max(0, remainingHours - share);
      const role: EngagementTeamRole =
        isItAudit && (picked.skills.toLowerCase().includes('it') || picked.skills.toLowerCase().includes('security'))
          ? 'IT auditor'
          : 'Staff auditor';
      team.push({ name: picked.name, role, hours: share, indep: false });
      hoursMap[picked.name] = (hoursMap[picked.name] || 0) + share;
      countMap[picked.name] = (countMap[picked.name] || 0) + 1;
    }

    // Add leftover hours to AIC if no staff slots were filled
    if (remainingHours > 0 && team.length > 0) {
      const target = team.find((m) => m.role === 'Audit-in-charge') || team[0];
      target.hours += remainingHours;
      hoursMap[target.name] = (hoursMap[target.name] || 0) + remainingHours;
    }

    const independentCandidate = auditorsPool.find(
      (a) => a.canApproveIndependent && !usedNames.has(a.name)
    );

    assignedCount += 1;
    return hydrateEngagementWorkflow({
      ...eng,
      lead: aic?.name || eng.lead,
      headReviewer: sup?.name || eng.headReviewer,
      independentReviewer: independentCandidate?.name || eng.independentReviewer || 'Not needed',
      teamMembers: team,
      modifiedBy: actor,
      modifiedAt: new Date().toISOString(),
    });
  });

  const utilization: AutoAssignUtilizationRow[] = auditorsPool.map((p) => ({
    name: p.name,
    role: p.role,
    assignedHours: Math.round(hoursMap[p.name] || 0),
    annualCapacity: p.annualCapacity,
    engagementsCount: countMap[p.name] || 0,
  }));

  return { updatedEngagements, assignedCount, utilization };
}

export const ISSUE_CLOSURE_STEPS: {
  key: IssueWorkflowStatus;
  label: string;
  shortLabel: string;
}[] = [
  { key: 'For auditee head approval', label: '1. Auditee head', shortLabel: 'Auditee head' },
  { key: 'For auditor review', label: '2. Reviewing auditor', shortLabel: 'Auditor' },
  { key: 'For engagement lead approval', label: '3. Engagement lead', shortLabel: 'Engagement lead' },
  { key: 'For independent review', label: '4. Independent review', shortLabel: 'Independent review' },
];

export function computeInitialClosureStepStatus(
  issue: IssueRegisterItem,
  auditeeDirectory: { head: string; reportsTo?: string; unit: string }[]
): { nextStatus: IssueWorkflowStatus; resolvedHead?: string } {
  const matchedUnit = auditeeDirectory.find(
    (u) =>
      u.head.trim().toLowerCase() === issue.owner.trim().toLowerCase() ||
      issue.owner.toLowerCase().includes(u.head.trim().toLowerCase()) ||
      u.unit.trim().toLowerCase() === issue.ownerUnit.trim().toLowerCase()
  );
  const resolvedHead = (issue.auditeeHead || matchedUnit?.reportsTo || '').trim();
  if (resolvedHead && resolvedHead.toLowerCase() !== issue.owner.trim().toLowerCase()) {
    return { nextStatus: 'For auditee head approval', resolvedHead };
  }
  return { nextStatus: 'For auditor review', resolvedHead: resolvedHead || undefined };
}
