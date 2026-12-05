import React, { useEffect, useState } from 'react';
import { ModalPortal } from './ModalPortal';
import { AuditTrailSection, FormSectionDef, SectionedModalForm } from './SectionedModalForm';
import {
  AuditEngagement,
  AuditFile,
  AuditFinding,
  EngagementDocumentRequest,
  EngagementMilestone,
  EngagementRevisionRequest,
  EngagementSubTabId,
  EngagementTeamMember,
  EngagementTeamRole,
  EngagementTeamSection,
  FindingActionPlan,
  LIFECYCLE_STAGES,
  LifecycleStageId,
  PreFieldworkDocKey,
  PreFieldworkDocStatus,
  ReportAnnex,
  ReportSectionComment,
  UserProfile,
  WorkingNote,
  WorkingNoteAttachment,
  WorkingNoteComment,
  WorkingNoteTemplate,
  WorkingNoteVersion,
} from '../data/auditData';
import {
  checkWorkingNoteReviewPermission,
  sanitizeMultiline,
  sanitizeText,
  validateFileUpload,
} from '../utils/security';
import { fetchActiveMasterData, fetchMasterData, saveMasterData } from '../utils/db';
import { formatDateForDisplay, toDateInputValue } from '../utils/date';
import {
  createUniqueRecordId,
  formatConfiguredIdentifier,
  nextIdentifierSequence,
  normalizeLegacyIdentifier,
} from '../utils/identifiers';
import { getCurrentAccountEmail } from '../utils/auditMetadata';
import {
  buildDefaultDocumentRequests,
  canStartFieldwork,
  computeReadinessChecks,
  DOC_TYPE_DEFS,
  ensureIsoEngagementDates,
  hydrateEngagementWorkflow,
  isEngagementOngoingInFieldwork,
  PRE_DOC_STATUSES,
  rescheduleEngagementData,
} from '../utils/engagementWorkflow';

interface AuditeeDirectoryLookup {
  id?: string;
  unit: string;
  head: string;
  title: string;
  email: string;
  isActive?: boolean;
}

const DEFAULT_FINDING_SEVERITIES = ['Critical', 'High', 'Medium', 'Low'];
const DEFAULT_FINDING_CATEGORIES = [
  'Financial reporting',
  'Operations',
  'Regulatory compliance',
  'Information technology',
  'Governance',
  'Other',
];
const DEFAULT_REPORT_RATINGS = ['Excellent', 'Very Satisfactory', 'Satisfactory', 'Needs Improvement', 'Unsatisfactory'];

interface FieldworkViewProps {
  engagements: AuditEngagement[];
  selectedEngagement: AuditEngagement | null;
  onSelectEngagement: (engagement: AuditEngagement | null) => void;
  activeSubTab: EngagementSubTabId;
  onSelectSubTab: (subTab: EngagementSubTabId) => void;
  currentUser: UserProfile;
  userProfiles: UserProfile[];
  accessActive?: boolean;
  onApproveWorkingNote: (
    engagementId: string,
    noteId: string,
    newStatus: WorkingNote['status'],
    comment?: string
  ) => void;
  onCompleteActivity: (engagementId: string, activityId: string) => void;
  onAddWorkingNote: (
    engagementId: string,
    title: string,
    controlArea: string,
    procedure: string,
    observations: string,
    conclusion: WorkingNote['conclusion'],
    extraFields?: Partial<WorkingNote>
  ) => void;
  onAddFinding?: (engagementId: string, finding: AuditFinding) => void;
  onUpdateFinding?: (engagementId: string, finding: AuditFinding) => void;
  onUpdateFindingStatus?: (
    engagementId: string,
    findingId: string,
    newStatus: AuditFinding['status'],
    owner?: string,
    targetDate?: string
  ) => void;
  onUploadFile?: (engagementId: string, file: AuditFile) => void;
  onUpdateReport?: (
    engagementId: string,
    newStatus: AuditEngagement['reportStatus'],
    executiveSummary: string,
    reportRating?: string
  ) => void;
  onAdvanceEngagementStage?: (stageId: LifecycleStageId) => void;
  onUpdateEngagement?: (engagement: AuditEngagement) => void;
  onUpdateWorkingNote?: (engagementId: string, note: WorkingNote) => void;
  onRescheduleEngagement?: (
    engagementId: string,
    newStartIso: string,
    newEndIso: string,
    reason: string,
    newStatus: string
  ) => void;
  onScheduleNextCycle?: (engagementId: string, cycleMonths: number) => void;
  onReleaseIssuesFromReport?: (engagement: AuditEngagement, includedFindingIds: string[]) => void;
}

const TEAM_ROLE_OPTIONS: EngagementTeamRole[] = [
  'Engagement supervisor',
  'Audit-in-charge',
  'Staff auditor',
  'IT auditor',
  'Subject-matter expert',
];

export const FieldworkView: React.FC<FieldworkViewProps> = ({
  engagements,
  selectedEngagement,
  onSelectEngagement,
  activeSubTab,
  onSelectSubTab,
  currentUser,
  userProfiles,
  accessActive = false,
  onApproveWorkingNote,
  onCompleteActivity,
  onAddWorkingNote,
  onAddFinding,
  onUpdateFinding,
  onUpdateFindingStatus,
  onUploadFile,
  onUpdateReport,
  onAdvanceEngagementStage,
  onUpdateEngagement,
  onUpdateWorkingNote,
  onRescheduleEngagement,
  onScheduleNextCycle,
  onReleaseIssuesFromReport,
}) => {
  const [selectedNoteModal, setSelectedNoteModal] = useState<WorkingNote | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [noteCommentVisibility, setNoteCommentVisibility] = useState<'Internal' | 'Shared with auditee'>('Internal');
  const [showNoteVersions, setShowNoteVersions] = useState(false);
  const [editingNoteInModal, setEditingNoteInModal] = useState(false);
  const [editNoteProc, setEditNoteProc] = useState('');
  const [editNoteObs, setEditNoteObs] = useState('');
  const [editNoteConc, setEditNoteConc] = useState('Not concluded');
  const [editNoteObjective, setEditNoteObjective] = useState('');
  const [editNoteScope, setEditNoteScope] = useState('');
  const [editNoteSampling, setEditNoteSampling] = useState('');
  const [editNoteDataSource, setEditNoteDataSource] = useState('');
  const [editNotePolicyRef, setEditNotePolicyRef] = useState('');
  const [editNoteAuditeeComments, setEditNoteAuditeeComments] = useState('');
  const [modalAttachName, setModalAttachName] = useState('');
  const [modalAttachSize, setModalAttachSize] = useState('240 KB');
  const [replyingToCommentId, setReplyingToCommentId] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [securityBanner, setSecurityBanner] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [showCockpitModal, setShowCockpitModal] = useState(false);
  const [cockpitTab, setCockpitTab] = useState<'details' | 'team' | 'milestones' | 'docs'>('details');

  // Working notes sub-tab state
  const [showNewNoteModal, setShowNewNoteModal] = useState(false);
  const [noteModalStep, setNoteModalStep] = useState(0);
  const [noteFormError, setNoteFormError] = useState<string | null>(null);
  const [noteFilter, setNoteFilter] = useState<string>('All');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteArea, setNoteArea] = useState('');
  const [noteObjective, setNoteObjective] = useState('');
  const [noteScope, setNoteScope] = useState('');
  const [noteSampling, setNoteSampling] = useState('');
  const [noteDataSource, setNoteDataSource] = useState('');
  const [notePolicyRef, setNotePolicyRef] = useState('');
  const [noteAuditeeComments, setNoteAuditeeComments] = useState('');
  const [noteProc, setNoteProc] = useState('');
  const [noteObservations, setNoteObservations] = useState('');
  const [noteConclusion, setNoteConclusion] = useState<WorkingNote['conclusion']>('Not concluded');
  const [noteAttachments, setNoteAttachments] = useState<WorkingNoteAttachment[]>([]);
  const [noteAttachDraftName, setNoteAttachDraftName] = useState('');
  const [workingNoteTemplates, setWorkingNoteTemplates] = useState<WorkingNoteTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [newTemplateName, setNewTemplateName] = useState('');

  // Findings sub-tab state
  const [showNewFindingModal, setShowNewFindingModal] = useState(false);
  const [findingModalStep, setFindingModalStep] = useState(0);
  const [findingFormError, setFindingFormError] = useState<string | null>(null);
  const [fndTitle, setFndTitle] = useState('');
  const [fndSeverity, setFndSeverity] = useState('High');
  const [fndCategory, setFndCategory] = useState(DEFAULT_FINDING_CATEGORIES[0]);
  const [findingSeverities, setFindingSeverities] = useState(DEFAULT_FINDING_SEVERITIES);
  const [findingCategories, setFindingCategories] = useState(DEFAULT_FINDING_CATEGORIES);
  const [reportRatings, setReportRatings] = useState(DEFAULT_REPORT_RATINGS);
  const [auditeeDirectory, setAuditeeDirectory] = useState<AuditeeDirectoryLookup[]>([]);
  const [auditorPool, setAuditorPool] = useState<Array<{ name: string; role?: string; email?: string; skills?: string; isActive?: boolean }>>([]);
  const [queueFilter, setQueueFilter] = useState<'pending' | 'all'>('pending');
  const [reviewTabFilter, setReviewTabFilter] = useState<'all' | 'pending' | 'cleared'>('all');
  const [fndCondition, setFndCondition] = useState('');
  const [fndCriteria, setFndCriteria] = useState('');
  const [fndCause, setFndCause] = useState('');
  const [fndEffect, setFndEffect] = useState('');
  const [fndRecommendation, setFndRecommendation] = useState('');
  const [fndOwner, setFndOwner] = useState('');
  const [fndTargetDate, setFndTargetDate] = useState('');
  const [fndLinkedNote, setFndLinkedNote] = useState('');
  const [fndIsRecurring, setFndIsRecurring] = useState(false);
  const [fndPriorRef, setFndPriorRef] = useState('');
  const [fndActionPlanText, setFndActionPlanText] = useState('');
  const [fndActionPlans, setFndActionPlans] = useState<FindingActionPlan[]>([]);

  useEffect(() => {
    fetchActiveMasterData('finding_severities', DEFAULT_FINDING_SEVERITIES).then((severities) => {
      if (severities.length > 0) {
        setFindingSeverities(severities);
        setFndSeverity((current) => severities.includes(current) ? current : severities[0]);
      }
    });
    fetchActiveMasterData('finding_categories', DEFAULT_FINDING_CATEGORIES).then((categories) => {
      if (categories.length > 0) {
        setFindingCategories(categories);
        setFndCategory((current) => categories.includes(current) ? current : categories[0]);
      }
    });
    fetchActiveMasterData('report_ratings', DEFAULT_REPORT_RATINGS).then((ratings) => {
      if (ratings.length > 0) setReportRatings(ratings);
    });
    fetchMasterData<AuditeeDirectoryLookup[]>('auditee_directory', []).then((dirs) => {
      if (Array.isArray(dirs)) {
        setAuditeeDirectory(dirs.filter((d) => d && d.head && d.isActive !== false));
      }
    });
    fetchMasterData<Array<{ name: string; role?: string; email?: string; skills?: string; isActive?: boolean }>>('auditors', []).then((auds) => {
      if (Array.isArray(auds)) {
        setAuditorPool(auds.filter((a) => a && a.isActive !== false));
      }
    });
    fetchMasterData<WorkingNoteTemplate[]>('working_note_templates', []).then((tpls) => {
      if (Array.isArray(tpls) && tpls.length > 0) {
        setWorkingNoteTemplates(tpls);
      } else {
        setWorkingNoteTemplates([
          {
            id: 'wnt-walkthrough',
            name: 'Standard Control Walkthrough & Sample Test',
            controlArea: 'Operational Controls',
            testObjective: 'Verify design and operating effectiveness of preventive & detective controls.',
            scope: 'Q1–Q4 sample transactions and system configuration logs',
            sampling: 'Judgmental walkthrough (1) + Statistical sample (25 items)',
            dataSource: 'Core Banking / System Audit Logs & Authorizations',
            policyReference: 'Internal Control Policy §3.2',
            testingProcedure: '1. Conduct process walkthrough with control owner.\n2. Inspect approval evidence and system logs for 25 sampled items.\n3. Re-perform key control checks.',
            observations: 'Document sample attributes, approvals, and any deviations noted.',
            conclusion: 'Not concluded',
          },
        ]);
      }
    });
  }, []);

  const assignableOwners = React.useMemo(() => {
    const list: Array<{ key: string; label: string; head: string; unit: string; title: string; email?: string }> = [];
    const seen = new Set<string>();
    auditeeDirectory.forEach((d) => {
      const label = `${d.head.trim()} (${d.unit.trim()})`;
      const key = label.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push({
          key: d.id || key,
          label,
          head: d.head.trim(),
          unit: d.unit.trim(),
          title: d.title?.trim() || 'Unit Head',
          email: d.email,
        });
      }
    });
    userProfiles
      .filter((u) => u.accountStatus !== 'Inactive' && u.accountStatus !== 'Deactivated')
      .forEach((u) => {
        const unit = u.department || 'Internal Audit';
        const label = `${u.name.trim()} (${unit})`;
        const key = label.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          list.push({
            key: u.id,
            label,
            head: u.name.trim(),
            unit,
            title: u.roleTitle || u.headerSubtitle || 'Staff',
            email: u.email,
          });
        }
      });
    return list;
  }, [auditeeDirectory, userProfiles]);

  const lookupOwnerDetails = (value: string) => {
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) return undefined;
    return (
      assignableOwners.find((o) => o.label.toLowerCase() === trimmed) ||
      assignableOwners.find((o) => o.head.toLowerCase() === trimmed) ||
      assignableOwners.find((o) => trimmed.startsWith(o.head.toLowerCase()))
    );
  };

  // Auditee PBC & Action Plan state
  const [pbcNewTitle, setPbcNewTitle] = useState('');
  const [pbcNewDue, setPbcNewDue] = useState('');
  const [pbcAuditeePicker, setPbcAuditeePicker] = useState('');
  const [pbcMsgDrafts, setPbcMsgDrafts] = useState<Record<string, string>>({});
  const [pbcFileDrafts, setPbcFileDrafts] = useState<Record<string, string>>({});
  const [sharedReplyDrafts, setSharedReplyDrafts] = useState<Record<string, string>>({});
  const [editingFindingPlan, setEditingFindingPlan] = useState<AuditFinding | null>(null);
  const [planOwnerInput, setPlanOwnerInput] = useState('');
  const [planDateInput, setPlanDateInput] = useState('');
  const [planResponseInput, setPlanResponseInput] = useState('');
  const [planIsRecurring, setPlanIsRecurring] = useState(false);
  const [planPriorRef, setPlanPriorRef] = useState('');
  const [planActionPlans, setPlanActionPlans] = useState<FindingActionPlan[]>([]);

  // Files sub-tab state
  const [folderFilter, setFolderFilter] = useState<string>('All folders');
  const [uploadFileName, setUploadFileName] = useState('');
  const [uploadFolder, setUploadFolder] = useState('Working papers');
  const [uploadSizeKB, setUploadSizeKB] = useState(240);

  // Report sub-tab state
  const [execSummaryDraft, setExecSummaryDraft] = useState<string>('');
  const [exclusionDrafts, setExclusionDrafts] = useState<Record<string, string>>({});
  const [reportCommentSectionKey, setReportCommentSectionKey] = useState('exec-summary');
  const [reportCommentText, setReportCommentText] = useState('');
  const [newAnnexTitle, setNewAnnexTitle] = useState('');
  const [newAnnexContent, setNewAnnexContent] = useState('');
  const [newAnnexFileName, setNewAnnexFileName] = useState('');

  // Cockpit editing state
  const [objectivesDraft, setObjectivesDraft] = useState('');
  const [scopeDraft, setScopeDraft] = useState('');
  const [criteriaDraft, setCriteriaDraft] = useState('');
  const [addresseeNameDraft, setAddresseeNameDraft] = useState('');
  const [addresseeTitleDraft, setAddresseeTitleDraft] = useState('');
  const [copyFurnishedDraft, setCopyFurnishedDraft] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<EngagementTeamRole>('Staff auditor');
  const [newMemberHours, setNewMemberHours] = useState(80);
  const [newTeamSectionTitle, setNewTeamSectionTitle] = useState('');
  const [newTeamSectionNotes, setNewTeamSectionNotes] = useState('');
  const [newTeamSectionMembers, setNewTeamSectionMembers] = useState<string[]>([]);
  const [reschedStart, setReschedStart] = useState('');
  const [reschedEnd, setReschedEnd] = useState('');
  const [reschedReason, setReschedReason] = useState('');
  const [reschedStatus, setReschedStatus] = useState('Keep current');
  const [revReason, setRevReason] = useState('');
  const [revStart, setRevStart] = useState('');
  const [revEnd, setRevEnd] = useState('');
  const [revHours, setRevHours] = useState<number>(200);
  const [revStatus, setRevStatus] = useState<'Planned' | 'Scheduled' | 'In progress' | 'Deferred' | 'Cancelled'>('Deferred');
  const [nextCycleMonths, setNextCycleMonths] = useState(12);
  const [drlItemInput, setDrlItemInput] = useState('');

  // Audit trail sub-tab state
  const [trailSearch, setTrailSearch] = useState('');

  const hydratedEngagements = React.useMemo(
    () => engagements.map(hydrateEngagementWorkflow),
    [engagements]
  );

  const hydratedSelected = React.useMemo(
    () => (selectedEngagement ? hydrateEngagementWorkflow(selectedEngagement) : null),
    [selectedEngagement]
  );

  useEffect(() => {
    if (!hydratedSelected) return;
    setObjectivesDraft(hydratedSelected.objectives ?? '');
    setScopeDraft(hydratedSelected.scope ?? '');
    setCriteriaDraft(hydratedSelected.criteria ?? '');
    setAddresseeNameDraft(hydratedSelected.addresseeName ?? '');
    setAddresseeTitleDraft(hydratedSelected.addresseeTitle ?? '');
    setCopyFurnishedDraft(hydratedSelected.copyFurnished ?? '');
    setExecSummaryDraft(hydratedSelected.executiveSummary ?? '');
    const { startIso, endIso } = ensureIsoEngagementDates(hydratedSelected);
    setReschedStart(startIso);
    setReschedEnd(endIso);
    setRevStart(startIso);
    setRevEnd(endIso);
    setRevHours(hydratedSelected.budgetedHours || 200);
    setReschedReason('');
    setReschedStatus('Keep current');
    const excl: Record<string, string> = {};
    Object.entries(hydratedSelected.reportWorkflow?.includedFindings ?? {}).forEach(([id, entry]) => {
      if (entry.exclusionReason) excl[id] = entry.exclusionReason;
    });
    setExclusionDrafts(excl);
  }, [hydratedSelected?.id]);

  // Keep selectedNoteModal synchronized with latest engagement state
  useEffect(() => {
    if (!selectedNoteModal || !hydratedSelected) return;
    const latest = hydratedSelected.workingNotes.find((w) => w.id === selectedNoteModal.id);
    if (latest && latest !== selectedNoteModal) {
      setSelectedNoteModal(latest);
    }
  }, [hydratedSelected, selectedNoteModal?.id]);

  const notify = (msg: string) => {
    setActionToast(msg);
    setTimeout(() => setActionToast(null), 4000);
  };

  // Ongoing audits (In progress, Reporting, or Planned/Scheduled with NL Sent & TA Signed)
  const ongoingAudits = hydratedEngagements.filter(isEngagementOngoingInFieldwork);
  const plannedScheduledAudits = hydratedEngagements.filter(
    (e) => !isEngagementOngoingInFieldwork(e) && e.status !== 'Closed' && e.status !== 'Cancelled'
  );

  // Queue items across all engagements waiting for review (or all reviewable items when toggled)
  const pendingQueueItems = [...hydratedEngagements]
    .reverse()
    .flatMap((eng) =>
      eng.workingNotes
        .filter(
          (wn) =>
            wn.status === 'For head review' ||
            wn.status === 'For independent review' ||
            wn.status === 'Returned' ||
            wn.status === 'Returned by head' ||
            wn.status === 'Returned by reviewer'
        )
        .map((wn) => ({
          note: wn,
          engagement: eng,
        }))
    );

  const allQueueItems = [...hydratedEngagements]
    .reverse()
    .flatMap((eng) =>
      eng.workingNotes
        .filter((wn) => wn.status !== 'Draft')
        .map((wn) => ({
          note: wn,
          engagement: eng,
        }))
    );

  const queueItems = queueFilter === 'all' ? allQueueItems : pendingQueueItems;

  // 1. If no engagement is selected, render Fieldwork Overview (My queue, Ongoing audits, Pre-fieldwork planned audits)
  if (!hydratedSelected) {
    const ongoingCards = ongoingAudits.map((e) => {
      const critCount = e.findings.filter((f) => f.severity === "Critical").length;
      const highCount = e.findings.filter((f) => f.severity === "High").length;
      const medCount = e.findings.filter((f) => f.severity === "Medium").length;
      const inReviewCount = e.workingNotes.filter(
        (w) => w.status === 'For head review' || w.status === 'For independent review'
      ).length;

      return {
        id: e.id,
        ref: e.ref,
        status: e.status as "Reporting" | "In progress",
        title: e.title,
        meta: `${e.department || e.category} · AIC ${e.lead}`,
        progressType: "bar" as const,
        progressPct: e.fieldworkPct || 0,
        dayText: `Day ${e.fieldworkDayCurrent || 0} of ${e.fieldworkDayTotal || 26}`,
        notes: e.workingNotes.length,
        findings: e.findings.length,
        inReview: inReviewCount,
        files: e.files.length,
        severities: [
          { count: critCount, label: "Critical", color: "bg-[#B93829]" },
          { count: highCount, label: "High", color: "bg-[#D97724]" },
          { count: medCount, label: "Medium", color: "bg-[#C99E2C]" },
        ],
        reportBadge: `Report: ${e.reportStatus || "Draft"}`,
        reportBadgeStyle: e.reportStatus === "Approved by CAE" ? "bg-[#DCEFE2] text-[#1E6339]" : "bg-slate-100 text-slate-700 border border-slate-200",
        reportDotStyle: e.reportStatus === "Approved by CAE" ? "bg-[#1E6339]" : "bg-slate-500",
        engagement: e,
      };
    });

    return (
      <div className="space-y-4">
        {/* My Queue Card */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                My queue
              </h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Items waiting for you as reviewer, returned items, and cleared review history.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-full border border-slate-300/80 dark:border-purple-300/20 bg-white/70 dark:bg-[#1B1330]/70 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setQueueFilter('pending')}
                  className={`px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
                    queueFilter === 'pending'
                      ? 'bg-[#492785] text-white'
                      : 'text-slate-600 dark:text-purple-200 hover:text-slate-900'
                  }`}
                >
                  Pending ({pendingQueueItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setQueueFilter('all')}
                  className={`px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
                    queueFilter === 'all'
                      ? 'bg-[#492785] text-white'
                      : 'text-slate-600 dark:text-purple-200 hover:text-slate-900'
                  }`}
                >
                  All incl. approved ({allQueueItems.length})
                </button>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FBE7D3] text-[#B8500B] tabular-nums">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D97724]" />
                {queueItems.length} items
              </span>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                  <th className="py-2.5 pr-4">ITEM</th>
                  <th className="py-2.5 px-4">AUDIT</th>
                  <th className="py-2.5 px-4">STATUS</th>
                  <th className="py-2.5 pl-4">UPDATED</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-[13px]">
                {queueItems.map(({ note, engagement }) => (
                  <tr
                    key={note.id}
                    onClick={() => {
                      onSelectEngagement(engagement);
                      onSelectSubTab('review');
                      setSelectedNoteModal(note);
                    }}
                    className="hover:bg-purple-50/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 pr-4 font-semibold text-slate-900 dark:text-purple-50">
                      <span className="font-mono-tabular">{note.ref}</span> {note.title}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 dark:text-purple-200">
                      <span className="font-mono-tabular">{engagement.ref}</span>{' '}
                      {engagement.title}
                    </td>
                    <td className="py-3.5 px-4">
                      {note.status === 'Cleared' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#DCEFE2] text-[#1E6339]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#1E6339]" />
                          Approved &amp; Cleared
                        </span>
                      ) : note.status === 'For independent review' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-300">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#492785]" />
                          For independent review
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#DCE8FB] text-[#1D4ED8]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#1D4ED8]" />
                          {note.status}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 pl-4 font-mono-tabular text-xs text-slate-700 dark:text-purple-200">
                      {note.updatedAt}
                    </td>
                  </tr>
                ))}

                {queueItems.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-xs text-slate-500 dark:text-purple-300/75">
                      {queueFilter === 'pending' && allQueueItems.length > 0
                        ? 'All pending review items are cleared. Switch to "All incl. approved" to inspect approved items.'
                        : 'No review items in queue yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Ongoing Audits Card matching Audit-Management-System (4).png */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                Ongoing audits
              </h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Audits in fieldwork or reporting, and scheduled audits whose notification
                letter is sent and team memo signed.
              </p>
            </div>
            <span className="text-xs text-slate-500 dark:text-purple-300/75 tabular-nums">
              {engagements.filter((e) => e.status === 'Planned').length} other planned audits
            </span>
          </div>

          {ongoingCards.length > 0 ? (
            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {ongoingCards.map((card) => {
                const matchedEng = card.engagement;

                return (
                  <div
                    key={card.ref}
                    onClick={() => {
                      onSelectEngagement(matchedEng);
                      onSelectSubTab('dashboard');
                    }}
                    className="border border-white/75 dark:border-purple-300/15 hover:border-[#542D84]/60 rounded-lg p-5 transition-all cursor-pointer bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:shadow-xs flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-tabular text-xs font-medium text-slate-600 dark:text-purple-200/80">
                          {card.ref}
                        </span>
                        {card.status === 'Reporting' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FBE7D3] text-[#B8500B]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#D97724]" />
                            Reporting
                          </span>
                        ) : card.status === 'In progress' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#492785]" />
                            In progress
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                            Ready to start
                          </span>
                        )}
                      </div>

                      <h3 className="text-[15px] font-bold text-slate-900 dark:text-purple-50 mt-2.5 leading-snug">
                        {card.title}
                      </h3>

                      <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1.5 leading-relaxed">
                        {card.meta} · <span className="font-mono-tabular">{matchedEng.readyRatio}</span>
                      </p>

                      <div className="mt-3">
                        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#492785] rounded-full"
                            style={{ width: `${card.progressPct}%` }}
                          />
                        </div>
                        <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-1.5 tabular-nums">
                          {card.dayText}
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700 dark:text-purple-200 tabular-nums">
                        <span>
                          <strong className="font-bold text-slate-900 dark:text-purple-50">{card.notes}</strong> notes
                        </span>
                        <span>
                          <strong className="font-bold text-slate-900 dark:text-purple-50">{card.findings}</strong> findings
                        </span>
                        <span>
                          <strong className="font-bold text-slate-900 dark:text-purple-50">{card.inReview}</strong> in review
                        </span>
                        <span>
                          <strong className="font-bold text-slate-900 dark:text-purple-50">{card.files}</strong> files
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
                        {card.severities.map((sev, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1">
                            <span
                              className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[11px] font-mono-tabular font-bold text-white ${sev.color}`}
                            >
                              {sev.count}
                            </span>
                            <span className="text-slate-600 dark:text-purple-200/80">{sev.label}</span>
                          </span>
                        ))}
                      </div>

                      <div className="mt-3">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${card.reportBadgeStyle}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${card.reportDotStyle}`} />
                          {card.reportBadge}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-5 py-10 text-center text-xs text-slate-500 dark:text-purple-300/75 bg-white/50 dark:bg-white/[0.04] rounded-md border border-dashed border-slate-200/85 dark:border-purple-300/15">
              No audits currently in fieldwork or reporting. Plan or launch an audit engagement from the Annual Plan to conduct fieldwork.
            </div>
          )}
        </div>

        {/* Planned & Scheduled Pre-Fieldwork Queue */}
        {plannedScheduledAudits.length > 0 && (
          <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-[17px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                  Planned &amp; scheduled — pre-fieldwork readiness ({plannedScheduledAudits.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                  Complete the 9 readiness checks, sign independence declarations, and send the Notification Letter (NL) and Team Assignment Memo (TA) to start fieldwork.
                </p>
              </div>
            </div>
            <div className="mt-4 divide-y divide-slate-200/70 dark:divide-purple-300/10 text-xs">
              {plannedScheduledAudits.map((pe) => {
                const gate = canStartFieldwork(pe);
                return (
                  <div key={pe.id} className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-purple-50">
                        <span className="font-mono-tabular">{pe.ref}</span> · {pe.title}
                      </div>
                      <div className="text-slate-500 dark:text-purple-300/75 mt-0.5">
                        {pe.department} · AIC: <strong className="text-slate-700 dark:text-purple-200">{pe.lead}</strong> · {pe.startDate} – {pe.endDate} ·{' '}
                        <span className="font-mono-tabular font-semibold text-[#492785] dark:text-purple-300">{pe.readyRatio}</span>
                      </div>
                      {!gate.allowed && (
                        <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                          Gate: {gate.reason}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-purple-200 font-semibold">
                        {pe.status}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectEngagement(pe);
                          onSelectSubTab('dashboard');
                          setCockpitTab('docs');
                          setShowCockpitModal(true);
                        }}
                        className="px-3 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Prepare readiness &amp; docs
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // 2. Selected Engagement Detail View
  const eng = hydratedSelected;
  const readiness = computeReadinessChecks(eng);
  const startGate = canStartFieldwork(eng);
  const completedTimelineCount = eng.workflowMilestones && eng.workflowMilestones.length > 0
    ? eng.workflowMilestones.filter((m) => m.done).length
    : eng.timelineActivities.filter((a) => a.status === 'Completed').length;
  const totalTimelineCount = eng.workflowMilestones && eng.workflowMilestones.length > 0
    ? eng.workflowMilestones.length
    : eng.timelineActivities.length || 9;
  const pastDueActivities = eng.timelineActivities.filter((a) => a.status === 'Past due');
  const notesWithExceptions = eng.workingNotes.filter((n) => n.hasException).length;
  const clearedNotes = eng.workingNotes.filter((n) => n.status === 'Cleared').length;
  const pendingReviewNotes = eng.workingNotes.filter(
    (n) =>
      n.status === 'For head review' ||
      n.status === 'For independent review' ||
      n.status === 'Returned' ||
      n.status === 'Returned by head' ||
      n.status === 'Returned by reviewer'
  );
  const headReviewCount = eng.workingNotes.filter(
    (n) => n.status === 'For head review'
  ).length;
  const indReviewCount = eng.workingNotes.filter(
    (n) => n.status === 'For independent review'
  ).length;
  const returnedCount = eng.workingNotes.filter(
    (n) => n.status === 'Returned' || n.status === 'Returned by head' || n.status === 'Returned by reviewer'
  ).length;

  const criticalFindings = eng.findings.filter((f) => f.severity === 'Critical').length;
  const highFindings = eng.findings.filter((f) => f.severity === 'High').length;
  const medLowFindings = eng.findings.filter(
    (f) => f.severity === 'Medium' || f.severity === 'Low'
  ).length;

  const clearedReviewNotes = eng.workingNotes.filter((n) => n.status === 'Cleared');
  const allReviewableNotes = eng.workingNotes.filter((n) => n.status !== 'Draft');
  const displayedReviewNotes =
    reviewTabFilter === 'pending'
      ? pendingReviewNotes
      : reviewTabFilter === 'cleared'
      ? clearedReviewNotes
      : allReviewableNotes;

  const SUB_TABS: { id: EngagementSubTabId; label: string; count?: number }[] = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'working-notes', label: 'Working notes', count: eng.workingNotes.length },
    { id: 'findings', label: 'Findings', count: eng.findings.length },
    { id: 'review', label: 'Review', count: allReviewableNotes.length },
    { id: 'auditee', label: 'Auditee', count: (eng.documentRequests ?? []).length + eng.findings.length },
    { id: 'files', label: 'Files', count: eng.files.length },
    { id: 'report', label: 'Report' },
    { id: 'audit-trail', label: 'Audit trail' },
  ];

  const saveEngagementPatch = (patch: Partial<AuditEngagement>, actionText?: string, detailText?: string) => {
    const todayStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const logEntry = actionText
      ? [
          {
            id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: todayStr,
            actor: currentUser.name,
            action: actionText,
            detail: detailText,
          },
          ...(eng.activityLog ?? []),
        ]
      : eng.activityLog;
    const merged = hydrateEngagementWorkflow({
      ...eng,
      ...patch,
      activityLog: logEntry,
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    });
    onUpdateEngagement?.(merged);
    return merged;
  };

  const persistWorkingNote = (updatedNote: WorkingNote, actionText?: string) => {
    if (onUpdateWorkingNote) {
      onUpdateWorkingNote(eng.id, updatedNote);
    } else if (onUpdateEngagement) {
      const updatedNotes = eng.workingNotes.map((w) => (w.id === updatedNote.id ? updatedNote : w));
      saveEngagementPatch({ workingNotes: updatedNotes }, actionText);
    }
    setSelectedNoteModal((prev) => (prev && prev.id === updatedNote.id ? updatedNote : prev));
  };

  const handleStartFieldwork = () => {
    setSecurityBanner(null);
    if (!startGate.allowed) {
      setSecurityBanner(startGate.reason || 'Pre-fieldwork readiness gate incomplete.');
      setCockpitTab('docs');
      setShowCockpitModal(true);
      return;
    }
    const updatedMilestones = (eng.workflowMilestones ?? []).map((m) =>
      m.key === 'entrance'
        ? { ...m, done: true, doneAt: formatDateForDisplay(new Date().toISOString().slice(0, 10)) }
        : m
    );
    saveEngagementPatch(
      {
        status: 'In progress',
        lifecycleStage: 2,
        workflowMilestones: updatedMilestones,
      },
      'Fieldwork started',
      'Notification Letter Sent & Team Assignment Memo Signed'
    );
    notify(`${eng.ref} started — status moved to "In progress".`);
  };

  const handleMoveToReporting = () => {
    const updatedMilestones = (eng.workflowMilestones ?? []).map((m) =>
      m.key === 'fieldwork'
        ? { ...m, done: true, doneAt: formatDateForDisplay(new Date().toISOString().slice(0, 10)) }
        : m
    );
    saveEngagementPatch(
      {
        status: 'Reporting',
        lifecycleStage: 3,
        fieldworkPct: Math.max(eng.fieldworkPct, 80),
        workflowMilestones: updatedMilestones,
      },
      'Engagement moved to Reporting',
      'Fieldwork phase completed and report drafting initiated'
    );
    notify(`${eng.ref} moved to Reporting (Stage 03).`);
  };

  const handleReviewAction = (
    note: WorkingNote,
    targetStatus: WorkingNote['status'],
    rawComment?: string
  ) => {
    setSecurityBanner(null);
    // Maker-Checker SoD checks on approvals
    if (
      (targetStatus === 'For independent review' || targetStatus === 'Cleared') &&
      accessActive &&
      currentUser.name === note.author &&
      !currentUser.canApproveCAE
    ) {
      setSecurityBanner(
        `Segregation of Duties (SoD): ${currentUser.name} prepared ${note.ref} and cannot approve their own working note.`
      );
      return;
    }
    if (targetStatus === 'Cleared') {
      const check = checkWorkingNoteReviewPermission(
        currentUser,
        note,
        eng,
        accessActive
      );
      if (!check.allowed) {
        setSecurityBanner(check.reason || 'Access denied by Segregation of Duties policy.');
        return;
      }
      if (
        accessActive &&
        note.status === 'For independent review' &&
        eng.headReviewer === currentUser.name &&
        eng.independentReviewer !== currentUser.name &&
        !currentUser.canApproveCAE
      ) {
        setSecurityBanner(
          `Segregation of Duties (SoD): Head reviewer (${eng.headReviewer}) cannot perform final Independent Review clearance.`
        );
        return;
      }
    }
    const cleanComment = rawComment ? sanitizeMultiline(rawComment, 800) : undefined;
    const nowStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const nextVersions: WorkingNoteVersion[] = [
      ...(note.versions ?? []),
      {
        version: (note.versions?.length ?? 0) + 1,
        at: nowStr,
        by: currentUser.name,
        action: `Status → ${targetStatus}`,
        procedure: note.testingProcedure,
        observations: note.observations,
        conclusion: note.conclusion,
        status: targetStatus,
        hasException: note.hasException,
      },
    ];
    const nextComments: WorkingNoteComment[] = cleanComment
      ? [
          ...(note.comments ?? []),
          {
            id: `wnc-${Date.now()}`,
            at: nowStr,
            by: currentUser.name,
            role: currentUser.headerSubtitle || currentUser.roleTitle,
            text: cleanComment,
            visibility: 'Internal',
          },
        ]
      : note.comments ?? [];

    if (onUpdateWorkingNote) {
      onUpdateWorkingNote(eng.id, {
        ...note,
        status: targetStatus,
        updatedAt: nowStr,
        reviewerComments: cleanComment || note.reviewerComments,
        versions: nextVersions,
        comments: nextComments,
        modifiedBy: getCurrentAccountEmail(),
        modifiedAt: new Date().toISOString(),
      });
    } else {
      onApproveWorkingNote(eng.id, note.id, targetStatus, cleanComment);
    }
    notify(`${note.ref} updated to "${targetStatus}" by ${currentUser.name}.`);
  };

  const workingNoteSections: FormSectionDef[] = [
    {
      id: 'details',
      label: 'Workpaper Details',
      description: 'Identify the working note title and the control area under review.',
    },
    {
      id: 'testing',
      label: 'Testing & Observations',
      description: 'Document testing steps, observed evidence, and overall control conclusion.',
    },
    {
      id: 'trail',
      label: 'Authorship & Trail',
      description: 'Review prepared workpaper summary and authorship metadata before saving.',
    },
  ];

  const findingSections: FormSectionDef[] = [
    {
      id: 'classification',
      label: 'Classification',
      description: 'Specify finding title, severity rating, category, and linked working note.',
    },
    {
      id: 'analysis',
      label: 'Condition & Cause',
      description: 'Record the observed condition, policy criteria, and underlying root cause.',
    },
    {
      id: 'remediation',
      label: 'Action Plan & Dates',
      description: 'Document effect, recommendation, accountable action owner, and target remediation date.',
    },
    {
      id: 'trail',
      label: 'Review & Record Trail',
      description: 'Confirm finding summary and authorship trail before raising the Stage 03 observation.',
    },
  ];

  const handleNoteBeforeNext = (step: number): boolean => {
    setNoteFormError(null);
    if (
      step === 0 &&
      (!sanitizeText(noteTitle, 160) ||
        !sanitizeText(noteArea, 100) ||
        !sanitizeMultiline(noteObjective, 600) ||
        !sanitizeMultiline(noteScope, 600))
    ) {
      setNoteFormError('Complete Title, Control Area, Test Objective, and Scope before continuing.');
      return false;
    }
    if (
      step === 1 &&
      (!sanitizeText(noteSampling, 300) ||
        !sanitizeText(noteDataSource, 300) ||
        !sanitizeText(notePolicyRef, 300) ||
        !sanitizeMultiline(noteProc, 1000) ||
        !sanitizeMultiline(noteObservations, 1000))
    ) {
      setNoteFormError('Complete Sampling, Data Source, Policy Reference, Testing Procedure, and Observations before continuing.');
      return false;
    }
    return true;
  };

  const handleFindingBeforeNext = (step: number): boolean => {
    setFindingFormError(null);
    if (step === 0) {
      const linkedNote = eng.workingNotes.find((note) => note.ref === fndLinkedNote);
      if (!sanitizeText(fndTitle, 180) || !linkedNote || linkedNote.status !== 'Cleared') {
        setFindingFormError('Enter Finding Title and select a Cleared Working Note before continuing.');
        return false;
      }
    } else if (step === 1) {
      if (!sanitizeMultiline(fndCondition, 800) || !sanitizeMultiline(fndCriteria, 600) || !sanitizeMultiline(fndCause, 600)) {
        setFindingFormError('Complete Condition, Criteria, and Root Cause before continuing.');
        return false;
      }
    } else if (step === 2) {
      if (!sanitizeMultiline(fndEffect, 600) || !sanitizeMultiline(fndRecommendation, 800) || !sanitizeText(fndOwner, 100) || !sanitizeText(fndTargetDate, 40)) {
        setFindingFormError('Complete Effect, Recommendation, Action Owner, and Target Remediation Date.');
        return false;
      }
    }
    return true;
  };

  const handleCreateWorkingNote = (e: React.FormEvent) => {
    e.preventDefault();
    setNoteFormError(null);
    const safeTitle = sanitizeText(noteTitle, 160);
    const safeArea = sanitizeText(noteArea, 100);
    const safeObjective = sanitizeMultiline(noteObjective, 600);
    const safeScope = sanitizeMultiline(noteScope, 600);
    const safeSampling = sanitizeText(noteSampling, 300);
    const safeDataSource = sanitizeText(noteDataSource, 300);
    const safePolicyRef = sanitizeText(notePolicyRef, 300);
    const safeAuditeeComments = sanitizeMultiline(noteAuditeeComments, 800);
    const safeProcedure = sanitizeMultiline(noteProc, 1000);
    const safeObservations = sanitizeMultiline(noteObservations, 1000);
    if (!safeTitle || !safeArea || !safeObjective || !safeScope) {
      setNoteModalStep(0);
      setNoteFormError('Complete Title, Control Area, Test Objective, and Scope before saving.');
      return;
    }
    if (!safeSampling || !safeDataSource || !safePolicyRef || !safeProcedure || !safeObservations) {
      setNoteModalStep(1);
      setNoteFormError('Complete Sampling, Data Source, Policy Reference, Testing Procedure, and Observations before saving.');
      return;
    }
    onAddWorkingNote(eng.id, safeTitle, safeArea, safeProcedure, safeObservations, noteConclusion, {
      testObjective: safeObjective,
      scope: safeScope,
      sampling: safeSampling,
      dataSource: safeDataSource,
      policyReference: safePolicyRef,
      auditeeComments: safeAuditeeComments || undefined,
      attachments: noteAttachments.length > 0 ? noteAttachments : undefined,
    });
    setNoteTitle('');
    setNoteArea('');
    setNoteObjective('');
    setNoteScope('');
    setNoteSampling('');
    setNoteDataSource('');
    setNotePolicyRef('');
    setNoteAuditeeComments('');
    setNoteProc('');
    setNoteObservations('');
    setNoteConclusion('Not concluded');
    setNoteAttachments([]);
    setNoteAttachDraftName('');
    setSelectedTemplateId('');
    setNewTemplateName('');
    setNoteModalStep(0);
    setNoteFormError(null);
    setShowNewNoteModal(false);
    notify(`Working note "${safeTitle}" created and submitted for review.`);
  };

  const handleCreateFinding = (e: React.FormEvent) => {
    e.preventDefault();
    setFindingFormError(null);
    const safeTitle = sanitizeText(fndTitle, 180);
    const condition = sanitizeMultiline(fndCondition, 800);
    const criteria = sanitizeMultiline(fndCriteria, 600);
    const cause = sanitizeMultiline(fndCause, 600);
    const effect = sanitizeMultiline(fndEffect, 600);
    const recommendation = sanitizeMultiline(fndRecommendation, 800);
    const owner = sanitizeText(fndOwner, 100);
    const targetDate = sanitizeText(fndTargetDate, 40);
    const linkedNote = eng.workingNotes.find((note) => note.ref === fndLinkedNote);
    if (!safeTitle || !findingSeverities.includes(fndSeverity) || !findingCategories.includes(fndCategory) || !linkedNote || linkedNote.status !== 'Cleared') {
      setFindingModalStep(0);
      setFindingFormError('Enter Finding Title, Severity, Category, and select a Cleared Linked Working Note.');
      return;
    }
    if (!condition || !criteria || !cause) {
      setFindingModalStep(1);
      setFindingFormError('Complete Condition, Criteria, and Root Cause before saving.');
      return;
    }
    if (!effect || !recommendation || !owner || !targetDate) {
      setFindingModalStep(2);
      setFindingFormError('Complete Effect, Recommendation, Action Owner, and Target Remediation Date.');
      return;
    }
    const nextIdx = nextIdentifierSequence(eng.findings, 'FN');
    const newFinding: AuditFinding = {
      id: createUniqueRecordId('fn'),
      ref: formatConfiguredIdentifier('finding', nextIdx, eng.year),
      title: safeTitle,
      severity: fndSeverity,
      category: fndCategory,
      condition,
      criteria,
      cause,
      effect,
      recommendation,
      owner,
      targetDate: formatDateForDisplay(targetDate),
      status: 'Open',
      linkedNoteRef: linkedNote.ref,
      isRecurring: fndIsRecurring,
      priorFindingRef: fndIsRecurring ? sanitizeText(fndPriorRef, 80) || undefined : undefined,
      actionPlan: sanitizeMultiline(fndActionPlanText, 800) || recommendation,
      actionPlans: fndActionPlans.length > 0 ? fndActionPlans : undefined,
    };
    onAddFinding?.(eng.id, newFinding);
    setFndTitle('');
    setFndCondition('');
    setFndCriteria('');
    setFndCause('');
    setFndEffect('');
    setFndRecommendation('');
    setFndOwner('');
    setFndTargetDate('');
    setFndLinkedNote('');
    setFndIsRecurring(false);
    setFndPriorRef('');
    setFndActionPlanText('');
    setFndActionPlans([]);
    setFindingModalStep(0);
    setFindingFormError(null);
    setShowNewFindingModal(false);
    notify(`Finding ${newFinding.ref} added and linked to ${newFinding.linkedNoteRef}.`);
  };

  const handleUploadNewFile = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateFileUpload(uploadFileName, uploadSizeKB);
    if (!check.valid) {
      setSecurityBanner(`OWASP File Security Policy: ${check.error}`);
      return;
    }
    setSecurityBanner(null);
    const createdFile: AuditFile = {
      id: createUniqueRecordId('af'),
      name: check.sanitizedName,
      folder: uploadFolder,
      size: `${uploadSizeKB} KB`,
      uploadedBy: currentUser.name,
      uploadedAt: '4 Oct 2026, 14:35',
    };
    onUploadFile?.(eng.id, createdFile);
    setUploadFileName('');
    notify(`Uploaded ${createdFile.name} to folder "${createdFile.folder}".`);
  };

  const filteredNotes = eng.workingNotes.filter((wn) => {
    if (noteFilter === 'All') return true;
    if (noteFilter === 'Exceptions') return wn.hasException;
    return wn.status === noteFilter;
  });

  const filteredFiles = eng.files.filter(
    (f) => folderFilter === 'All folders' || f.folder === folderFilter
  );

  const filteredTrail = eng.activityLog.filter(
    (log) =>
      trailSearch.trim() === '' ||
      log.action.toLowerCase().includes(trailSearch.toLowerCase()) ||
      log.actor.toLowerCase().includes(trailSearch.toLowerCase()) ||
      (log.detail && log.detail.toLowerCase().includes(trailSearch.toLowerCase()))
  );

  return (
    <div className="space-y-3.5">
      {/* Top Breadcrumb Return Row */}
      <div className="flex items-center justify-between text-xs px-1">
        <button
          type="button"
          onClick={() => onSelectEngagement(null)}
          className="font-medium text-slate-700 dark:text-purple-200 hover:text-slate-950 flex items-center gap-1 cursor-pointer"
        >
          <span>← Ongoing audits</span>
        </button>

        <div className="text-slate-600 dark:text-purple-200/80">
          Signed in as <strong className="font-bold text-slate-900 dark:text-purple-50">{currentUser.name}</strong>
        </div>
      </div>

      {securityBanner && (
        <div className="px-4 py-2.5 bg-rose-50/90 dark:bg-rose-500/15 border border-rose-300 rounded-md flex items-center justify-between text-xs text-rose-950">
          <span>
            <strong>Security &amp; SoD Guardrail:</strong> {securityBanner}
          </span>
          <button
            type="button"
            onClick={() => setSecurityBanner(null)}
            className="font-semibold text-rose-800 dark:text-rose-200 ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {actionToast && (
        <div className="px-4 py-2.5 bg-[#E4DDF8] dark:bg-purple-500/25 border border-[#542D84]/30 rounded-md flex items-center justify-between text-xs text-[#492785] dark:text-purple-300 font-medium">
          <span>{actionToast}</span>
          <button
            type="button"
            onClick={() => setActionToast(null)}
            className="font-bold ml-4 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Engagement Header Card */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.08em] text-slate-500 dark:text-purple-300/75 uppercase font-mono-tabular">
              {eng.ref} · {eng.category.toUpperCase()} · STAGE 0{eng.lifecycleStage} ({LIFECYCLE_STAGES.find((s) => s.id === eng.lifecycleStage)?.title.toUpperCase() || 'FIELDWORK'})
            </div>
            <h2 className="text-[22px] font-bold text-slate-900 dark:text-purple-50 tracking-tight mt-0.5">
              {eng.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectEngagement(null)}
              className="px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-700 dark:text-purple-200 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              ← All audits
            </button>
            {(eng.status === 'Planned' || eng.status === 'Scheduled') && (
              <button
                type="button"
                onClick={handleStartFieldwork}
                className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Start fieldwork
              </button>
            )}
            {eng.status === 'In progress' && (
              <button
                type="button"
                onClick={handleMoveToReporting}
                className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Move to reporting
              </button>
            )}
            {eng.status === 'Closed' && onScheduleNextCycle && (
              <button
                type="button"
                onClick={() => {
                  onScheduleNextCycle(eng.id, nextCycleMonths);
                  notify(`Next-cycle audit scheduled (+${nextCycleMonths} months).`);
                }}
                className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Schedule next cycle
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setCockpitTab('details');
                setShowCockpitModal(true);
              }}
              className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Stage roadmap &amp; cockpit ({readiness.ratio})
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-slate-600 dark:text-purple-200/80">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-300">
            <span className="w-1.5 h-1.5 rounded-full bg-[#492785]" />
            {eng.status}
          </span>
          <span className="font-mono-tabular font-semibold text-slate-700 dark:text-purple-200">
            {readiness.ratio}
          </span>
          <span>
            {eng.entityName} · {eng.department}
          </span>
          <span>
            AIC <strong className="text-slate-900 dark:text-purple-50 font-semibold">{eng.lead}</strong> · Head
            reviewer{' '}
            <strong className="text-slate-900 dark:text-purple-50 font-semibold">{eng.headReviewer}</strong> ·
            Independent reviewer{' '}
            <strong className="text-slate-900 dark:text-purple-50 font-semibold">
              {eng.independentReviewer}
            </strong>
          </span>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="border-b border-slate-300/80 dark:border-purple-300/20 flex flex-wrap items-center gap-1.5 px-1">
        {SUB_TABS.map((st) => {
          const isActive = activeSubTab === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => onSelectSubTab(st.id)}
              className={`px-3.5 py-2.5 text-[13px] border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? 'border-slate-900 font-semibold text-slate-900 dark:text-purple-50'
                  : 'border-transparent text-slate-600 dark:text-purple-200/80 hover:text-slate-900'
              }`}
            >
              <span>{st.label}</span>
              {typeof st.count === 'number' && (
                <span className="px-1.5 py-0.2 bg-white/90 rounded-full text-[11px] font-mono-tabular font-semibold text-slate-700 dark:text-purple-200 border border-slate-300/80">
                  {st.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: DASHBOARD */}
      {activeSubTab === 'dashboard' && (
        <div className="space-y-5 pt-1">
          {/* 6 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* 1. FIELDWORK */}
            <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-5 shadow-2xs flex flex-col justify-between">
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                  FIELDWORK
                </div>
                <div className="text-[26px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-1">
                  {eng.fieldworkPct}%
                </div>
                <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-1 tabular-nums">
                  Day {eng.fieldworkDayCurrent} of {eng.fieldworkDayTotal}
                </div>
              </div>
              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mt-3">
                <div
                  className="h-full bg-slate-600 rounded-full"
                  style={{ width: `${eng.fieldworkPct}%` }}
                />
              </div>
            </div>

            {/* 2. TIMELINE ACTIVITIES */}
            <div
              onClick={() => setShowCockpitModal(true)}
              className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 hover:border-[#542D84]/50 p-5 shadow-2xs flex flex-col justify-between cursor-pointer"
            >
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                  TIMELINE ACTIVITIES
                </div>
                <div className="text-[26px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-1">
                  {completedTimelineCount}/{totalTimelineCount}
                </div>
              </div>
              <div className="text-xs font-medium text-[#B93829] mt-2 tabular-nums">
                {pastDueActivities.length} past due
              </div>
            </div>

            {/* 3. WORKING NOTES */}
            <div
              onClick={() => onSelectSubTab('working-notes')}
              className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 hover:border-[#542D84]/50 p-5 shadow-2xs flex flex-col justify-between cursor-pointer"
            >
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                  WORKING NOTES
                </div>
                <div className="text-[26px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-1">
                  {eng.workingNotes.length}
                </div>
              </div>
              <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-2 tabular-nums leading-snug">
                {notesWithExceptions} with exceptions · {clearedNotes} cleared
              </div>
            </div>

            {/* 4. FINDINGS */}
            <div
              onClick={() => onSelectSubTab('findings')}
              className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 hover:border-[#542D84]/50 p-5 shadow-2xs flex flex-col justify-between cursor-pointer"
            >
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                  FINDINGS
                </div>
                <div className="text-[26px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-1">
                  {eng.findings.length}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-purple-200/80 mt-2 tabular-nums">
                <span className="px-1.5 py-0.5 rounded bg-[#B93829] text-white font-bold text-[11px]">
                  {criticalFindings}
                </span>
                <span>Critical</span>
                <span className="px-1.5 py-0.5 rounded bg-[#D97724] text-white font-bold text-[11px]">
                  {highFindings}
                </span>
                <span>High</span>
                <span className="px-1.5 py-0.5 rounded bg-[#C99E2C] text-white font-bold text-[11px]">
                  {medLowFindings}
                </span>
                <span>Med/Low</span>
              </div>
            </div>

            {/* 5. REVIEW QUEUE */}
            <div
              onClick={() => onSelectSubTab('review')}
              className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 hover:border-[#542D84]/50 p-5 shadow-2xs flex flex-col justify-between cursor-pointer"
            >
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                  REVIEW QUEUE
                </div>
                <div className="text-[26px] font-bold text-[#B93829] font-mono-tabular leading-tight mt-1">
                  {pendingReviewNotes.length}
                </div>
              </div>
              <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-2 tabular-nums leading-snug">
                {headReviewCount} head · {indReviewCount} independent · {returnedCount} returned
              </div>
            </div>

            {/* 6. FILES */}
            <div
              onClick={() => onSelectSubTab('files')}
              className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 hover:border-[#542D84]/50 p-5 shadow-2xs flex flex-col justify-between cursor-pointer"
            >
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                  FILES
                </div>
                <div className="text-[26px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-1">
                  {eng.files.length}
                </div>
              </div>
              <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-2 tabular-nums">
                2 folders in use
              </div>
            </div>
          </div>

          {/* Needs Attention & Recent Activity Panels */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left Panel: Needs attention (5 cols) */}
            <div className="lg:col-span-5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
              <h3 className="text-[16px] font-bold text-slate-900 dark:text-purple-50">Needs attention</h3>

              <div className="mt-4 divide-y divide-slate-200/70 dark:divide-purple-300/10">
                {pendingReviewNotes.map((wn, index) => (
                  <div
                    key={wn.id}
                    className="py-3.5 first:pt-0 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-[13px] font-medium text-slate-900 dark:text-purple-50">
                        <span className="font-mono-tabular">{normalizeLegacyIdentifier(wn.ref, 'WP', index + 1)}</span> {wn.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                        {wn.status === 'For head review'
                          ? `Waiting for head review (${eng.headReviewer})`
                          : 'Waiting for independent review (reviewer to be assigned)'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedNoteModal(wn)}
                      className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer shrink-0"
                    >
                      Open
                    </button>
                  </div>
                ))}

                {pendingReviewNotes.length === 0 && (
                  <div className="py-3 text-xs text-slate-500 dark:text-purple-300/75">
                    All working notes have been reviewed and cleared.
                  </div>
                )}
              </div>

              {/* Past-due activities sub-section */}
              <div className="mt-5 pt-4 border-t border-slate-200/85 dark:border-purple-300/15">
                <h4 className="text-xs font-bold text-slate-900 dark:text-purple-50">Past-due activities</h4>
                <div className="mt-3 divide-y divide-slate-200/70 dark:divide-purple-300/10">
                  {pastDueActivities.map((act) => (
                    <div
                      key={act.id}
                      className="py-3 first:pt-0 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-[13px] text-slate-900 dark:text-purple-50 font-medium">
                          {act.name}
                        </div>
                        <div className="text-xs text-[#B93829] mt-0.5 tabular-nums">
                          Due {act.dueDate} · {act.roleResponsible}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onCompleteActivity(eng.id, act.id)}
                        className="px-2.5 py-1 bg-purple-100/55 dark:bg-white/[0.08] hover:bg-purple-100/60 dark:hover:bg-purple-500/20 text-slate-700 dark:text-purple-200 hover:text-[#542D84] rounded text-[11px] font-semibold cursor-pointer shrink-0"
                      >
                        Mark done
                      </button>
                    </div>
                  ))}
                  {pastDueActivities.length === 0 && (
                    <div className="py-2 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                      No past-due timeline activities.
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right Panel: Recent activity (7 cols) */}
            <div className="lg:col-span-7 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
              <div className="flex items-center justify-between">
                <h3 className="text-[16px] font-bold text-slate-900 dark:text-purple-50">Recent activity</h3>
                <button
                  type="button"
                  onClick={() => onSelectSubTab('audit-trail')}
                  className="text-xs font-semibold text-slate-800 dark:text-purple-100 hover:text-[#542D84] cursor-pointer"
                >
                  Full audit trail
                </button>
              </div>

              <div className="mt-4 divide-y divide-slate-200/70 dark:divide-purple-300/10">
                {eng.activityLog.map((log, idx) => (
                  <div key={`${log.id}-${idx}`} className="py-3 first:pt-0">
                    <div className="text-[11.5px] font-mono-tabular text-slate-500 dark:text-purple-300/75">
                      {log.timestamp} · {log.actor}
                    </div>
                    <div className="text-[13.5px] font-medium text-slate-900 dark:text-purple-50 mt-0.5">
                      {log.action}
                    </div>
                    {log.detail && (
                      <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">{log.detail}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: WORKING NOTES */}
      {activeSubTab === 'working-notes' && (
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-[18px] font-bold text-slate-900 dark:text-purple-50">
                Working notes &amp; control testing ({eng.workingNotes.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Stage 02 Fieldwork workpapers — walkthroughs, sample testing, exceptions, and 3-tier supervisory sign-off.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter working notes"
                value={noteFilter}
                onChange={(e) => setNoteFilter(e.target.value)}
                className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-800 dark:text-purple-100"
              >
                <option value="All">All notes ({eng.workingNotes.length})</option>
                <option value="Draft">Draft</option>
                <option value="For head review">For head review</option>
                <option value="Returned by head">Returned by head</option>
                <option value="For independent review">For independent review</option>
                <option value="Returned by reviewer">Returned by reviewer</option>
                <option value="Returned">Returned</option>
                <option value="Cleared">Cleared</option>
                <option value="Exceptions">With exceptions ({notesWithExceptions})</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  setNoteModalStep(0);
                  setNoteFormError(null);
                  setShowNewNoteModal(true);
                }}
                className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                New working note
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10 border-t border-slate-200/85 dark:border-purple-300/15">
            {filteredNotes.map((wn) => (
              <div
                key={wn.id}
                className="py-5 flex flex-col xl:flex-row xl:items-start justify-between gap-5"
              >
                <div className="space-y-2 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-tabular text-xs font-bold px-2 py-0.5 bg-purple-100/55 dark:bg-white/[0.08] rounded text-slate-800 dark:text-purple-100">
                      {wn.ref}
                    </span>
                    <span className="text-[15px] font-bold text-slate-900 dark:text-purple-50">{wn.title}</span>
                    {wn.hasException ? (
                      <span className="px-2 py-0.5 rounded bg-rose-100 text-[#B93829] text-[11px] font-bold">
                        Exception noted
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold">
                        No exception
                      </span>
                    )}
                    {wn.shared && (
                      <span className="px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-500/20 text-sky-900 dark:text-sky-200 text-[11px] font-semibold">
                        Shared with auditee
                      </span>
                    )}
                    {(wn.versions?.length ?? 0) > 0 && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-purple-200 text-[10.5px] font-mono-tabular">
                        v{wn.versions!.length}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-purple-300/75">
                    Control Area: <strong className="text-slate-700 dark:text-purple-200">{wn.controlArea}</strong> ·
                    Prepared by <strong className="text-slate-700 dark:text-purple-200">{wn.author}</strong> · Updated{' '}
                    <span className="font-mono-tabular">{wn.updatedAt}</span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-4 bg-purple-50/45 dark:bg-white/[0.03] p-4 rounded-lg text-xs">
                    <div>
                      <span className="font-semibold text-slate-800 dark:text-purple-100 block mb-0.5">
                        Walkthrough &amp; Testing Procedure:
                      </span>
                      <span className="text-slate-600 dark:text-purple-200/80 leading-relaxed">
                        {wn.testingProcedure}
                      </span>
                      {wn.observations && (
                        <div className="mt-1.5 pt-1.5 border-t border-slate-200/75 dark:border-purple-300/15">
                          <span className="font-semibold text-slate-800 dark:text-purple-100 block mb-0.5">
                            Observations:
                          </span>
                          <span className="text-slate-600 dark:text-purple-200/80">{wn.observations}</span>
                        </div>
                      )}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-800 dark:text-purple-100 block mb-0.5">
                        Test Result &amp; Conclusion:
                      </span>
                      <span className="text-slate-700 dark:text-purple-200 leading-relaxed">{wn.conclusion}</span>
                      {wn.reviewerComments && (
                        <div className="mt-1.5 pt-1.5 border-t border-slate-200/85 dark:border-purple-300/15 text-[#492785] dark:text-purple-300 font-medium">
                          Reviewer comment: {wn.reviewerComments}
                        </div>
                      )}
                      {(wn.testObjective || wn.scope || wn.sampling || wn.dataSource || wn.policyReference) && (
                        <div className="mt-1.5 pt-1.5 border-t border-slate-200/75 dark:border-purple-300/15 grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-slate-600 dark:text-purple-200/85">
                          {wn.testObjective && <div><strong>Objective:</strong> {wn.testObjective}</div>}
                          {wn.scope && <div><strong>Scope:</strong> {wn.scope}</div>}
                          {wn.sampling && <div><strong>Sampling:</strong> {wn.sampling}</div>}
                          {wn.dataSource && <div><strong>Data Source:</strong> {wn.dataSource}</div>}
                          {wn.policyReference && <div><strong>Policy Ref:</strong> {wn.policyReference}</div>}
                          {wn.auditeeComments && <div><strong>Auditee Note:</strong> {wn.auditeeComments}</div>}
                        </div>
                      )}
                      {(wn.attachments?.length ?? 0) > 0 && (
                        <div className="mt-1.5 pt-1.5 border-t border-slate-200/75 dark:border-purple-300/15 flex flex-wrap gap-1.5">
                          {wn.attachments!.map((att) => (
                            <span
                              key={att.id}
                              className="px-2 py-0.5 rounded bg-purple-100/70 dark:bg-purple-500/20 text-[#492785] dark:text-purple-200 text-[10.5px] font-mono-tabular font-semibold"
                            >
                              {att.ref} · {att.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap lg:flex-col items-end gap-2 shrink-0">
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                      wn.status === 'Cleared'
                        ? 'bg-[#DCEFE2] text-[#1E6339]'
                        : wn.status === 'For head review'
                        ? 'bg-[#DCE8FB] text-[#1D4ED8]'
                        : wn.status === 'For independent review'
                        ? 'bg-[#E4DDF8] text-[#492785]'
                        : wn.status.startsWith('Returned')
                        ? 'bg-amber-100 text-amber-900 dark:text-amber-200'
                        : 'bg-slate-200 text-slate-800 dark:text-purple-100'
                    }`}
                  >
                    {wn.status}
                  </span>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 mt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const nextShared = !wn.shared;
                        persistWorkingNote(
                          {
                            ...wn,
                            shared: nextShared,
                            sharedAt: nextShared ? new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : undefined,
                            sharedBy: nextShared ? currentUser.name : undefined,
                          },
                          nextShared ? `Shared ${wn.ref} with auditee` : `Unshared ${wn.ref} from auditee portal`
                        );
                        notify(nextShared ? `${wn.ref} shared to Auditee My Audits portal.` : `${wn.ref} removed from Auditee portal.`);
                      }}
                      className="px-2.5 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 hover:bg-sky-50 dark:hover:bg-sky-500/15 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-semibold text-slate-700 dark:text-purple-200 cursor-pointer whitespace-nowrap"
                    >
                      {wn.shared ? 'Unshare' : 'Share with auditee'}
                    </button>
                    {wn.hasException && (
                      <button
                        type="button"
                        disabled={wn.status !== 'Cleared'}
                        title={wn.status !== 'Cleared' ? 'Approve & Clear workpaper before escalating' : 'Escalate cleared exception to Stage 03 finding'}
                        onClick={() => {
                          if (wn.status !== 'Cleared') return;
                          setFndLinkedNote(wn.ref);
                          setFndTitle(wn.title);
                          setFndCondition(wn.observations || wn.conclusion);
                          setFindingModalStep(0);
                          setFindingFormError(null);
                          setShowNewFindingModal(true);
                          onSelectSubTab('findings');
                        }}
                        className="px-2.5 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-100/60 dark:hover:bg-purple-500/20 border border-[#542D84]/40 text-[#542D84] dark:text-purple-300 rounded text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {wn.status === 'Cleared' ? '+ Escalate to finding' : 'Clear note to escalate'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShowNoteVersions(false);
                        setEditingNoteInModal(false);
                        setSelectedNoteModal(wn);
                      }}
                      className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-semibold text-slate-800 dark:text-purple-100 cursor-pointer whitespace-nowrap"
                    >
                      Open &amp; review
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: FINDINGS */}
      {activeSubTab === 'findings' && (
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-[18px] font-bold text-slate-900 dark:text-purple-50">
                Audit findings &amp; 5-C observations ({eng.findings.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Stage 03 Findings &amp; Report observations (Condition, Criteria, Cause, Effect, Recommendation) linked to fieldwork working notes.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectSubTab('report')}
                className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 border border-slate-300/90 dark:border-purple-300/25 text-xs font-semibold rounded-md cursor-pointer"
              >
                View draft report &amp; annex
              </button>
              <button
                type="button"
                onClick={() => {
                  setFindingModalStep(0);
                  setFindingFormError(null);
                  setShowNewFindingModal(true);
                }}
                className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer"
              >
                New finding
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {eng.findings.map((fnd) => (
              <div
                key={fnd.id}
                className="border border-slate-200/85 dark:border-purple-300/15 rounded-lg p-5 space-y-4 hover:border-slate-300 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-bold text-white ${
                        fnd.severity === 'Critical'
                          ? 'bg-[#B93829]'
                          : fnd.severity === 'High'
                          ? 'bg-[#D97724]'
                          : 'bg-[#C99E2C]'
                      }`}
                    >
                      {fnd.severity}
                    </span>
                    <span className="font-mono-tabular text-xs font-bold text-slate-600 dark:text-purple-200/80">
                      {fnd.ref}
                    </span>
                    <span className="px-2 py-0.5 bg-purple-100/55 dark:bg-white/[0.08] rounded text-[11px] font-mono-tabular text-slate-700 dark:text-purple-200">
                      Linked: {fnd.linkedNoteRef}
                    </span>
                    <h4 className="text-[15px] font-bold text-slate-900 dark:text-purple-50">{fnd.title}</h4>
                    {fnd.isRecurring && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200 text-[11px] font-semibold">
                        Recurring{fnd.priorFindingRef ? ` (${fnd.priorFindingRef})` : ''}
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-[#492785] dark:text-purple-300 bg-[#E4DDF8] dark:bg-purple-500/25 px-2.5 py-0.5 rounded-full">
                    {fnd.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700 dark:text-purple-200 bg-purple-50/40 dark:bg-white/[0.03] p-4 rounded-lg">
                  <div>
                    <strong className="text-slate-900 dark:text-purple-50 block">1. Condition (What was found):</strong>
                    {fnd.condition}
                  </div>
                  <div>
                    <strong className="text-slate-900 dark:text-purple-50 block">2. Criteria (Policy / Standard):</strong>
                    {fnd.criteria}
                  </div>
                  <div>
                    <strong className="text-slate-900 dark:text-purple-50 block">3. Cause (Root cause):</strong>
                    {fnd.cause}
                  </div>
                  <div>
                    <strong className="text-slate-900 dark:text-purple-50 block">4. Effect / Risk Impact:</strong>
                    {fnd.effect}
                  </div>
                  <div className="md:col-span-2 pt-1 border-t border-slate-200/80 dark:border-purple-300/15">
                    <strong className="text-slate-900 dark:text-purple-50">5. Audit Recommendation:</strong>{' '}
                    {fnd.recommendation}
                  </div>
                  {(fnd.actionPlan || (fnd.actionPlans?.length ?? 0) > 0) && (
                    <div className="md:col-span-2 pt-1 border-t border-slate-200/80 dark:border-purple-300/15 space-y-1">
                      <strong className="text-slate-900 dark:text-purple-50 block">Management Action Plans:</strong>
                      {fnd.actionPlan && <div>{fnd.actionPlan}</div>}
                      {(fnd.actionPlans ?? []).map((ap) => (
                        <div key={ap.id} className="text-[11px] bg-white/70 dark:bg-white/[0.04] px-2 py-1 rounded flex flex-wrap justify-between gap-2">
                          <span>{ap.description}</span>
                          <span className="font-mono-tabular text-slate-600 dark:text-purple-300">
                            Issue Owner: {ap.issueOwnerAccountable} · Action Owner: {ap.actionOwnerResponsible} · Due {ap.targetDate} ({ap.status})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <div className="text-slate-600 dark:text-purple-200/80">
                    Action Owner: <strong className="text-slate-900 dark:text-purple-50">{fnd.owner}</strong> ·
                    Target Remediation Date:{' '}
                    <strong className="font-mono-tabular text-slate-900 dark:text-purple-50">{fnd.targetDate}</strong>
                    {(fnd.actionPlans?.length ?? 0) > 0 && ` · ${fnd.actionPlans!.length} linked action plan(s)`}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFindingPlan(fnd);
                        setPlanOwnerInput(fnd.owner);
                        setPlanDateInput(toDateInputValue(fnd.targetDate));
                        setPlanResponseInput(fnd.actionPlan || fnd.recommendation);
                        setPlanIsRecurring(Boolean(fnd.isRecurring));
                        setPlanPriorRef(fnd.priorFindingRef || '');
                        setPlanActionPlans(fnd.actionPlans ?? []);
                        onSelectSubTab('auditee');
                      }}
                      className="px-3 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 border border-slate-300/90 dark:border-purple-300/25 rounded font-semibold text-slate-700 dark:text-purple-200 cursor-pointer"
                    >
                      Manage action plan (Stage 04)
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: REVIEW */}
      {activeSubTab === 'review' && (
        <div className="space-y-4">
          {/* Review Summary KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-4 shadow-2xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                INDEPENDENT REVIEW QUEUE
              </div>
              <div className="text-2xl font-bold text-slate-900 dark:text-purple-50 font-mono-tabular mt-1">
                {indReviewCount}
              </div>
              <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
                Reviewer: {eng.independentReviewer}
              </div>
            </div>
            <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-4 shadow-2xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                HEAD REVIEW QUEUE
              </div>
              <div className="text-2xl font-bold text-[#1D4ED8] font-mono-tabular mt-1">
                {headReviewCount}
              </div>
              <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
                Head Reviewer: {eng.headReviewer}
              </div>
            </div>
            <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-4 shadow-2xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                CLEARED WORKPAPERS
              </div>
              <div className="text-2xl font-bold text-[#1E6339] font-mono-tabular mt-1">
                {clearedNotes}/{eng.workingNotes.length}
              </div>
              <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
                Ready for final report sign-off
              </div>
            </div>
          </div>

          <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[17px] font-bold text-slate-900 dark:text-purple-50">
                  Supervisory Review Register ({allReviewableNotes.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                  Working papers awaiting review and approved/cleared sign-offs by Head Reviewer ({eng.headReviewer}) or Independent Reviewer. Approved items remain visible for audit inspection.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-full border border-slate-300/80 dark:border-purple-300/20 bg-white/70 dark:bg-[#1B1330]/70 p-0.5 text-[11px] font-semibold">
                  {([
                    { id: 'all', label: `All (${allReviewableNotes.length})` },
                    { id: 'pending', label: `For review (${pendingReviewNotes.length})` },
                    { id: 'cleared', label: `Approved & Cleared (${clearedReviewNotes.length})` },
                  ] as const).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setReviewTabFilter(pill.id)}
                      className={`px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
                        reviewTabFilter === pill.id
                          ? 'bg-[#492785] text-white'
                          : 'text-slate-600 dark:text-purple-200 hover:text-slate-900'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-300 text-xs font-semibold">
                  Reviewer: {currentUser.name} ({currentUser.roleTitle})
                </span>
              </div>
            </div>

            <div className="mt-4 divide-y divide-slate-200/70 dark:divide-purple-300/10">
              {displayedReviewNotes.map((wn) => {
                const isCleared = wn.status === 'Cleared';
                return (
                  <div
                    key={wn.id}
                    className="py-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900 dark:text-purple-50">
                        <span>
                          <span className="font-mono-tabular">{wn.ref}</span> {wn.title}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            isCleared
                              ? 'bg-[#DCEFE2] text-[#1E6339]'
                              : wn.status === 'Returned'
                              ? 'bg-rose-100 text-[#B93829]'
                              : wn.status === 'For independent review'
                              ? 'bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-300'
                              : 'bg-[#DCE8FB] text-[#1D4ED8]'
                          }`}
                        >
                          {isCleared ? 'Approved & Cleared' : wn.status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 dark:text-purple-200/80 mt-0.5">
                        Prepared by: <strong>{wn.author}</strong> · Control Area: {wn.controlArea}
                        {wn.reviewerComments ? ` · Review note: ${wn.reviewerComments}` : ''}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">{wn.conclusion}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!isCleared && wn.status === 'For independent review' && (
                        <button
                          type="button"
                          onClick={() => handleReviewAction(wn, 'For head review')}
                          className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 border border-slate-300/90 dark:border-purple-300/25 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded cursor-pointer"
                        >
                          Pass to Head Review
                        </button>
                      )}
                      {!isCleared ? (
                        <button
                          type="button"
                          onClick={() => handleReviewAction(wn, 'Cleared')}
                          className="px-3.5 py-1.5 bg-[#542D84] hover:bg-[#412268] text-white text-xs font-semibold rounded cursor-pointer"
                        >
                          Approve &amp; clear note
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleReviewAction(wn, 'For head review', 'Reopened for supervisory review.')}
                          className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 hover:bg-purple-50/70 border border-slate-300/90 dark:border-purple-300/25 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded cursor-pointer"
                        >
                          Reopen for review
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedNoteModal(wn)}
                        className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded cursor-pointer"
                      >
                        Inspect &amp; comment
                      </button>
                    </div>
                  </div>
                );
              })}
              {displayedReviewNotes.length === 0 && (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-purple-300/75">
                  No working notes match this review filter yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 5: AUDITEE (Stage 04 Action Plans + Auditee Inquiries) */}
      {activeSubTab === 'auditee' && (
        <div className="space-y-4">
          {/* Card 1: Stage 04 Agreed Action Plans & Management Responses */}
          <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[18px] font-bold text-slate-900 dark:text-purple-50">
                  Stage 04 · Auditee Action Plans &amp; Management Responses ({eng.findings.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                  Business unit owners commit to corrective action plans, responsible officers, and target completion dates before final report issuance.
                </p>
              </div>
              {onAdvanceEngagementStage && (
                <button
                  type="button"
                  onClick={() => {
                    onAdvanceEngagementStage(5);
                    notify('Action plans locked and promoted to Stage 05 Issue Monitoring.');
                  }}
                  className="px-3.5 py-1.5 bg-[#542D84] hover:bg-[#412268] text-white text-xs font-semibold rounded-md cursor-pointer"
                >
                  Sign off action plans → Stage 05
                </button>
              )}
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-slate-500 dark:text-purple-300/75 uppercase">
                    <th className="py-2.5 pr-3">FINDING &amp; RECOMMENDATION</th>
                    <th className="py-2.5 px-3">ACTION OWNER</th>
                    <th className="py-2.5 px-3">TARGET DATE</th>
                    <th className="py-2.5 px-3">STATUS</th>
                    <th className="py-2.5 pl-3 text-right">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
                  {eng.findings.map((f) => (
                    <tr key={f.id}>
                      <td className="py-3.5 pr-3">
                        <div className="font-bold text-slate-900 dark:text-purple-50">
                          <span className="font-mono-tabular">{f.ref}</span> — {f.title}
                        </div>
                        <div className="text-slate-500 dark:text-purple-300/75 mt-0.5">{f.recommendation}</div>
                      </td>
                      <td className="py-3.5 px-3 font-medium text-slate-800 dark:text-purple-100">{f.owner}</td>
                      <td className="py-3.5 px-3 font-mono-tabular text-slate-800 dark:text-purple-100">
                        {f.targetDate}
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-300 font-semibold">
                          {f.status}
                        </span>
                      </td>
                      <td className="py-3.5 pl-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFindingPlan(f);
                            setPlanOwnerInput(f.owner);
                            setPlanDateInput(toDateInputValue(f.targetDate));
                            setPlanResponseInput(f.actionPlan || f.recommendation);
                            setPlanIsRecurring(Boolean(f.isRecurring));
                            setPlanPriorRef(f.priorFindingRef || '');
                            setPlanActionPlans(f.actionPlans ?? []);
                          }}
                          className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 border border-slate-300/90 dark:border-purple-300/25 rounded font-semibold text-slate-800 dark:text-purple-100 cursor-pointer"
                        >
                          Update response
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {editingFindingPlan && (
              <div className="mt-4 p-4 bg-white/55 dark:bg-white/[0.04] rounded-md border border-slate-200/85 dark:border-purple-300/15 space-y-3 text-xs">
                <div className="font-bold text-slate-900 dark:text-purple-50">
                  Update Auditee Management Response — {editingFindingPlan.ref} ({editingFindingPlan.title})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Accountable Issue Owner (Unit Head)
                    </label>
                    <select
                      value={planOwnerInput}
                      onChange={(e) => setPlanOwnerInput(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded text-slate-900 dark:text-purple-50"
                    >
                      <option value="">Select issue owner</option>
                      {planOwnerInput && !assignableOwners.some((o) => o.label === planOwnerInput) && (
                        <option value={planOwnerInput}>{planOwnerInput}</option>
                      )}
                      {assignableOwners.map((owner) => (
                        <option key={`plan-owner-${owner.key}`} value={owner.label}>
                          {owner.label}
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const info = lookupOwnerDetails(planOwnerInput);
                      return info ? (
                        <p className="text-[10.5px] text-slate-500 dark:text-purple-300/75 mt-1">
                          {info.title}{info.email ? ` · ${info.email}` : ''}
                        </p>
                      ) : null;
                    })()}
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Target Completion Date
                    </label>
                    <input
                      type="date"
                      required
                      value={planDateInput}
                      onChange={(e) => setPlanDateInput(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Recurring Finding Tag
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={planIsRecurring}
                          onChange={(e) => setPlanIsRecurring(e.target.checked)}
                        />
                        <span>Recurring</span>
                      </label>
                      {planIsRecurring && (
                        <input
                          type="text"
                          value={planPriorRef}
                          onChange={(e) => setPlanPriorRef(e.target.value)}
                          placeholder="Prior ref (e.g. FN-2025-02)"
                          className="flex-1 px-2 py-1 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/85 dark:bg-[#1B1330]/85"
                        />
                      )}
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Agreed Corrective Action Plan Summary
                  </label>
                  <input
                    type="text"
                    value={planResponseInput}
                    onChange={(e) => setPlanResponseInput(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded"
                  />
                </div>
                <div className="p-3 rounded border border-slate-200/80 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.02] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800 dark:text-purple-100">
                      Action Plan Breakdown ({planActionPlans.length} deliverable{planActionPlans.length === 1 ? '' : 's'})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPlanActionPlans((prev) => [
                          ...prev,
                          {
                            id: `ap-${Date.now()}-${prev.length + 1}`,
                            description: '',
                            issueOwnerAccountable: planOwnerInput || editingFindingPlan.owner,
                            actionOwnerResponsible: planOwnerInput || editingFindingPlan.owner,
                            targetDate: planDateInput || toDateInputValue(editingFindingPlan.targetDate),
                            status: 'Open',
                          },
                        ])
                      }
                      className="px-2.5 py-1 bg-[#492785] text-white rounded text-[11px] font-semibold cursor-pointer"
                    >
                      + Add action plan item
                    </button>
                  </div>
                  {planActionPlans.map((ap, idx) => (
                    <div key={ap.id} className="grid grid-cols-1 md:grid-cols-2 gap-2.5 bg-white/80 dark:bg-white/[0.04] p-3 rounded-md border border-slate-200/70 dark:border-purple-300/15">
                      <input
                        type="text"
                        value={ap.description}
                        onChange={(e) =>
                          setPlanActionPlans((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row))
                          )
                        }
                        placeholder="Action plan deliverable..."
                        className="md:col-span-2 px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded"
                      />
                      <select
                        aria-label="Accountable Issue Owner"
                        value={ap.issueOwnerAccountable}
                        onChange={(e) =>
                          setPlanActionPlans((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, issueOwnerAccountable: e.target.value } : row))
                          )
                        }
                        className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                      >
                        <option value="">Issue Owner (Accountable)...</option>
                        {assignableOwners.map((o) => (
                          <option key={`ap-io-${o.key}`} value={o.label}>{o.label}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Responsible Action Owner"
                        value={ap.actionOwnerResponsible}
                        onChange={(e) =>
                          setPlanActionPlans((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, actionOwnerResponsible: e.target.value } : row))
                          )
                        }
                        className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                      >
                        <option value="">Action Owner (Responsible)...</option>
                        {assignableOwners.map((o) => (
                          <option key={`ap-ao-${o.key}`} value={o.label}>{o.label}</option>
                        ))}
                      </select>
                      <div className="md:col-span-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-purple-300/75 whitespace-nowrap">
                            Target date:
                          </span>
                          <input
                            type="date"
                            value={toDateInputValue(ap.targetDate)}
                            onChange={(e) =>
                              setPlanActionPlans((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, targetDate: e.target.value } : row))
                              )
                            }
                            className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setPlanActionPlans((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-rose-600 hover:text-rose-700 font-semibold text-[11px] px-2 py-1 cursor-pointer"
                        >
                          Remove item
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingFindingPlan(null)}
                    className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 text-slate-700 dark:text-purple-200 font-semibold rounded cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!planDateInput}
                    onClick={() => {
                      const cleanOwner = sanitizeText(planOwnerInput, 80);
                      const cleanDate = formatDateForDisplay(sanitizeText(planDateInput, 40));
                      if (onUpdateFinding) {
                        onUpdateFinding(eng.id, {
                          ...editingFindingPlan,
                          status: 'Action plan submitted',
                          owner: cleanOwner || editingFindingPlan.owner,
                          targetDate: cleanDate,
                          actionPlan: sanitizeMultiline(planResponseInput, 800) || editingFindingPlan.recommendation,
                          isRecurring: planIsRecurring,
                          priorFindingRef: planIsRecurring ? sanitizeText(planPriorRef, 80) || undefined : undefined,
                          actionPlans: planActionPlans.filter((p) => p.description.trim()),
                        });
                      } else {
                        onUpdateFindingStatus?.(
                          eng.id,
                          editingFindingPlan.id,
                          'Action plan submitted',
                          cleanOwner,
                          cleanDate
                        );
                      }
                      setEditingFindingPlan(null);
                      notify(`Management action plan committed for ${editingFindingPlan.ref}.`);
                    }}
                    className="px-3.5 py-1.5 bg-[#542D84] text-white font-semibold rounded cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Save &amp; commit plan
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Card 2: Auditee Contacts & Persistent PBC Document Requests */}
          <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="text-[17px] font-bold text-slate-900 dark:text-purple-50">
                  Auditee Contacts &amp; Document Requests (PBC · {(eng.documentRequests ?? []).length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                  Requests synchronize live with the auditee&apos;s My Audits collaboration portal.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  aria-label="Add auditee contact"
                  value={pbcAuditeePicker}
                  onChange={(e) => setPbcAuditeePicker(e.target.value)}
                  className="w-56 px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                >
                  <option value="">Add auditee contact…</option>
                  {assignableOwners.map((o) => (
                    <option key={`aud-pick-${o.key}`} value={o.label}>{o.label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!pbcAuditeePicker}
                  onClick={() => {
                    if (!pbcAuditeePicker) return;
                    const existing = eng.auditeeContacts ?? [];
                    if (!existing.includes(pbcAuditeePicker)) {
                      saveEngagementPatch(
                        { auditeeContacts: [...existing, pbcAuditeePicker] },
                        `Auditee contact added: ${pbcAuditeePicker}`
                      );
                    }
                    setPbcAuditeePicker('');
                  }}
                  className="px-3 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  Add contact
                </button>
              </div>
            </div>

            {(eng.auditeeContacts ?? []).length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-purple-300/75 font-semibold">Scoped contacts:</span>
                {(eng.auditeeContacts ?? []).map((contact) => (
                  <span
                    key={contact}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-purple-100/60 dark:bg-white/[0.08] text-slate-800 dark:text-purple-100 font-medium"
                  >
                    <span>{contact}</span>
                    <button
                      type="button"
                      onClick={() =>
                        saveEngagementPatch({
                          auditeeContacts: (eng.auditeeContacts ?? []).filter((c) => c !== contact),
                        })
                      }
                      className="text-slate-500 hover:text-rose-600 cursor-pointer font-bold"
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-xs border-t border-slate-200/80 dark:border-purple-300/15">
              {(eng.documentRequests ?? []).map((req, idx) => {
                const msgVal = pbcMsgDrafts[req.id] ?? '';
                const fileVal = pbcFileDrafts[req.id] ?? '';
                const updateReq = (updater: (r: EngagementDocumentRequest) => EngagementDocumentRequest, logMsg?: string) => {
                  const nextList = (eng.documentRequests ?? []).map((item) =>
                    item.id === req.id ? updater(item) : item
                  );
                  saveEngagementPatch({ documentRequests: nextList }, logMsg);
                };

                return (
                  <div key={req.id} className="py-4 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-purple-50">
                          <span className="font-mono-tabular">PBC-{String(idx + 1).padStart(2, '0')}</span> · {req.title}
                        </div>
                        <div className="text-slate-500 dark:text-purple-300/75 mt-0.5">
                          {req.source || 'Fieldwork request'} · Requested by <strong>{req.requestedBy}</strong> · Due {req.dueDate}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-semibold ${
                            req.status === 'Accepted'
                              ? 'bg-[#DCEFE2] text-[#1E6339]'
                              : req.status === 'Submitted'
                              ? 'bg-[#DCE8FB] text-[#1D4ED8]'
                              : req.status === 'Returned'
                              ? 'bg-rose-100 text-[#B93829]'
                              : req.status === 'Not applicable'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-amber-100 text-amber-900 dark:text-amber-200'
                          }`}
                        >
                          {req.status}
                        </span>
                        {req.status !== 'Accepted' && (
                          <button
                            type="button"
                            onClick={() => {
                              updateReq((r) => ({ ...r, status: 'Accepted' }), `Accepted PBC request: ${req.title}`);
                              notify(`Marked "${req.title}" Accepted.`);
                            }}
                            className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Accept
                          </button>
                        )}
                        {req.status === 'Submitted' && (
                          <button
                            type="button"
                            onClick={() => {
                              updateReq((r) => ({ ...r, status: 'Returned' }), `Returned PBC request: ${req.title}`);
                              notify(`Returned "${req.title}" to auditee.`);
                            }}
                            className="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Return
                          </button>
                        )}
                        {req.status !== 'Not applicable' && req.status !== 'Accepted' && (
                          <button
                            type="button"
                            onClick={() =>
                              updateReq((r) => ({ ...r, status: 'Not applicable' }), `Marked PBC N/A: ${req.title}`)
                            }
                            className="px-2.5 py-1 bg-white/75 dark:bg-white/10 border border-slate-300/80 dark:border-purple-300/20 rounded font-semibold text-slate-700 dark:text-purple-200 cursor-pointer whitespace-nowrap"
                          >
                            Mark N/A
                          </button>
                        )}
                      </div>
                    </div>

                    {req.fileIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {req.fileIds.map((fid) => {
                          const fl = eng.files.find((f) => f.id === fid || f.name === fid);
                          return (
                            <span
                              key={fid}
                              className="px-2 py-0.5 rounded bg-purple-100/50 dark:bg-white/10 text-slate-700 dark:text-purple-200 font-mono-tabular"
                            >
                              {fl ? `${fl.name} (${fl.size})` : fid}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {req.messages.length > 0 && (
                      <div className="space-y-1 bg-white/55 dark:bg-white/[0.04] p-2.5 rounded border border-slate-200/80 dark:border-purple-300/15">
                        {req.messages.map((m) => (
                          <div key={m.id} className="text-[11.5px] text-slate-700 dark:text-purple-200">
                            <strong className="text-slate-900 dark:text-purple-50">{m.by}</strong>{' '}
                            <span className="text-slate-400">({m.role} · {m.at}):</span> {m.text}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={msgVal}
                        onChange={(e) => setPbcMsgDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))}
                        placeholder="Add follow-up message or auditee response..."
                        className="flex-1 min-w-[200px] px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/80 dark:bg-[#24193E]/80"
                      />
                      <input
                        type="text"
                        value={fileVal}
                        onChange={(e) => setPbcFileDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))}
                        placeholder="Optional filename (e.g. Policy.pdf)"
                        className="w-48 px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/80 dark:bg-[#24193E]/80"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const cleanMsg = sanitizeText(msgVal, 400);
                          const cleanFile = sanitizeText(fileVal, 120);
                          if (!cleanMsg && !cleanFile) return;
                          const nowStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                          let newFileObj: AuditFile | null = null;
                          if (cleanFile) {
                            const check = validateFileUpload(cleanFile, 240);
                            if (!check.valid) {
                              setSecurityBanner(check.error || 'Invalid file name.');
                              return;
                            }
                            newFileObj = {
                              id: `af-${Date.now().toString(36)}`,
                              name: check.sanitizedName,
                              folder: 'Working paper evidence',
                              size: '240 KB',
                              uploadedBy: currentUser.name,
                              uploadedAt: nowStr,
                            };
                          }
                          const nextList = (eng.documentRequests ?? []).map((item) => {
                            if (item.id !== req.id) return item;
                            return {
                              ...item,
                              status: newFileObj ? ('Submitted' as const) : item.status,
                              fileIds: newFileObj ? [...item.fileIds, newFileObj.id] : item.fileIds,
                              messages: cleanMsg
                                ? [
                                    ...item.messages,
                                    {
                                      id: `drm-${Date.now()}`,
                                      at: nowStr,
                                      by: currentUser.name,
                                      role: currentUser.headerSubtitle || currentUser.roleTitle,
                                      text: cleanMsg,
                                    },
                                  ]
                                : item.messages,
                            };
                          });
                          saveEngagementPatch(
                            {
                              documentRequests: nextList,
                              files: newFileObj ? [newFileObj, ...eng.files] : eng.files,
                            },
                            `Updated PBC request "${req.title}"`
                          );
                          setPbcMsgDrafts((prev) => ({ ...prev, [req.id]: '' }));
                          setPbcFileDrafts((prev) => ({ ...prev, [req.id]: '' }));
                        }}
                        className="px-3 py-1.5 bg-[#5A626A] hover:bg-slate-700 text-white font-semibold rounded cursor-pointer whitespace-nowrap"
                      >
                        Post response
                      </button>
                    </div>
                  </div>
                );
              })}

              {(eng.documentRequests ?? []).length === 0 && (
                <div className="py-5 text-center text-slate-500 dark:text-purple-300/75">
                  No PBC document requests yet. Send the Pre-fieldwork DRL from the Cockpit or add a request below.
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200/85 dark:border-purple-300/15 flex flex-wrap items-center gap-2 text-xs">
              <input
                type="text"
                value={pbcNewTitle}
                onChange={(e) => setPbcNewTitle(e.target.value)}
                placeholder="New PBC document request title..."
                className="flex-1 min-w-[220px] px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/80 dark:bg-[#24193E]/80"
              />
              <input
                type="date"
                aria-label="PBC due date"
                value={pbcNewDue}
                onChange={(e) => setPbcNewDue(e.target.value)}
                className="w-40 px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/80 dark:bg-[#24193E]/80"
              />
              <button
                type="button"
                onClick={() => {
                  const cleanTitle = sanitizeText(pbcNewTitle, 200);
                  if (!cleanTitle) return;
                  const newReq: EngagementDocumentRequest = {
                    id: `req-${eng.id}-${Date.now().toString(36)}`,
                    title: cleanTitle,
                    source: 'Ad-hoc fieldwork request',
                    requestedAt: formatDateForDisplay(new Date().toISOString().slice(0, 10)),
                    requestedBy: currentUser.name,
                    dueDate: pbcNewDue ? formatDateForDisplay(pbcNewDue) : eng.endDate,
                    status: 'Requested',
                    fileIds: [],
                    messages: [],
                  };
                  saveEngagementPatch(
                    { documentRequests: [...(eng.documentRequests ?? []), newReq] },
                    `Added PBC request: ${cleanTitle}`
                  );
                  setPbcNewTitle('');
                  setPbcNewDue('');
                  notify('PBC document request added and visible in Auditee My Audits portal.');
                }}
                className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold rounded-md cursor-pointer whitespace-nowrap"
              >
                + Add PBC request
              </button>
            </div>
          </div>

          {/* Card 3: Shared Working Notes Thread */}
          {eng.workingNotes.some((w) => w.shared) && (
            <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-3 text-xs">
              <h3 className="text-[16px] font-bold text-slate-900 dark:text-purple-50">
                Shared Working Notes &amp; Auditee Discussion
              </h3>
              <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
                {eng.workingNotes
                  .filter((w) => w.shared)
                  .map((wn) => {
                    const replyDraft = sharedReplyDrafts[wn.id] ?? '';
                    const visibleComments = (wn.comments ?? []).filter(
                      (c) => c.visibility !== 'Internal'
                    );
                    return (
                      <div key={wn.id} className="py-3 space-y-2">
                        <div className="font-bold text-slate-900 dark:text-purple-50">
                          <span className="font-mono-tabular">{wn.ref}</span> · {wn.title}
                        </div>
                        <div className="text-slate-600 dark:text-purple-200/80">
                          {wn.observations || wn.conclusion}
                        </div>
                        {visibleComments.length > 0 && (
                          <div className="space-y-1 bg-white/55 dark:bg-white/[0.04] p-2.5 rounded border border-slate-200/80 dark:border-purple-300/15">
                            {visibleComments.map((c) => (
                              <div key={c.id}>
                                <strong className="text-slate-900 dark:text-purple-50">{c.by}</strong>{' '}
                                <span className="text-slate-400">({c.at}):</span> {c.text}
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={replyDraft}
                            onChange={(e) =>
                              setSharedReplyDrafts((prev) => ({ ...prev, [wn.id]: e.target.value }))
                            }
                            placeholder="Post shared reply to auditee..."
                            className="flex-1 px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/80 dark:bg-[#24193E]/80"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const clean = sanitizeText(replyDraft, 400);
                              if (!clean) return;
                              const nowStr = new Date().toLocaleDateString('en-GB', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              });
                              persistWorkingNote({
                                ...wn,
                                comments: [
                                  ...(wn.comments ?? []),
                                  {
                                    id: `wnc-${Date.now()}`,
                                    at: nowStr,
                                    by: currentUser.name,
                                    role: currentUser.headerSubtitle || currentUser.roleTitle,
                                    text: clean,
                                    visibility: 'Shared with auditee',
                                  },
                                ],
                              });
                              setSharedReplyDrafts((prev) => ({ ...prev, [wn.id]: '' }));
                            }}
                            className="px-3 py-1.5 bg-[#492785] text-white font-semibold rounded cursor-pointer whitespace-nowrap"
                          >
                            Reply
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 6: FILES */}
      {activeSubTab === 'files' && (
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-[18px] font-bold text-slate-900 dark:text-purple-50">
                Controlled Workpaper Document Library ({eng.files.length} files · 2 folders in use)
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Stored in SharePoint Document Library <code className="bg-purple-100/55 dark:bg-white/[0.08] px-1 py-0.5 rounded">EngagementWorkpapers/{eng.ref}</code> with OWASP file-extension allowlisting.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {['All folders', 'Working papers', 'Final report', 'Working paper evidence', 'Planning & memos'].map(
                (fld) => (
                  <button
                    key={fld}
                    type="button"
                    onClick={() => setFolderFilter(fld)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer ${
                      folderFilter === fld
                        ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                        : 'bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-slate-700 dark:text-purple-200 border-slate-300/90 dark:border-purple-300/25 hover:bg-purple-50/70 dark:hover:bg-white/10'
                    }`}
                  >
                    {fld}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-xs border-t border-slate-200/85 dark:border-purple-300/15">
            {filteredFiles.map((fl) => (
              <div key={fl.id} className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="font-bold text-slate-900 dark:text-purple-50 text-[13px]">{fl.name}</div>
                  <div className="text-slate-500 dark:text-purple-300/75 mt-0.5">
                    Folder: <strong className="text-slate-700 dark:text-purple-200">{fl.folder}</strong> · Size:{' '}
                    <span className="font-mono-tabular">{fl.size}</span> · Uploaded by{' '}
                    <strong className="text-slate-700 dark:text-purple-200">{fl.uploadedBy}</strong> ({fl.uploadedAt})
                  </div>
                </div>
                <span className="px-2.5 py-1 bg-[#DCEFE2] text-[#1E6339] rounded-full font-semibold">
                  SHA-256 Verified
                </span>
              </div>
            ))}
          </div>

          {/* Upload File Form */}
          <form
            onSubmit={handleUploadNewFile}
            className="pt-4 border-t border-slate-200/85 dark:border-purple-300/15 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end text-xs"
          >
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Upload Workpaper / Report Artifact (.pdf, .docx, .xlsx, .csv, .png, .txt)
              </label>
              <input
                type="text"
                value={uploadFileName}
                onChange={(e) => setUploadFileName(e.target.value)}
                placeholder="e.g. WN-002_OTP_RateLimit_Test_Evidence.pdf"
                className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Target Folder
              </label>
              <select
                value={uploadFolder}
                onChange={(e) => setUploadFolder(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl"
              >
                <option value="Working papers">Working papers</option>
                <option value="Working paper evidence">Working paper evidence</option>
                <option value="Final report">Final report</option>
                <option value="Planning & memos">Planning &amp; memos</option>
                <option value="Remediation evidence">Remediation evidence</option>
              </select>
            </div>
            <div>
              <button
                type="submit"
                className="w-full px-4 py-2 bg-[#5A626A] hover:bg-slate-700 text-white font-semibold rounded-md cursor-pointer"
              >
                Upload file
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SUB-TAB 7: REPORT (Stage 03 Findings & Report + 3-Step Approval Workflow) */}
      {activeSubTab === 'report' && (
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="font-mono-tabular text-xs font-semibold text-slate-500 dark:text-purple-300/75 uppercase">
                {eng.reportRef} · STAGE 03 FINDINGS &amp; REPORT
              </div>
              <h3 className="text-[19px] font-bold text-slate-900 dark:text-purple-50 mt-0.5">
                Final Audit Report, Annex &amp; Sign-Off Approvals
              </h3>
            </div>
            <span className="px-3 py-1 rounded-full bg-[#DCEFE2] text-[#1E6339] text-xs font-semibold">
              Status: {eng.reportStatus}
            </span>
          </div>

          {/* 3-Step Approval Workflow Stepper */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              {
                step: '01',
                title: 'Drafted & Submitted by AIC',
                actor: eng.lead,
                done: true,
              },
              {
                step: '02',
                title: 'Engagement Lead Approval',
                actor: eng.lead,
                done:
                  eng.reportStatus === 'Approved by Lead' ||
                  eng.reportStatus === 'Approved by CAE',
              },
              {
                step: '03',
                title: 'Final CAE Approval & Issuance',
                actor: eng.headReviewer,
                done: eng.reportStatus === 'Approved by CAE',
              },
            ].map((st) => (
              <div
                key={st.step}
                className={`p-3.5 rounded-lg border text-xs ${
                  st.done
                    ? 'bg-[#F3F0F9] border-[#542D84]/40'
                    : 'bg-white/55 dark:bg-white/[0.04] border-slate-200/85 dark:border-purple-300/15'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular font-bold text-[#542D84] dark:text-purple-300">
                    APPROVAL GATE {st.step}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                      st.done
                        ? 'bg-[#DCEFE2] text-[#1E6339]'
                        : 'bg-slate-200 text-slate-700 dark:text-purple-200'
                    }`}
                  >
                    {st.done ? 'Signed off ✓' : 'Pending'}
                  </span>
                </div>
                <div className="font-bold text-slate-900 dark:text-purple-50 mt-1">{st.title}</div>
                <div className="text-slate-500 dark:text-purple-300/75 mt-0.5">Signatory: {st.actor}</div>
              </div>
            ))}
          </div>

          {/* Executive Summary & Audit Opinion */}
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="font-bold text-slate-900 dark:text-purple-50">
                Executive Summary &amp; Overall Audit Opinion
              </label>
              <div className="flex items-center gap-2">
                <span className="text-slate-600 dark:text-purple-200/80">Overall Rating:</span>
                <select
                  aria-label="Overall audit opinion"
                  value={eng.reportRating ?? reportRatings[0] ?? ''}
                  onChange={(e) => onUpdateReport?.(
                    eng.id,
                    eng.reportStatus,
                    sanitizeMultiline(execSummaryDraft || eng.executiveSummary, 1500),
                    e.target.value
                  )}
                  className="px-2.5 py-1 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl font-semibold text-slate-900 dark:text-purple-50"
                >
                  {[...new Set([...reportRatings, ...(eng.reportRating ? [eng.reportRating] : [])])].map((rating) => (
                    <option key={rating} value={rating}>{rating}</option>
                  ))}
                </select>
              </div>
            </div>

            <textarea
              rows={3}
              value={execSummaryDraft || eng.executiveSummary}
              onChange={(e) => setExecSummaryDraft(e.target.value)}
              className="w-full p-3 bg-white/55 dark:bg-white/[0.04] rounded-md border border-slate-300/90 dark:border-purple-300/25 text-xs text-slate-800 dark:text-purple-100 leading-relaxed"
            />

            <div className="flex flex-wrap items-center gap-2">
              {(() => {
                const validateReportFindingsGate = (): { ok: boolean; includedIds: string[] } => {
                  const map = eng.reportWorkflow?.includedFindings ?? {};
                  const includedIds: string[] = [];
                  for (const f of eng.findings) {
                    const entry = map[f.id] ?? { included: true };
                    if (entry.included) {
                      const linkedWn = eng.workingNotes.find((w) => w.ref === f.linkedNoteRef);
                      if (linkedWn && linkedWn.status !== 'Cleared') {
                        setSecurityBanner(
                          `Workpaper Gate: ${f.ref} is linked to ${linkedWn.ref} (${linkedWn.status}). All workpapers for included findings must be Cleared before submission or approval.`
                        );
                        return { ok: false, includedIds: [] };
                      }
                      includedIds.push(f.id);
                    } else {
                      const reason = (exclusionDrafts[f.id] ?? entry.exclusionReason ?? '').trim();
                      if (!reason) {
                        setSecurityBanner(
                          `Exclusion Rationale Required: Provide a justification for excluding ${f.ref} from the report.`
                        );
                        return { ok: false, includedIds: [] };
                      }
                    }
                  }
                  return { ok: true, includedIds };
                };

                return (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setSecurityBanner(null);
                        const gate = validateReportFindingsGate();
                        if (!gate.ok) return;
                        onUpdateReport?.(
                          eng.id,
                          'Submitted to Lead',
                          sanitizeMultiline(execSummaryDraft || eng.executiveSummary, 1500),
                          eng.reportRating ?? reportRatings[0]
                        );
                        notify(`${eng.reportRef} saved and submitted to Engagement Lead.`);
                      }}
                      className="px-3.5 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 border border-slate-300/90 dark:border-purple-300/25 rounded font-semibold text-slate-800 dark:text-purple-100 cursor-pointer whitespace-nowrap"
                    >
                      Submit to engagement lead
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSecurityBanner(null);
                        const gate = validateReportFindingsGate();
                        if (!gate.ok) return;
                        onUpdateReport?.(
                          eng.id,
                          'Approved by Lead',
                          sanitizeMultiline(execSummaryDraft || eng.executiveSummary, 1500),
                          eng.reportRating ?? reportRatings[0]
                        );
                        notify(`${eng.reportRef} approved by Engagement Lead (${eng.lead}).`);
                      }}
                      className="px-3.5 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 border border-slate-300/90 dark:border-purple-300/25 rounded font-semibold text-slate-800 dark:text-purple-100 cursor-pointer whitespace-nowrap"
                    >
                      Approve as engagement lead
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSecurityBanner(null);
                        onUpdateReport?.(
                          eng.id,
                          eng.reportStatus === 'Approved by Lead' ? 'Returned by CAE' : 'Returned by lead',
                          sanitizeMultiline(execSummaryDraft || eng.executiveSummary, 1500),
                          eng.reportRating ?? reportRatings[0]
                        );
                        notify(`${eng.reportRef} returned for revisions.`);
                      }}
                      className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Return report
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSecurityBanner(null);
                        if (accessActive && !currentUser.canApproveCAE) {
                          setSecurityBanner(
                            'Segregation of Duties: Only Chief Audit Executive can grant final CAE report approval.'
                          );
                          return;
                        }
                        const gate = validateReportFindingsGate();
                        if (!gate.ok) return;
                        const nowStr = formatDateForDisplay(new Date().toISOString().slice(0, 10));
                        const hasFinalFile = eng.files.some(
                          (f) => f.folder === 'Final report' && f.name.includes(eng.reportRef)
                        );
                        const finalReportFile: AuditFile | null = hasFinalFile
                          ? null
                          : {
                              id: `af-rpt-${Date.now().toString(36)}`,
                              name: `${eng.reportRef}_Final_Issued_Report.pdf`,
                              folder: 'Final report',
                              size: '1,180 KB',
                              uploadedBy: currentUser.name,
                              uploadedAt: nowStr,
                            };
                        const updatedMilestones = (eng.workflowMilestones ?? []).map((m) =>
                          m.key === 'draft' || m.key === 'final' ? { ...m, done: true, doneAt: nowStr } : m
                        );
                        const updatedEng = saveEngagementPatch(
                          {
                            reportStatus: 'Approved by CAE',
                            executiveSummary: sanitizeMultiline(execSummaryDraft || eng.executiveSummary, 1500),
                            reportRating: eng.reportRating ?? reportRatings[0],
                            workflowMilestones: updatedMilestones,
                            files: finalReportFile ? [finalReportFile, ...eng.files] : eng.files,
                            reportWorkflow: {
                              ...(eng.reportWorkflow ?? { includedFindings: {} }),
                              caeApprovedAt: nowStr,
                              caeApprovedBy: currentUser.name,
                              issuedFileId: finalReportFile?.id ?? eng.reportWorkflow?.issuedFileId,
                            },
                          },
                          `${eng.reportRef} approved by CAE & released to Issues Register`,
                          `${gate.includedIds.length} finding(s) included in final report`
                        );
                        onReleaseIssuesFromReport?.(updatedEng, gate.includedIds);
                        notify(
                          `${eng.reportRef} Final Audit Report approved by CAE (${currentUser.name}) & findings released to Issues.`
                        );
                      }}
                      className="px-4 py-1.5 bg-[#542D84] hover:bg-[#412268] text-white rounded font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Approve final report (CAE)
                    </button>
                  </>
                );
              })()}
            </div>
          </div>

          {/* Annex A Table with Finding Inclusion & Rationale */}
          <div className="pt-3 border-t border-slate-200/85 dark:border-purple-300/15">
            <h4 className="text-xs font-bold text-slate-900 dark:text-purple-50 uppercase tracking-wider">
              Annex A — Report Findings Scope &amp; Management Action Plans ({eng.findings.length})
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-0.5">
              Select which findings to include in the Final Report. Excluded findings require an explanation; included findings require Cleared workpapers.
            </p>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-slate-500 dark:text-purple-300/75">
                    <th className="py-2 pr-3">INCLUDE</th>
                    <th className="py-2 px-3">REF</th>
                    <th className="py-2 px-3">OBSERVATION</th>
                    <th className="py-2 px-3">WORKPAPER</th>
                    <th className="py-2 px-3">OWNER &amp; TARGET</th>
                    <th className="py-2 pl-3">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
                  {eng.findings.map((f) => {
                    const wfMap = eng.reportWorkflow?.includedFindings ?? {};
                    const entry = wfMap[f.id] ?? { included: true };
                    const linkedWn = eng.workingNotes.find((w) => w.ref === f.linkedNoteRef);
                    const exclVal = exclusionDrafts[f.id] ?? entry.exclusionReason ?? '';
                    return (
                      <tr key={f.id}>
                        <td className="py-2.5 pr-3 align-top">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={entry.included}
                              onChange={(e) => {
                                const nextIncluded = e.target.checked;
                                saveEngagementPatch({
                                  reportWorkflow: {
                                    ...(eng.reportWorkflow ?? { includedFindings: {} }),
                                    includedFindings: {
                                      ...wfMap,
                                      [f.id]: {
                                        included: nextIncluded,
                                        exclusionReason: nextIncluded ? undefined : exclVal,
                                      },
                                    },
                                  },
                                });
                              }}
                              className="rounded border-slate-300 text-[#492785]"
                            />
                            <span>{entry.included ? 'Yes' : 'Excluded'}</span>
                          </label>
                        </td>
                        <td className="py-2.5 px-3 font-mono-tabular font-semibold align-top">
                          {f.ref}
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          <div className="font-medium text-slate-900 dark:text-purple-50">{f.title}</div>
                          <div className="text-[11px] text-slate-500">{f.severity}</div>
                          {!entry.included && (
                            <input
                              type="text"
                              value={exclVal}
                              onChange={(e) =>
                                setExclusionDrafts((prev) => ({ ...prev, [f.id]: e.target.value }))
                              }
                              onBlur={() => {
                                saveEngagementPatch({
                                  reportWorkflow: {
                                    ...(eng.reportWorkflow ?? { includedFindings: {} }),
                                    includedFindings: {
                                      ...wfMap,
                                      [f.id]: { included: false, exclusionReason: exclVal },
                                    },
                                  },
                                });
                              }}
                              placeholder="Required exclusion rationale..."
                              className="mt-1.5 w-full px-2 py-1 border border-amber-300 rounded bg-amber-50/70 text-[11px] text-slate-900"
                            />
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          {linkedWn ? (
                            <span
                              className={`px-2 py-0.5 rounded font-semibold ${
                                linkedWn.status === 'Cleared'
                                  ? 'bg-[#DCEFE2] text-[#1E6339]'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {linkedWn.ref}: {linkedWn.status}
                            </span>
                          ) : (
                            <span className="text-slate-400">{f.linkedNoteRef || '—'}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-purple-200/80 align-top">
                          {f.owner} · {f.targetDate}
                        </td>
                        <td className="py-2.5 pl-3 font-semibold text-[#492785] dark:text-purple-300 align-top">
                          {f.status}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Custom Report Annexes (FW-09) */}
          <div className="pt-3 border-t border-slate-200/85 dark:border-purple-300/15 space-y-3 text-xs">
            <h4 className="font-bold text-slate-900 dark:text-purple-50 uppercase tracking-wider">
              Additional Report Annexes ({(eng.reportWorkflow?.customAnnexes ?? []).length})
            </h4>
            {(eng.reportWorkflow?.customAnnexes ?? []).length > 0 && (
              <div className="space-y-2">
                {(eng.reportWorkflow?.customAnnexes ?? []).map((annex) => (
                  <div key={annex.id} className="p-3 rounded-md border border-slate-200/80 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] flex items-start justify-between gap-3">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-purple-50">
                        <span className="font-mono-tabular text-[#492785] dark:text-purple-300 mr-1.5">{annex.label}:</span>
                        {annex.title}
                      </div>
                      <p className="text-slate-600 dark:text-purple-200 mt-1">{annex.content}</p>
                      {annex.fileName && (
                        <div className="text-[11px] font-mono-tabular text-[#492785] dark:text-purple-300 mt-1">
                          Attached artifact: {annex.fileName}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextAnnexes = (eng.reportWorkflow?.customAnnexes ?? []).filter((a) => a.id !== annex.id);
                        saveEngagementPatch({
                          reportWorkflow: {
                            ...(eng.reportWorkflow ?? { includedFindings: {} }),
                            customAnnexes: nextAnnexes,
                          },
                        }, `Removed ${annex.label} (${annex.title})`);
                      }}
                      className="text-rose-600 font-semibold cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-white/50 dark:bg-white/[0.02] p-3 rounded border border-slate-200/75 dark:border-purple-300/15">
              <div className="sm:col-span-3">
                <label className="block font-semibold mb-1">Annex Title</label>
                <input
                  type="text"
                  value={newAnnexTitle}
                  onChange={(e) => setNewAnnexTitle(e.target.value)}
                  placeholder="e.g. Sampling Methodology"
                  className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                />
              </div>
              <div className="sm:col-span-5">
                <label className="block font-semibold mb-1">Content / Scope Notes</label>
                <input
                  type="text"
                  value={newAnnexContent}
                  onChange={(e) => setNewAnnexContent(e.target.value)}
                  placeholder="Narrative or supporting schedule summary..."
                  className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">File Ref (optional)</label>
                <input
                  type="text"
                  value={newAnnexFileName}
                  onChange={(e) => setNewAnnexFileName(e.target.value)}
                  placeholder="Schedule_B.xlsx"
                  className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="button"
                  disabled={!newAnnexTitle.trim() || !newAnnexContent.trim()}
                  onClick={() => {
                    const existing = eng.reportWorkflow?.customAnnexes ?? [];
                    const letter = String.fromCharCode(66 + existing.length);
                    const nextAnnex: ReportAnnex = {
                      id: `annex-${Date.now()}`,
                      label: `Annex ${letter}`,
                      title: sanitizeText(newAnnexTitle, 120),
                      content: sanitizeMultiline(newAnnexContent, 1000),
                      fileName: sanitizeText(newAnnexFileName, 120) || undefined,
                      createdAt: formatDateForDisplay(new Date().toISOString().slice(0, 10)),
                      createdBy: currentUser.name,
                    };
                    saveEngagementPatch({
                      reportWorkflow: {
                        ...(eng.reportWorkflow ?? { includedFindings: {} }),
                        customAnnexes: [...existing, nextAnnex],
                      },
                    }, `Added ${nextAnnex.label}: ${nextAnnex.title}`);
                    setNewAnnexTitle('');
                    setNewAnnexContent('');
                    setNewAnnexFileName('');
                    notify(`${nextAnnex.label} added to report.`);
                  }}
                  className="w-full px-3 py-1.5 bg-[#492785] text-white font-semibold rounded cursor-pointer disabled:opacity-50"
                >
                  + Add Annex
                </button>
              </div>
            </div>
          </div>

          {/* Inline Report Section Comments (FW-08) */}
          <div className="pt-3 border-t border-slate-200/85 dark:border-purple-300/15 space-y-3 text-xs">
            <h4 className="font-bold text-slate-900 dark:text-purple-50 uppercase tracking-wider">
              Inline Report Section Review Comments ({(eng.reportWorkflow?.sectionComments ?? []).length})
            </h4>
            {(eng.reportWorkflow?.sectionComments ?? []).length > 0 && (
              <div className="space-y-1.5">
                {(eng.reportWorkflow?.sectionComments ?? []).map((sc) => (
                  <div key={sc.id} className={`p-2.5 rounded border flex flex-wrap items-start justify-between gap-2 ${sc.resolved ? 'bg-emerald-50/60 dark:bg-emerald-500/10 border-emerald-200/80' : 'bg-white/65 dark:bg-white/[0.03] border-slate-200/80 dark:border-purple-300/15'}`}>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-purple-100/70 dark:bg-purple-500/20 text-[#492785] dark:text-purple-200 font-semibold text-[10.5px]">
                          {sc.sectionLabel}
                        </span>
                        <strong className="text-slate-900 dark:text-purple-50">{sc.by}</strong>
                        <span className="text-slate-400">({sc.at})</span>
                        {sc.resolved && <span className="text-emerald-700 font-semibold">Resolved</span>}
                      </div>
                      <p className="mt-1 text-slate-700 dark:text-purple-100">{sc.text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextList = (eng.reportWorkflow?.sectionComments ?? []).map((item) =>
                          item.id === sc.id ? { ...item, resolved: !item.resolved } : item
                        );
                        saveEngagementPatch({
                          reportWorkflow: {
                            ...(eng.reportWorkflow ?? { includedFindings: {} }),
                            sectionComments: nextList,
                          },
                        });
                      }}
                      className="px-2 py-0.5 border border-slate-300/90 dark:border-purple-300/25 rounded text-[11px] font-semibold cursor-pointer"
                    >
                      {sc.resolved ? 'Reopen' : 'Resolve'}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                aria-label="Report section"
                value={reportCommentSectionKey}
                onChange={(e) => setReportCommentSectionKey(e.target.value)}
                className="sm:w-56 px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
              >
                <option value="exec-summary">Executive Summary & Opinion</option>
                <option value="annex-a">Annex A — Findings Scope</option>
                {(eng.reportWorkflow?.customAnnexes ?? []).map((a) => (
                  <option key={a.id} value={a.id}>{a.label}: {a.title}</option>
                ))}
              </select>
              <input
                type="text"
                value={reportCommentText}
                onChange={(e) => setReportCommentText(e.target.value)}
                placeholder="Add inline comment on this report section..."
                className="flex-1 px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
              />
              <button
                type="button"
                disabled={!reportCommentText.trim()}
                onClick={() => {
                  const sectionMap: Record<string, string> = {
                    'exec-summary': 'Executive Summary & Opinion',
                    'annex-a': 'Annex A — Findings Scope',
                  };
                  (eng.reportWorkflow?.customAnnexes ?? []).forEach((a) => {
                    sectionMap[a.id] = `${a.label}: ${a.title}`;
                  });
                  const newComment: ReportSectionComment = {
                    id: `rsc-${Date.now()}`,
                    sectionKey: reportCommentSectionKey,
                    sectionLabel: sectionMap[reportCommentSectionKey] || reportCommentSectionKey,
                    by: currentUser.name,
                    role: currentUser.roleTitle,
                    at: formatDateForDisplay(new Date().toISOString().slice(0, 10)),
                    text: sanitizeMultiline(reportCommentText, 600),
                    resolved: false,
                  };
                  saveEngagementPatch({
                    reportWorkflow: {
                      ...(eng.reportWorkflow ?? { includedFindings: {} }),
                      sectionComments: [...(eng.reportWorkflow?.sectionComments ?? []), newComment],
                    },
                  }, `Commented on report section ${newComment.sectionLabel}`);
                  setReportCommentText('');
                }}
                className="px-3 py-1.5 bg-[#492785] text-white font-semibold rounded cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                Add section comment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 8: AUDIT TRAIL */}
      {activeSubTab === 'audit-trail' && (
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-[18px] font-bold text-slate-900 dark:text-purple-50">
                Immutable Engagement Audit Trail ({eng.activityLog.length} events)
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Append-only cryptographic log of all saves, supervisory reviews, report approvals, and file uploads (OWASP A09 Security Logging).
              </p>
            </div>
            <input
              type="text"
              value={trailSearch}
              onChange={(e) => setTrailSearch(e.target.value)}
              placeholder="Filter by user or action..."
              className="px-3 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs"
            />
          </div>

          <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10 border-t border-slate-200/85 dark:border-purple-300/15">
            {filteredTrail.map((log, idx) => (
              <div key={`${log.id}-${idx}`} className="py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-mono-tabular text-slate-500 dark:text-purple-300/75">
                    {log.timestamp} · <strong className="text-slate-700 dark:text-purple-200">{log.actor}</strong>
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-purple-50 mt-0.5">
                    {log.action}
                  </div>
                  {log.detail && (
                    <div className="text-xs text-slate-600 dark:text-purple-200/80 mt-0.5">{log.detail}</div>
                  )}
                </div>
                <span className="px-2 py-0.5 bg-purple-100/55 dark:bg-white/[0.08] rounded text-[10.5px] font-mono-tabular text-slate-500 dark:text-purple-300/75 shrink-0">
                  APPEND-ONLY
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Open Working Note for Review, Versioning & Comments */}
      {selectedNoteModal && (
        <ModalPortal>
        <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 z-[70]">
          <div className="bg-white/95 dark:bg-[#1B1330]/95 backdrop-blur-2xl rounded-xl border border-white/80 dark:border-purple-300/20 shadow-2xl max-w-2xl w-full p-5 space-y-3.5 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="font-mono-tabular font-bold text-slate-500 dark:text-purple-300/75">
                  {selectedNoteModal.ref} · {selectedNoteModal.controlArea}
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-purple-50 mt-0.5">
                  {selectedNoteModal.title}
                </h3>
                <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-0.5">
                  Prepared by {selectedNoteModal.author} · Updated {selectedNoteModal.updatedAt}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {selectedNoteModal.shared && (
                  <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 font-semibold">
                    Shared
                  </span>
                )}
                <span className="px-2.5 py-0.5 rounded-full bg-purple-100/55 dark:bg-white/[0.08] text-slate-800 dark:text-purple-100 font-semibold">
                  {selectedNoteModal.status}
                </span>
              </div>
            </div>

            {editingNoteInModal ? (
              <div className="p-3.5 bg-white/60 dark:bg-white/[0.04] rounded-md border border-slate-200/85 dark:border-purple-300/15 space-y-2.5">
                <div>
                  <label className="block font-semibold mb-1">Test Objective</label>
                  <input
                    type="text"
                    value={editNoteObjective}
                    onChange={(e) => setEditNoteObjective(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold mb-1">Scope</label>
                    <input
                      type="text"
                      value={editNoteScope}
                      onChange={(e) => setEditNoteScope(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Sampling</label>
                    <input
                      type="text"
                      value={editNoteSampling}
                      onChange={(e) => setEditNoteSampling(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Data Source</label>
                    <input
                      type="text"
                      value={editNoteDataSource}
                      onChange={(e) => setEditNoteDataSource(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Policy / Standard Reference</label>
                    <input
                      type="text"
                      value={editNotePolicyRef}
                      onChange={(e) => setEditNotePolicyRef(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Testing Procedure</label>
                  <textarea
                    rows={2}
                    value={editNoteProc}
                    onChange={(e) => setEditNoteProc(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Observations</label>
                  <textarea
                    rows={2}
                    value={editNoteObs}
                    onChange={(e) => setEditNoteObs(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Auditee Comments</label>
                  <input
                    type="text"
                    value={editNoteAuditeeComments}
                    onChange={(e) => setEditNoteAuditeeComments(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Conclusion</label>
                  <select
                    value={editNoteConc}
                    onChange={(e) => setEditNoteConc(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                  >
                    <option value="Not concluded">Not concluded</option>
                    <option value="Satisfactory">Satisfactory</option>
                    <option value="Exception noted">Exception noted</option>
                  </select>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingNoteInModal(false)}
                    className="px-3 py-1 border border-slate-300/90 rounded font-semibold cursor-pointer"
                  >
                    Cancel edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nowStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                      const versions: WorkingNoteVersion[] = [
                        ...(selectedNoteModal.versions ?? []),
                        {
                          version: (selectedNoteModal.versions?.length ?? 0) + 1,
                          at: nowStr,
                          by: currentUser.name,
                          action: 'Revised & submitted for head review',
                          procedure: editNoteProc,
                          observations: editNoteObs,
                          conclusion: editNoteConc,
                          status: 'For head review',
                          hasException: editNoteConc === 'Exception noted',
                        },
                      ];
                      persistWorkingNote({
                        ...selectedNoteModal,
                        testObjective: sanitizeMultiline(editNoteObjective, 600) || undefined,
                        scope: sanitizeMultiline(editNoteScope, 600) || undefined,
                        sampling: sanitizeText(editNoteSampling, 300) || undefined,
                        dataSource: sanitizeText(editNoteDataSource, 300) || undefined,
                        policyReference: sanitizeText(editNotePolicyRef, 300) || undefined,
                        auditeeComments: sanitizeMultiline(editNoteAuditeeComments, 800) || undefined,
                        testingProcedure: sanitizeMultiline(editNoteProc, 1000),
                        observations: sanitizeMultiline(editNoteObs, 1000),
                        conclusion: editNoteConc,
                        hasException: editNoteConc === 'Exception noted',
                        status: 'For head review',
                        updatedAt: nowStr,
                        versions,
                      });
                      setEditingNoteInModal(false);
                      notify(`${selectedNoteModal.ref} revised & submitted for head review.`);
                    }}
                    className="px-3 py-1 bg-[#492785] text-white rounded font-semibold cursor-pointer"
                  >
                    Save &amp; submit to head review
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-3 bg-white/55 dark:bg-white/[0.04] rounded border border-slate-200/85 dark:border-purple-300/15 space-y-2">
                {(selectedNoteModal.testObjective || selectedNoteModal.scope || selectedNoteModal.sampling || selectedNoteModal.dataSource || selectedNoteModal.policyReference) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pb-2 border-b border-slate-200/75 dark:border-purple-300/15 text-[11px]">
                    {selectedNoteModal.testObjective && <div><strong>Objective:</strong> {selectedNoteModal.testObjective}</div>}
                    {selectedNoteModal.scope && <div><strong>Scope:</strong> {selectedNoteModal.scope}</div>}
                    {selectedNoteModal.sampling && <div><strong>Sampling:</strong> {selectedNoteModal.sampling}</div>}
                    {selectedNoteModal.dataSource && <div><strong>Data Source:</strong> {selectedNoteModal.dataSource}</div>}
                    {selectedNoteModal.policyReference && <div><strong>Policy Reference:</strong> {selectedNoteModal.policyReference}</div>}
                    {selectedNoteModal.auditeeComments && <div><strong>Auditee Comments:</strong> {selectedNoteModal.auditeeComments}</div>}
                  </div>
                )}
                <div>
                  <strong className="text-slate-900 dark:text-purple-50">Testing Procedure:</strong>
                  <p className="text-slate-700 dark:text-purple-200 mt-0.5">
                    {selectedNoteModal.testingProcedure}
                  </p>
                </div>
                {selectedNoteModal.observations && (
                  <div>
                    <strong className="text-slate-900 dark:text-purple-50">Observations:</strong>
                    <p className="text-slate-700 dark:text-purple-200 mt-0.5">
                      {selectedNoteModal.observations}
                    </p>
                  </div>
                )}
                <div>
                  <strong className="text-slate-900 dark:text-purple-50">Audit Conclusion:</strong>
                  <p className="text-slate-700 dark:text-purple-200 mt-0.5">{selectedNoteModal.conclusion}</p>
                </div>
                {(selectedNoteModal.status === 'Draft' || selectedNoteModal.status.startsWith('Returned')) && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditNoteObjective(selectedNoteModal.testObjective || '');
                        setEditNoteScope(selectedNoteModal.scope || '');
                        setEditNoteSampling(selectedNoteModal.sampling || '');
                        setEditNoteDataSource(selectedNoteModal.dataSource || '');
                        setEditNotePolicyRef(selectedNoteModal.policyReference || '');
                        setEditNoteAuditeeComments(selectedNoteModal.auditeeComments || '');
                        setEditNoteProc(selectedNoteModal.testingProcedure);
                        setEditNoteObs(selectedNoteModal.observations || '');
                        setEditNoteConc(selectedNoteModal.conclusion || 'Not concluded');
                        setEditingNoteInModal(true);
                      }}
                      className="text-[11px] font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
                    >
                      Edit workpaper content &amp; save version →
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Supporting Attachments (FW-03 & FW-07) */}
            <div className="border border-slate-200/80 dark:border-purple-300/15 rounded-md p-2.5 bg-white/45 dark:bg-white/[0.02] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-purple-100">
                  Workpaper Attachments ({(selectedNoteModal.attachments ?? []).length}) — auto-stored in &ldquo;Working papers&rdquo;
                </span>
              </div>
              {(selectedNoteModal.attachments ?? []).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {(selectedNoteModal.attachments ?? []).map((att) => (
                    <span
                      key={att.id}
                      className="px-2 py-0.5 rounded bg-purple-100/70 dark:bg-purple-500/20 text-[#492785] dark:text-purple-200 font-mono-tabular text-[11px]"
                    >
                      {att.ref} · {att.name} ({att.size || '—'})
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <label className="px-2.5 py-1 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/85 dark:bg-[#24193E]/85 cursor-pointer font-semibold">
                  Pick file
                  <input
                    type="file"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const kb = Math.max(1, Math.round(f.size / 1024));
                      setModalAttachName(f.name);
                      setModalAttachSize(`${kb} KB`);
                    }}
                  />
                </label>
                <input
                  type="text"
                  value={modalAttachName}
                  onChange={(e) => setModalAttachName(e.target.value)}
                  placeholder="Attachment filename (e.g. Sample_Evidence.pdf)"
                  className="flex-1 px-2.5 py-1 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/85 dark:bg-[#24193E]/85"
                />
                <button
                  type="button"
                  disabled={!modalAttachName.trim()}
                  onClick={() => {
                    const check = validateFileUpload(modalAttachName.trim(), 240);
                    if (!check.valid) {
                      setSecurityBanner(`OWASP File Security Policy: ${check.error}`);
                      return;
                    }
                    const nowStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                    const existingAtt = selectedNoteModal.attachments ?? [];
                    const attRef = `${selectedNoteModal.ref}-ATT-${String(existingAtt.length + 1).padStart(2, '0')}`;
                    const fileId = createUniqueRecordId('af');
                    const newAtt: WorkingNoteAttachment = {
                      id: `att-${Date.now()}`,
                      ref: attRef,
                      fileId,
                      name: check.sanitizedName,
                      size: modalAttachSize,
                      uploadedAt: nowStr,
                      uploadedBy: currentUser.name,
                    };
                    onUploadFile?.(eng.id, {
                      id: fileId,
                      name: `${attRef} · ${check.sanitizedName}`,
                      folder: 'Working papers',
                      size: modalAttachSize,
                      uploadedBy: currentUser.name,
                      uploadedAt: nowStr,
                    });
                    persistWorkingNote(
                      { ...selectedNoteModal, attachments: [...existingAtt, newAtt] },
                      `Attached ${attRef} (${check.sanitizedName}) to ${selectedNoteModal.ref}`
                    );
                    setModalAttachName('');
                    notify(`${attRef} saved to Working papers folder.`);
                  }}
                  className="px-2.5 py-1 bg-[#492785] text-white rounded font-semibold cursor-pointer disabled:opacity-50"
                >
                  Attach
                </button>
              </div>
            </div>

            {/* Version History Toggle */}
            {(selectedNoteModal.versions?.length ?? 0) > 0 && (
              <div className="border border-slate-200/80 dark:border-purple-300/15 rounded-md p-2.5 bg-white/40 dark:bg-white/[0.02]">
                <button
                  type="button"
                  onClick={() => setShowNoteVersions((v) => !v)}
                  className="font-semibold text-[#492785] dark:text-purple-300 cursor-pointer"
                >
                  {showNoteVersions ? 'Hide' : 'Show'} Version History ({selectedNoteModal.versions!.length})
                </button>
                {showNoteVersions && (
                  <div className="mt-2 divide-y divide-slate-200/70 dark:divide-purple-300/10 max-h-36 overflow-y-auto">
                    {[...selectedNoteModal.versions!].reverse().map((ver) => (
                      <div key={ver.version} className="py-1.5 text-[11px]">
                        <div className="font-semibold text-slate-900 dark:text-purple-50">
                          v{ver.version} · {ver.action} ({ver.status}) — {ver.by} ({ver.at})
                        </div>
                        <div className="text-slate-500 dark:text-purple-300/75 truncate">
                          Conclusion: {ver.conclusion}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Enhanced Comment Thread (FW-04: reply, edit, delete, reactions) */}
            {(selectedNoteModal.comments?.length ?? 0) > 0 && (
              <div className="space-y-2 max-h-48 overflow-y-auto bg-white/50 dark:bg-white/[0.03] p-2.5 rounded border border-slate-200/80 dark:border-purple-300/15">
                <div className="font-semibold text-slate-700 dark:text-purple-200">Discussion &amp; Review Thread</div>
                {selectedNoteModal.comments!.map((c) => {
                  const isReply = Boolean(c.parentId);
                  const canModify = c.by === currentUser.name || currentUser.canApproveCAE;
                  return (
                    <div
                      key={c.id}
                      className={`text-[11px] text-slate-700 dark:text-purple-200 p-2 rounded border border-slate-200/70 dark:border-purple-300/10 bg-white/75 dark:bg-white/[0.03] ${
                        isReply ? 'ml-5' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <strong className="text-slate-900 dark:text-purple-50">{c.by}</strong>{' '}
                          <span className="text-slate-400">
                            ({c.at} · {c.visibility || 'Internal'}{c.editedAt ? ` · edited ${c.editedAt}` : ''})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setReplyingToCommentId(c.id)}
                            className="text-[#492785] dark:text-purple-300 font-semibold cursor-pointer hover:underline"
                          >
                            Reply
                          </button>
                          {canModify && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCommentId(c.id);
                                  setEditingCommentText(c.text);
                                }}
                                className="text-slate-600 dark:text-purple-300 font-semibold cursor-pointer hover:underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextComments = (selectedNoteModal.comments ?? []).filter(
                                    (item) => item.id !== c.id && item.parentId !== c.id
                                  );
                                  persistWorkingNote({ ...selectedNoteModal, comments: nextComments });
                                }}
                                className="text-rose-600 font-semibold cursor-pointer hover:underline"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      {editingCommentId === c.id ? (
                        <div className="mt-1.5 flex gap-1.5">
                          <input
                            type="text"
                            value={editingCommentText}
                            onChange={(e) => setEditingCommentText(e.target.value)}
                            className="flex-1 px-2 py-1 border border-slate-300/90 rounded bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const clean = sanitizeMultiline(editingCommentText, 800);
                              if (!clean) return;
                              const nowStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                              const nextComments = (selectedNoteModal.comments ?? []).map((item) =>
                                item.id === c.id ? { ...item, text: clean, editedAt: nowStr } : item
                              );
                              persistWorkingNote({ ...selectedNoteModal, comments: nextComments });
                              setEditingCommentId(null);
                            }}
                            className="px-2 py-1 bg-[#492785] text-white rounded font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <div className="mt-0.5 leading-relaxed">{c.text}</div>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {['👍', '✅', '👀', '⚠️', '❓'].map((emoji) => {
                          const users = c.reactions?.[emoji] ?? [];
                          const active = users.includes(currentUser.name);
                          return (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => {
                                const nextComments = (selectedNoteModal.comments ?? []).map((item) => {
                                  if (item.id !== c.id) return item;
                                  const prevMap = item.reactions ?? {};
                                  const prevUsers = prevMap[emoji] ?? [];
                                  const nextUsers = prevUsers.includes(currentUser.name)
                                    ? prevUsers.filter((u) => u !== currentUser.name)
                                    : [...prevUsers, currentUser.name];
                                  return {
                                    ...item,
                                    reactions: { ...prevMap, [emoji]: nextUsers },
                                  };
                                });
                                persistWorkingNote({ ...selectedNoteModal, comments: nextComments });
                              }}
                              className={`px-1.5 py-0.5 rounded border text-[10.5px] cursor-pointer ${
                                active
                                  ? 'bg-purple-100 border-[#492785] text-[#492785] font-semibold'
                                  : 'bg-white/70 dark:bg-white/5 border-slate-200 dark:border-purple-300/20 text-slate-600 dark:text-purple-200'
                              }`}
                            >
                              {emoji} {users.length > 0 ? users.length : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-slate-700 dark:text-purple-200">
                  {replyingToCommentId ? 'Reply to comment' : `Comment / Review Remarks (${currentUser.name})`}
                </label>
                <div className="flex items-center gap-2">
                  {replyingToCommentId && (
                    <button
                      type="button"
                      onClick={() => setReplyingToCommentId(null)}
                      className="text-[11px] text-rose-600 font-semibold cursor-pointer"
                    >
                      Cancel reply
                    </button>
                  )}
                  <select
                    aria-label="Comment visibility"
                    value={noteCommentVisibility}
                    onChange={(e) => setNoteCommentVisibility(e.target.value as 'Internal' | 'Shared with auditee')}
                    className="px-2 py-0.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-[11px]"
                  >
                    <option value="Internal">Internal IA only</option>
                    <option value="Shared with auditee">Shared with auditee</option>
                  </select>
                </div>
              </div>
              <div className="flex gap-2">
                <textarea
                  rows={2}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Add supervisory review note or comment..."
                  className="flex-1 px-3 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md"
                />
                <button
                  type="button"
                  disabled={!reviewComment.trim()}
                  onClick={() => {
                    const clean = sanitizeMultiline(reviewComment, 800);
                    if (!clean) return;
                    const nowStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                    persistWorkingNote({
                      ...selectedNoteModal,
                      comments: [
                        ...(selectedNoteModal.comments ?? []),
                        {
                          id: `wnc-${Date.now()}`,
                          at: nowStr,
                          by: currentUser.name,
                          role: currentUser.headerSubtitle || currentUser.roleTitle,
                          text: clean,
                          visibility: noteCommentVisibility,
                          parentId: replyingToCommentId || undefined,
                        },
                      ],
                    });
                    setReviewComment('');
                    setReplyingToCommentId(null);
                    notify('Comment added.');
                  }}
                  className="px-3 py-1.5 bg-slate-700 hover:bg-slate-800 text-white rounded-md font-semibold cursor-pointer self-end disabled:opacity-50 whitespace-nowrap"
                >
                  Post note
                </button>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200/60 dark:border-purple-300/10">
              <button
                type="button"
                onClick={() => setSelectedNoteModal(null)}
                className="px-3.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md font-semibold text-slate-700 dark:text-purple-200 cursor-pointer"
              >
                Close
              </button>
              {(selectedNoteModal.status === 'Draft' || selectedNoteModal.status.startsWith('Returned')) && (
                <button
                  type="button"
                  onClick={() => {
                    handleReviewAction(selectedNoteModal, 'For head review', reviewComment);
                    setReviewComment('');
                    setSelectedNoteModal(null);
                  }}
                  className="px-3.5 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white rounded-md font-semibold cursor-pointer"
                >
                  Submit for head review
                </button>
              )}
              {selectedNoteModal.status === 'For head review' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      handleReviewAction(selectedNoteModal, 'Returned by head', reviewComment);
                      setReviewComment('');
                      setSelectedNoteModal(null);
                    }}
                    className="px-3.5 py-1.5 border border-amber-300 bg-amber-50/90 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 rounded-md font-semibold cursor-pointer"
                  >
                    Return to author
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleReviewAction(selectedNoteModal, 'For independent review', reviewComment);
                      setReviewComment('');
                      setSelectedNoteModal(null);
                    }}
                    className="px-3.5 py-1.5 bg-[#1D4ED8] hover:bg-blue-800 text-white rounded-md font-semibold cursor-pointer"
                  >
                    Approve → Independent review
                  </button>
                </>
              )}
              {selectedNoteModal.status === 'For independent review' && (
                <button
                  type="button"
                  onClick={() => {
                    handleReviewAction(selectedNoteModal, 'Returned by reviewer', reviewComment);
                    setReviewComment('');
                    setSelectedNoteModal(null);
                  }}
                  className="px-3.5 py-1.5 border border-amber-300 bg-amber-50/90 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 rounded-md font-semibold cursor-pointer"
                >
                  Return to head
                </button>
              )}
              {selectedNoteModal.status !== 'Cleared' && (
                <button
                  type="button"
                  onClick={() => {
                    handleReviewAction(selectedNoteModal, 'Cleared', reviewComment);
                    setReviewComment('');
                    setSelectedNoteModal(null);
                  }}
                  className="px-4 py-1.5 bg-[#542D84] hover:bg-[#412268] text-white rounded-md font-semibold cursor-pointer"
                >
                  Approve &amp; Clear ({currentUser.name})
                </button>
              )}
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Modal: New Working Note (3-Page Sectioned Form) */}
      {showNewNoteModal && (
        <SectionedModalForm
          title="Add Working Note"
          subtitle={`${eng.ref} · ${eng.title}`}
          sections={workingNoteSections}
          currentStep={noteModalStep}
          onStepChange={(step) => {
            setNoteFormError(null);
            setNoteModalStep(step);
          }}
          onBeforeNext={handleNoteBeforeNext}
          onClose={() => {
            setNoteFormError(null);
            setShowNewNoteModal(false);
          }}
          onSubmit={handleCreateWorkingNote}
          submitLabel="Save note"
          maxWidthClass="max-w-lg"
          error={noteFormError}
        >
          {noteModalStep === 0 && (
            <div className="space-y-3">
              {/* Reusable Template Loader (FW-02) */}
              <div className="p-2.5 rounded-md bg-purple-50/75 dark:bg-purple-500/10 border border-purple-200/80 dark:border-purple-300/20 flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[#492785] dark:text-purple-200">Workpaper Template:</span>
                <select
                  aria-label="Load working note template"
                  value={selectedTemplateId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedTemplateId(id);
                    const tpl = workingNoteTemplates.find((t) => t.id === id);
                    if (tpl) {
                      if (!noteArea) setNoteArea(tpl.controlArea);
                      if (tpl.testObjective) setNoteObjective(tpl.testObjective);
                      if (tpl.scope) setNoteScope(tpl.scope);
                      if (tpl.sampling) setNoteSampling(tpl.sampling);
                      if (tpl.dataSource) setNoteDataSource(tpl.dataSource);
                      if (tpl.policyReference) setNotePolicyRef(tpl.policyReference);
                      if (tpl.testingProcedure) setNoteProc(tpl.testingProcedure);
                      if (tpl.observations) setNoteObservations(tpl.observations);
                      notify(`Loaded template "${tpl.name}".`);
                    }
                  }}
                  className="flex-1 px-2.5 py-1 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-xs"
                >
                  <option value="">Load reusable template…</option>
                  {workingNoteTemplates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>{tpl.name} ({tpl.controlArea})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Title *
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="e.g. Encryption key rotation verification"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Control Area *
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={noteArea}
                    onChange={(e) => setNoteArea(e.target.value)}
                    placeholder="e.g. Cryptographic Controls"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Test Objective *
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={noteObjective}
                  onChange={(e) => setNoteObjective(e.target.value)}
                  placeholder="State what control objective is being verified."
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Testing Scope &amp; Period *
                </label>
                <input
                  type="text"
                  maxLength={600}
                  value={noteScope}
                  onChange={(e) => setNoteScope(e.target.value)}
                  placeholder="e.g. Jan–Sep 2026 population across core banking modules"
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md"
                />
              </div>
            </div>
          )}

          {noteModalStep === 1 && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Sampling *
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={noteSampling}
                    onChange={(e) => setNoteSampling(e.target.value)}
                    placeholder="e.g. 25 items random"
                    className="w-full px-2.5 py-1.5 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Data Source *
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={noteDataSource}
                    onChange={(e) => setNoteDataSource(e.target.value)}
                    placeholder="e.g. Core DB / GL Extract"
                    className="w-full px-2.5 py-1.5 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Policy Reference *
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={notePolicyRef}
                    onChange={(e) => setNotePolicyRef(e.target.value)}
                    placeholder="e.g. BSP Cir 982 §4"
                    className="w-full px-2.5 py-1.5 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Testing Procedure *
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={noteProc}
                  onChange={(e) => setNoteProc(e.target.value)}
                  placeholder="Describe the test steps and sample selected."
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Notes / Observations *
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={noteObservations}
                  onChange={(e) => setNoteObservations(e.target.value)}
                  placeholder="Summarize walkthrough results, exceptions, or supporting artifacts."
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Conclusion *
                  </label>
                  <select
                    value={noteConclusion}
                    onChange={(e) => setNoteConclusion(e.target.value as WorkingNote['conclusion'])}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  >
                    <option value="Not concluded">Not concluded</option>
                    <option value="Satisfactory">Satisfactory</option>
                    <option value="Exception noted">Exception noted</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Auditee Initial Comments (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={600}
                    value={noteAuditeeComments}
                    onChange={(e) => setNoteAuditeeComments(e.target.value)}
                    placeholder="Initial unit response during walkthrough..."
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md"
                  />
                </div>
              </div>
              {/* Supporting Evidence Attachments (FW-03 & FW-07) */}
              <div className="p-2.5 rounded-md border border-slate-200/80 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] space-y-2">
                <div className="font-semibold text-slate-700 dark:text-purple-200">
                  Attach Supporting Evidence ({noteAttachments.length}) — auto-indexed to &ldquo;Working papers&rdquo; folder
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-2.5 py-1 border border-slate-300/90 rounded bg-white cursor-pointer font-semibold">
                    Browse file
                    <input
                      type="file"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const kb = Math.max(1, Math.round(f.size / 1024));
                        const check = validateFileUpload(f.name, kb);
                        if (!check.valid) {
                          setNoteFormError(check.error || 'Unsupported file.');
                          return;
                        }
                        setNoteAttachments((prev) => [
                          ...prev,
                          {
                            id: `att-${Date.now()}`,
                            ref: `WP-ATT-${String(prev.length + 1).padStart(2, '0')}`,
                            name: check.sanitizedName,
                            size: `${kb} KB`,
                            uploadedAt: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
                            uploadedBy: currentUser.name,
                          },
                        ]);
                      }}
                    />
                  </label>
                  <input
                    type="text"
                    value={noteAttachDraftName}
                    onChange={(e) => setNoteAttachDraftName(e.target.value)}
                    placeholder="Or enter file reference (e.g. Sample_Log.xlsx)"
                    className="flex-1 px-2.5 py-1 border border-slate-300/90 rounded bg-white/90 dark:bg-[#24193E]/90"
                  />
                  <button
                    type="button"
                    disabled={!noteAttachDraftName.trim()}
                    onClick={() => {
                      const check = validateFileUpload(noteAttachDraftName.trim(), 200);
                      if (!check.valid) {
                        setNoteFormError(check.error || 'Invalid file name.');
                        return;
                      }
                      setNoteAttachments((prev) => [
                        ...prev,
                        {
                          id: `att-${Date.now()}`,
                          ref: `WP-ATT-${String(prev.length + 1).padStart(2, '0')}`,
                          name: check.sanitizedName,
                          size: '200 KB',
                          uploadedAt: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
                          uploadedBy: currentUser.name,
                        },
                      ]);
                      setNoteAttachDraftName('');
                    }}
                    className="px-2.5 py-1 bg-[#492785] text-white rounded font-semibold cursor-pointer disabled:opacity-50"
                  >
                    + Add ref
                  </button>
                </div>
                {noteAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {noteAttachments.map((att) => (
                      <span key={att.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-100/70 text-[#492785] text-[11px] font-mono-tabular">
                        {att.name}
                        <button
                          type="button"
                          onClick={() => setNoteAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                          className="text-rose-600 font-bold cursor-pointer"
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {/* Save Reusable Template (FW-02) */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  placeholder="Save current fields as reusable template name..."
                  className="flex-1 px-2.5 py-1 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                />
                <button
                  type="button"
                  disabled={!newTemplateName.trim() || !noteProc.trim()}
                  onClick={() => {
                    const tpl: WorkingNoteTemplate = {
                      id: `wnt-${Date.now()}`,
                      name: sanitizeText(newTemplateName, 100),
                      controlArea: sanitizeText(noteArea, 100) || 'General',
                      testObjective: sanitizeMultiline(noteObjective, 600) || undefined,
                      scope: sanitizeMultiline(noteScope, 600) || undefined,
                      sampling: sanitizeText(noteSampling, 300) || undefined,
                      dataSource: sanitizeText(noteDataSource, 300) || undefined,
                      policyReference: sanitizeText(notePolicyRef, 300) || undefined,
                      testingProcedure: sanitizeMultiline(noteProc, 1000),
                      observations: sanitizeMultiline(noteObservations, 1000) || undefined,
                      conclusion: noteConclusion,
                      createdBy: currentUser.name,
                      updatedAt: new Date().toISOString().slice(0, 10),
                    };
                    const nextTpls = [...workingNoteTemplates, tpl];
                    setWorkingNoteTemplates(nextTpls);
                    saveMasterData('working_note_templates', nextTpls);
                    setNewTemplateName('');
                    notify(`Saved reusable template "${tpl.name}".`);
                  }}
                  className="px-2.5 py-1 border border-[#492785]/40 text-[#492785] dark:text-purple-200 rounded font-semibold cursor-pointer disabled:opacity-50"
                >
                  Save template
                </button>
              </div>
            </div>
          )}

          {noteModalStep === 2 && (
            <AuditTrailSection
              summaryTitle="Workpaper summary"
              summaryItems={[
                { label: 'Engagement', value: `${eng.ref} · ${eng.title}` },
                { label: 'Workpaper Title', value: noteTitle.trim() || '—' },
                { label: 'Control Area', value: noteArea.trim() || '—' },
                { label: 'Conclusion', value: noteConclusion },
              ]}
              trailItems={[
                { label: 'Prepared / Created By', value: `${currentUser.name} (${getCurrentAccountEmail()})` },
                { label: 'Last Modified By', value: getCurrentAccountEmail() },
                { label: 'Updated Date', value: 'Recorded upon save' },
                { label: 'Review Status', value: 'Submitted for supervisory review' },
              ]}
            />
          )}
        </SectionedModalForm>
      )}

      {/* Modal: New Finding (4-Page Sectioned Form) */}
      {showNewFindingModal && (
        <SectionedModalForm
          title="Draft New Audit Finding (Stage 03 Observation)"
          subtitle={`${eng.ref} · ${eng.title}`}
          sections={findingSections}
          currentStep={findingModalStep}
          onStepChange={(step) => {
            setFindingFormError(null);
            setFindingModalStep(step);
          }}
          onBeforeNext={handleFindingBeforeNext}
          onClose={() => {
            setFindingFormError(null);
            setShowNewFindingModal(false);
          }}
          onSubmit={handleCreateFinding}
          submitLabel="Save finding"
          maxWidthClass="max-w-xl"
          error={findingFormError}
        >
          {findingModalStep === 0 && (
            <div className="space-y-3.5">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Finding Title *
                </label>
                <input
                  type="text"
                  value={fndTitle}
                  onChange={(e) => setFndTitle(e.target.value)}
                  placeholder="e.g. Lack of rate limiting on password reset endpoint"
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Severity Rating *
                  </label>
                  <select
                    value={fndSeverity}
                    onChange={(e) => setFndSeverity(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  >
                    {findingSeverities.map((severity) => (
                      <option key={severity} value={severity}>{severity}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Finding Category *
                  </label>
                  <select
                    value={fndCategory}
                    onChange={(e) => setFndCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  >
                    {findingCategories.map((category) => (
                      <option key={category} value={category}>{category}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Linked Working Note (Cleared workpapers only) *
                </label>
                <select
                  value={fndLinkedNote}
                  onChange={(e) => setFndLinkedNote(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 font-mono-tabular focus:outline-none focus:border-[#492785]"
                >
                  <option value="">Select cleared supporting working note</option>
                  {eng.workingNotes
                    .filter((note) => note.status === 'Cleared')
                    .map((note) => (
                      <option key={note.id} value={note.ref}>{note.ref} · {note.title}</option>
                    ))}
                </select>
                {eng.workingNotes.filter((n) => n.status === 'Cleared').length === 0 && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                    Only Approved &amp; Cleared working notes can be escalated to Findings. Clear a workpaper in Review first.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-purple-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fndIsRecurring}
                    onChange={(e) => setFndIsRecurring(e.target.checked)}
                  />
                  <span>Recurring finding from prior audit cycle</span>
                </label>
                {fndIsRecurring && (
                  <input
                    type="text"
                    value={fndPriorRef}
                    onChange={(e) => setFndPriorRef(e.target.value)}
                    placeholder="Prior finding ref (e.g. FN-2025-04)"
                    className="flex-1 px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                  />
                )}
              </div>
            </div>
          )}

          {findingModalStep === 1 && (
            <div className="space-y-3.5">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Condition (Observation) *
                </label>
                <textarea
                  rows={3}
                  maxLength={800}
                  value={fndCondition}
                  onChange={(e) => setFndCondition(e.target.value)}
                  placeholder="Describe the control gap or exception identified during testing."
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Criteria (Policy / Standard) *
                </label>
                <input
                  type="text"
                  maxLength={600}
                  value={fndCriteria}
                  onChange={(e) => setFndCriteria(e.target.value)}
                  placeholder="e.g. BSP Circular 982 / InfoSec §4.1"
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Root Cause *
                </label>
                <input
                  type="text"
                  maxLength={600}
                  value={fndCause}
                  onChange={(e) => setFndCause(e.target.value)}
                  placeholder="e.g. Missing gateway policy check"
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
            </div>
          )}

          {findingModalStep === 2 && (
            <div className="space-y-3.5">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Effect *
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={fndEffect}
                  onChange={(e) => setFndEffect(e.target.value)}
                  placeholder="Describe the risk exposure or business impact."
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Recommendation *
                </label>
                <textarea
                  rows={2}
                  maxLength={800}
                  value={fndRecommendation}
                  onChange={(e) => setFndRecommendation(e.target.value)}
                  placeholder="State the agreed corrective action for management."
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Action Owner *
                  </label>
                  <select
                    value={fndOwner}
                    onChange={(e) => setFndOwner(e.target.value)}
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  >
                    <option value="">Select action owner</option>
                    {fndOwner && !assignableOwners.some((o) => o.label === fndOwner) && (
                      <option value={fndOwner}>{fndOwner}</option>
                    )}
                    {assignableOwners.map((owner) => (
                      <option key={`fnd-owner-${owner.key}`} value={owner.label}>
                        {owner.label}
                      </option>
                    ))}
                  </select>
                  {(() => {
                    const info = lookupOwnerDetails(fndOwner);
                    return info ? (
                      <p className="text-[10.5px] text-slate-500 dark:text-purple-300/75 mt-1">
                        {info.title} · {info.unit}{info.email ? ` · ${info.email}` : ''}
                      </p>
                    ) : null;
                  })()}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Target Remediation Date *
                  </label>
                  <input
                    type="date"
                    value={fndTargetDate}
                    onChange={(e) => setFndTargetDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  />
                </div>
              </div>
              <div className="p-2.5 rounded border border-slate-200/80 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-purple-100">
                    Additional Action Plans ({fndActionPlans.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFndActionPlans((prev) => [
                        ...prev,
                        {
                          id: `ap-${Date.now()}-${prev.length + 1}`,
                          description: '',
                          issueOwnerAccountable: fndOwner,
                          actionOwnerResponsible: fndOwner,
                          targetDate: fndTargetDate,
                          status: 'Open',
                        },
                      ])
                    }
                    className="px-2 py-0.5 bg-[#492785] text-white rounded text-[11px] font-semibold cursor-pointer"
                  >
                    + Add action plan
                  </button>
                </div>
                {fndActionPlans.map((ap, idx) => (
                  <div key={ap.id} className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 items-center">
                    <input
                      type="text"
                      value={ap.description}
                      onChange={(e) =>
                        setFndActionPlans((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row))
                        )
                      }
                      placeholder="Deliverable description..."
                      className="px-2 py-1 border border-slate-300/90 rounded bg-white/90 dark:bg-[#24193E]/90"
                    />
                    <select
                      value={ap.actionOwnerResponsible}
                      onChange={(e) =>
                        setFndActionPlans((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, actionOwnerResponsible: e.target.value } : row))
                        )
                      }
                      className="px-2 py-1 border border-slate-300/90 rounded bg-white/90 dark:bg-[#24193E]/90"
                    >
                      <option value="">Responsible Action Owner...</option>
                      {assignableOwners.map((o) => (
                        <option key={`fap-${o.key}`} value={o.label}>{o.label}</option>
                      ))}
                    </select>
                    <div className="flex gap-1">
                      <input
                        type="date"
                        value={ap.targetDate}
                        onChange={(e) =>
                          setFndActionPlans((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, targetDate: e.target.value } : row))
                          )
                        }
                        className="flex-1 px-2 py-1 border border-slate-300/90 rounded bg-white/90 dark:bg-[#24193E]/90"
                      />
                      <button
                        type="button"
                        onClick={() => setFndActionPlans((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-600 font-bold px-1 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {findingModalStep === 3 && (
            <AuditTrailSection
              summaryTitle="Finding summary"
              summaryItems={[
                { label: 'Finding Title', value: fndTitle.trim() || '—' },
                { label: 'Severity & Category', value: `${fndSeverity} · ${fndCategory}` },
                { label: 'Linked Working Note', value: fndLinkedNote || '—' },
                {
                  label: 'Action Owner & Target Date',
                  value: `${fndOwner.trim() || '—'} · ${fndTargetDate ? formatDateForDisplay(fndTargetDate) : '—'}`,
                },
              ]}
              trailItems={[
                { label: 'Engagement', value: eng.ref },
                { label: 'Created By', value: `${currentUser.name} (${getCurrentAccountEmail()})` },
                { label: 'Last Modified By', value: getCurrentAccountEmail() },
                { label: 'Last Modified Date', value: 'Recorded upon save' },
                { label: 'Initial Status', value: 'Open (Stage 03 Observation)' },
              ]}
            />
          )}
        </SectionedModalForm>
      )}

      {/* Modal: Engagement Cockpit (4-Tab Readiness, Team, Milestones/Reschedule, Pre-fieldwork Docs) */}
      {showCockpitModal && (() => {
        const engagementStages = LIFECYCLE_STAGES.filter((s) => s.id <= 6);
        const currentStageMeta = LIFECYCLE_STAGES.find((s) => s.id === eng.lifecycleStage) ?? LIFECYCLE_STAGES[1];
        const stageActions: Record<number, { subTab: EngagementSubTabId; tabLabel: string }> = {
          1: { subTab: 'dashboard', tabLabel: 'Dashboard & scope' },
          2: { subTab: 'working-notes', tabLabel: 'Working notes & files' },
          3: { subTab: 'findings', tabLabel: 'Findings & report' },
          4: { subTab: 'auditee', tabLabel: 'Auditee action plans' },
          5: { subTab: 'audit-trail', tabLabel: 'Audit trail & Issues tab' },
          6: { subTab: 'report', tabLabel: 'Final report & closure' },
        };
        const teamList = eng.teamMembers ?? [];
        const milestonesList = eng.workflowMilestones ?? [];
        const docsMap = eng.preFieldworkDocs!;
        const auditorUsers = userProfiles.filter(
          (u) => u.accountStatus !== 'Inactive' && u.accountStatus !== 'Deactivated' && !(u.headerSubtitle || '').toLowerCase().includes('auditee')
        );

        const updatePreDoc = (key: PreFieldworkDocKey, patch: Partial<typeof docsMap.NL>) => {
          const cur = docsMap[key];
          const nextStatus = (patch.status ?? cur.status) as PreFieldworkDocStatus;
          const nextSigner = patch.signer !== undefined ? patch.signer : cur.signer;
          const nextSentTo = patch.sentTo !== undefined ? patch.sentTo : cur.sentTo;

          if (key === 'NL' && nextStatus === 'Sent') {
            if (!nextSigner?.trim() || !(nextSentTo?.trim() || eng.addresseeName?.trim())) {
              setSecurityBanner('Notification letter requires both a Signer and Addressee before marking Sent.');
              return;
            }
          }
          setSecurityBanner(null);
          const todayStr = formatDateForDisplay(new Date().toISOString().slice(0, 10));
          const updatedDoc = {
            ...cur,
            ...patch,
            signedAt: (nextStatus === 'Signed' || nextStatus === 'Sent') ? cur.signedAt || todayStr : cur.signedAt,
            sentAt: nextStatus === 'Sent' ? cur.sentAt || todayStr : cur.sentAt,
          };
          const nextDocs = { ...docsMap, [key]: updatedDoc };
          let nextMilestones = milestonesList;
          if (key === 'NL' && nextStatus === 'Sent') {
            nextMilestones = milestonesList.map((m) =>
              m.key === 'notify' ? { ...m, done: true, doneAt: todayStr } : m
            );
          }
          let nextRequests = eng.documentRequests ?? [];
          if (key === 'DRL' && nextStatus === 'Sent' && nextRequests.length === 0) {
            nextRequests = buildDefaultDocumentRequests(eng, nextDocs);
          }
          saveEngagementPatch(
            {
              preFieldworkDocs: nextDocs,
              workflowMilestones: nextMilestones,
              documentRequests: nextRequests,
            },
            `${cur.label} (${key}) updated to ${nextStatus}`
          );
        };

        return (
          <ModalPortal>
            <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 z-[70]">
              <div className="bg-white/95 dark:bg-[#1B1330]/95 backdrop-blur-2xl rounded-xl border border-white/80 dark:border-purple-300/20 shadow-2xl max-w-5xl w-full p-6 space-y-5 text-xs max-h-[90vh] overflow-y-auto">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-mono-tabular font-bold text-[#542D84] dark:text-purple-300">
                      ENGAGEMENT COCKPIT · {eng.ref} · {eng.status.toUpperCase()}
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-purple-50 mt-0.5">
                      {eng.title}
                    </h3>
                    <p className="text-slate-600 dark:text-purple-200/80 mt-0.5">
                      Stage 0{eng.lifecycleStage}: <strong>{currentStageMeta.title}</strong> · Budget:{' '}
                      <strong className="tabular-nums">{eng.budgetedHours} hrs</strong> · Risk:{' '}
                      <strong className="tabular-nums">
                        {eng.likelihood}×{eng.impact}={eng.riskScore} ({eng.riskLevel})
                      </strong>
                    </p>
                  </div>
                  <div className="text-right font-mono-tabular">
                    <div className="text-sm font-bold text-[#492785] dark:text-purple-200">
                      {readiness.ratio}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-purple-300/75">
                      {completedTimelineCount}/{totalTimelineCount} milestones
                    </div>
                  </div>
                </div>

                {/* 4-Tab Bar */}
                <div className="flex flex-wrap items-center gap-1 border-b border-slate-200/85 dark:border-purple-300/15 pb-2">
                  {([
                    { id: 'details', label: `1. Details & Readiness (${readiness.doneCount}/9)` },
                    { id: 'team', label: `2. Team & Independence (${teamList.length})` },
                    { id: 'milestones', label: `3. Milestones & Reschedule (${completedTimelineCount}/${totalTimelineCount})` },
                    { id: 'docs', label: '4. Pre-fieldwork Docs (NL/TA/TL/DRL)' },
                  ] as const).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setCockpitTab(t.id)}
                      className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
                        cockpitTab === t.id
                          ? 'bg-[#492785] text-white'
                          : 'bg-white/70 dark:bg-white/[0.06] text-slate-700 dark:text-purple-200 hover:bg-purple-50'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* TAB 1: DETAILS & 9 READINESS CHECKS + 6-STAGE ROADMAP */}
                {cockpitTab === 'details' && (
                  <div className="space-y-4">
                    <div>
                      <h4 className="font-bold text-slate-900 dark:text-purple-50 uppercase tracking-wider mb-2">
                        9 Pre-Fieldwork Readiness Checks
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {readiness.checks.map((chk) => (
                          <div
                            key={chk.id}
                            className={`p-2.5 rounded-md border ${
                              chk.done
                                ? 'bg-emerald-50/75 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-400/25'
                                : 'bg-amber-50/70 dark:bg-amber-500/10 border-amber-200 dark:border-amber-400/25'
                            }`}
                          >
                            <div className="font-semibold text-slate-900 dark:text-purple-50">
                              {chk.done ? '✓ ' : '○ '}
                              {chk.label}
                            </div>
                            {!chk.done && (
                              <div className="text-[11px] text-amber-800 dark:text-amber-200 mt-0.5">{chk.hint}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] space-y-3">
                      <div className="font-bold text-slate-900 dark:text-purple-50 uppercase tracking-wider">
                        Scope, Criteria &amp; Addressee Details
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-semibold mb-1">Objectives</label>
                          <textarea
                            rows={2}
                            value={objectivesDraft}
                            onChange={(e) => setObjectivesDraft(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/85 dark:bg-[#24193E]/85"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Scope</label>
                          <textarea
                            rows={2}
                            value={scopeDraft}
                            onChange={(e) => setScopeDraft(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/85 dark:bg-[#24193E]/85"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Criteria</label>
                          <input
                            type="text"
                            value={criteriaDraft}
                            onChange={(e) => setCriteriaDraft(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/85 dark:bg-[#24193E]/85"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Copy Furnished</label>
                          <input
                            type="text"
                            value={copyFurnishedDraft}
                            onChange={(e) => setCopyFurnishedDraft(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/85 dark:bg-[#24193E]/85"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Notification Addressee</label>
                          <select
                            value={addresseeNameDraft}
                            onChange={(e) => {
                              const picked = e.target.value;
                              setAddresseeNameDraft(picked);
                              const match = assignableOwners.find((o) => o.head === picked || o.label === picked);
                              if (match) {
                                setAddresseeTitleDraft(match.title);
                              }
                            }}
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/85 dark:bg-[#24193E]/85"
                          >
                            <option value="">Select addressee...</option>
                            {addresseeNameDraft && !assignableOwners.some((o) => o.head === addresseeNameDraft) && (
                              <option value={addresseeNameDraft}>{addresseeNameDraft}</option>
                            )}
                            {assignableOwners.map((o) => (
                              <option key={`addr-${o.key}`} value={o.head}>
                                {o.head} ({o.unit})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Addressee Title</label>
                          <input
                            type="text"
                            value={addresseeTitleDraft}
                            onChange={(e) => setAddresseeTitleDraft(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/85 dark:bg-[#24193E]/85"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            saveEngagementPatch(
                              {
                                objectives: objectivesDraft,
                                scope: scopeDraft,
                                criteria: criteriaDraft,
                                addresseeName: addresseeNameDraft,
                                addresseeTitle: addresseeTitleDraft,
                                copyFurnished: copyFurnishedDraft,
                              },
                              'Engagement scope & addressee details updated'
                            );
                            notify('Engagement details saved and readiness checks recalculated.');
                          }}
                          className="px-3.5 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold rounded cursor-pointer"
                        >
                          Save details
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-200/75 dark:divide-purple-300/15 border border-slate-200/85 dark:border-purple-300/15 rounded-lg bg-white/60 dark:bg-white/[0.02]">
                      {engagementStages.map((stage) => {
                        const isCurrent = eng.lifecycleStage === stage.id;
                        const isDone = eng.lifecycleStage > stage.id;
                        const actionMeta = stageActions[stage.id];
                        return (
                          <div key={stage.id} className={`p-2.5 flex flex-wrap items-center justify-between gap-2 ${isCurrent ? 'bg-purple-50/75 dark:bg-purple-500/15' : ''}`}>
                            <div className="flex items-center gap-2.5">
                              <span className={`w-6 h-6 rounded font-mono-tabular font-bold text-[11px] flex items-center justify-center ${isCurrent ? 'bg-[#492785] text-white' : isDone ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                                {stage.code}
                              </span>
                              <div>
                                <span className="font-bold text-slate-900 dark:text-purple-50">
                                  Stage {stage.code}: {stage.title}
                                </span>
                                <span className="text-[11px] text-slate-500 ml-2">{stage.subtitle}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {actionMeta && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectSubTab(actionMeta.subTab);
                                    setShowCockpitModal(false);
                                  }}
                                  className="px-2.5 py-1 bg-white/90 dark:bg-white/10 border border-slate-300/90 dark:border-purple-300/25 rounded text-[11px] font-semibold cursor-pointer"
                                >
                                  Open {actionMeta.tabLabel}
                                </button>
                              )}
                              {onAdvanceEngagementStage && !isCurrent && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onAdvanceEngagementStage(stage.id);
                                    notify(`Engagement moved to Stage ${stage.code}.`);
                                  }}
                                  className="px-2.5 py-1 bg-[#492785] text-white rounded text-[11px] font-semibold cursor-pointer"
                                >
                                  Set Stage {stage.code}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* TAB 2: TEAM & INDEPENDENCE */}
                {cockpitTab === 'team' && (
                  <div className="space-y-4">
                    <div className="divide-y divide-slate-200/75 dark:divide-purple-300/15 border border-slate-200/85 dark:border-purple-300/15 rounded-lg bg-white/60 dark:bg-white/[0.03]">
                      {teamList.map((member, idx) => (
                        <div key={`${member.name}-${idx}`} className="p-3 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="font-bold text-slate-900 dark:text-purple-50">{member.name}</div>
                            <div className="text-[11px] text-slate-500 dark:text-purple-300/75">
                              {member.role} · <span className="font-mono-tabular">{member.hours} hrs</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {member.indep ? (
                              <span className="px-2.5 py-1 rounded-full bg-[#DCEFE2] text-[#1E6339] font-semibold">
                                Independence signed {member.indepDate || ''}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const todayStr = formatDateForDisplay(new Date().toISOString().slice(0, 10));
                                  const nextTeam: EngagementTeamMember[] = teamList.map((m, i) =>
                                    i === idx ? { ...m, indep: true, indepDate: todayStr } : m
                                  );
                                  saveEngagementPatch(
                                    { teamMembers: nextTeam },
                                    `Independence declared by ${member.name}`
                                  );
                                  notify(`Independence declaration signed for ${member.name}.`);
                                }}
                                className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded font-semibold cursor-pointer whitespace-nowrap"
                              >
                                Sign independence
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const nextTeam = teamList.filter((_, i) => i !== idx);
                                saveEngagementPatch({ teamMembers: nextTeam }, `Removed ${member.name} from engagement team`);
                              }}
                              className="px-2 py-1 border border-slate-300/90 dark:border-purple-300/25 rounded text-rose-700 dark:text-rose-300 font-semibold cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                      {teamList.length === 0 && (
                        <div className="p-4 text-center text-slate-500">No engagement team members assigned yet.</div>
                      )}
                    </div>

                    <div className="p-4 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                      <div>
                        <label className="block font-semibold mb-1">Auditor</label>
                        <select
                          value={newMemberName}
                          onChange={(e) => setNewMemberName(e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                        >
                          <option value="">Select auditor…</option>
                          {auditorUsers.map((u) => (
                            <option key={u.id} value={u.name}>{u.name} ({u.headerSubtitle || u.roleTitle})</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Team Role</label>
                        <select
                          value={newMemberRole}
                          onChange={(e) => setNewMemberRole(e.target.value as EngagementTeamRole)}
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                        >
                          {TEAM_ROLE_OPTIONS.map((r) => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Budgeted Hours</label>
                        <input
                          type="number"
                          min={4}
                          value={newMemberHours}
                          onChange={(e) => setNewMemberHours(Number(e.target.value) || 40)}
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!newMemberName}
                        onClick={() => {
                          if (!newMemberName) return;
                          const nextTeam: EngagementTeamMember[] = [
                            ...teamList,
                            { name: newMemberName, role: newMemberRole, hours: newMemberHours, indep: false },
                          ];
                          const patch: Partial<AuditEngagement> = { teamMembers: nextTeam };
                          if (newMemberRole === 'Audit-in-charge') patch.lead = newMemberName;
                          if (newMemberRole === 'Engagement supervisor') patch.headReviewer = newMemberName;
                          saveEngagementPatch(patch, `Added ${newMemberName} (${newMemberRole}) to engagement team`);
                          setNewMemberName('');
                          notify(`Added ${newMemberName} to engagement team.`);
                        }}
                        className="px-3 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold rounded cursor-pointer disabled:opacity-50"
                      >
                        + Add team member
                      </button>
                    </div>

                    {/* Competency vs. Planned Engagement Matrix (EP-01) */}
                    <div className="p-3.5 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] space-y-2">
                      <div className="font-bold text-slate-900 dark:text-purple-50 uppercase tracking-wider">
                        Competency vs. Planned Engagement ({eng.category} · {eng.department})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {auditorPool.map((aud) => {
                          const catWords = `${eng.category} ${eng.department}`.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
                          const skillsStr = (aud.skills || '').toLowerCase();
                          const matched = catWords.some((w) => skillsStr.includes(w));
                          const assigned = teamList.some((m) => m.name === aud.name);
                          return (
                            <div key={aud.name} className="p-2 rounded border border-slate-200/75 dark:border-purple-300/15 bg-white/75 dark:bg-white/[0.03] flex items-center justify-between gap-2">
                              <div>
                                <div className="font-semibold text-slate-900 dark:text-purple-50">{aud.name}</div>
                                <div className="text-[11px] text-slate-500 dark:text-purple-300/75">
                                  Skills: {aud.skills || 'General Audit'}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className={`px-2 py-0.5 rounded text-[10.5px] font-semibold ${matched ? 'bg-[#DCEFE2] text-[#1E6339]' : 'bg-slate-100 text-slate-600'}`}>
                                  {matched ? 'Skill Match' : 'Cross-skill'}
                                </span>
                                {assigned && (
                                  <span className="px-2 py-0.5 rounded bg-[#E4DDF8] text-[#492785] text-[10.5px] font-semibold">
                                    Assigned
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Custom Team Sections (EP-02) */}
                    <div className="p-3.5 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] space-y-2.5">
                      <div className="font-bold text-slate-900 dark:text-purple-50 uppercase tracking-wider">
                        Sub-Team Sections &amp; Specialist Workstreams ({(eng.teamSections ?? []).length})
                      </div>
                      {(eng.teamSections ?? []).map((sec) => (
                        <div key={sec.id} className="p-2.5 rounded border border-slate-200/80 dark:border-purple-300/15 bg-white/80 dark:bg-white/[0.04] flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900 dark:text-purple-50">{sec.title}</div>
                            {sec.notes && <div className="text-[11px] text-slate-600 dark:text-purple-200">{sec.notes}</div>}
                            {(sec.memberNames?.length ?? 0) > 0 && (
                              <div className="text-[11px] text-[#492785] dark:text-purple-300 mt-0.5 font-medium">
                                Members: {sec.memberNames!.join(', ')}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              saveEngagementPatch({
                                teamSections: (eng.teamSections ?? []).filter((s) => s.id !== sec.id),
                              }, `Removed team section: ${sec.title}`)
                            }
                            className="text-rose-600 font-semibold cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end pt-1">
                        <input
                          type="text"
                          value={newTeamSectionTitle}
                          onChange={(e) => setNewTeamSectionTitle(e.target.value)}
                          placeholder="Section title (e.g. IT General Controls)"
                          className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                        />
                        <input
                          type="text"
                          value={newTeamSectionNotes}
                          onChange={(e) => setNewTeamSectionNotes(e.target.value)}
                          placeholder="Workstream notes..."
                          className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                        />
                        <button
                          type="button"
                          disabled={!newTeamSectionTitle.trim()}
                          onClick={() => {
                            const sec: EngagementTeamSection = {
                              id: `ts-${Date.now()}`,
                              title: sanitizeText(newTeamSectionTitle, 100),
                              notes: sanitizeText(newTeamSectionNotes, 200) || undefined,
                              memberNames: newTeamSectionMembers,
                            };
                            saveEngagementPatch(
                              { teamSections: [...(eng.teamSections ?? []), sec] },
                              `Added team section: ${sec.title}`
                            );
                            setNewTeamSectionTitle('');
                            setNewTeamSectionNotes('');
                            setNewTeamSectionMembers([]);
                            notify(`Team section "${sec.title}" added.`);
                          }}
                          className="px-3 py-1.5 bg-[#492785] text-white font-semibold rounded cursor-pointer disabled:opacity-50"
                        >
                          + Add Team Section
                        </button>
                      </div>
                      {teamList.length > 0 && (
                        <div className="flex flex-wrap gap-2 text-[11px]">
                          {teamList.map((m) => (
                            <label key={`sec-m-${m.name}`} className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={newTeamSectionMembers.includes(m.name)}
                                onChange={(e) =>
                                  setNewTeamSectionMembers((prev) =>
                                    e.target.checked ? [...prev, m.name] : prev.filter((x) => x !== m.name)
                                  )
                                }
                              />
                              <span>{m.name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 3: 9 MILESTONES & RESCHEDULE */}
                {cockpitTab === 'milestones' && (
                  <div className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-bold text-slate-900 dark:text-purple-50 uppercase tracking-wider">
                          9 Engagement Milestones
                        </span>
                        <span className="font-mono-tabular font-semibold text-[#492785] dark:text-purple-300">
                          {completedTimelineCount}/{totalTimelineCount} done
                        </span>
                      </div>
                      <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10 border border-slate-200/85 dark:border-purple-300/15 rounded-md">
                        {milestonesList.map((ms: EngagementMilestone, idx: number) => (
                          <div key={ms.id} className="p-2.5 flex items-center justify-between gap-3 bg-white/75 dark:bg-[#1B1330]/75">
                            <div className="flex items-center gap-2.5">
                              <span className="font-mono-tabular font-bold text-slate-400 w-5">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <div>
                                <div className="font-semibold text-slate-900 dark:text-purple-50">{ms.label}</div>
                                <div className="text-[11px] text-slate-500 dark:text-purple-300/75">
                                  Stage 0{ms.stageId} · {ms.owner} · {ms.startDate} – {ms.endDate}
                                  {ms.done && ms.doneAt ? ` · Completed ${ms.doneAt}` : ''}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const nextDone = !ms.done;
                                const todayStr = formatDateForDisplay(new Date().toISOString().slice(0, 10));
                                const nextList = milestonesList.map((m) =>
                                  m.id === ms.id ? { ...m, done: nextDone, doneAt: nextDone ? todayStr : undefined } : m
                                );
                                saveEngagementPatch(
                                  { workflowMilestones: nextList },
                                  `Milestone "${ms.label}" marked ${nextDone ? 'completed' : 'pending'}`
                                );
                              }}
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                                ms.done
                                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                  : 'bg-[#542D84] text-white hover:bg-[#412268]'
                              }`}
                            >
                              {ms.done ? 'Completed ✓' : 'Mark done'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Reschedule Engagement */}
                    <div className="p-3.5 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] space-y-3">
                      <div className="font-bold text-slate-900 dark:text-purple-50 uppercase tracking-wider">
                        Reschedule Engagement (Automatically shifts incomplete milestones &amp; PBC due dates)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <div>
                          <label className="block font-semibold mb-1">New Start Date</label>
                          <input
                            type="date"
                            value={reschedStart}
                            onChange={(e) => setReschedStart(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">New End Date</label>
                          <input
                            type="date"
                            value={reschedEnd}
                            onChange={(e) => setReschedEnd(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Status Update</label>
                          <select
                            value={reschedStatus}
                            onChange={(e) => setReschedStatus(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                          >
                            <option value="Keep current">Keep current ({eng.status})</option>
                            <option value="Scheduled">Scheduled</option>
                            <option value="Deferred">Deferred</option>
                            <option value="In progress">In progress</option>
                          </select>
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Reason *</label>
                          <input
                            type="text"
                            value={reschedReason}
                            onChange={(e) => setReschedReason(e.target.value)}
                            placeholder="Reason for schedule change..."
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {eng.status === 'Closed' && onScheduleNextCycle ? (
                          <div className="flex items-center gap-2">
                            <span className="font-semibold">Next cycle (months):</span>
                            <input
                              type="number"
                              min={6}
                              max={60}
                              value={nextCycleMonths}
                              onChange={(e) => setNextCycleMonths(Number(e.target.value) || 12)}
                              className="w-16 px-2 py-1 border border-slate-300/90 rounded"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                onScheduleNextCycle(eng.id, nextCycleMonths);
                                notify(`Next-cycle audit created (+${nextCycleMonths}m).`);
                              }}
                              className="px-3 py-1 bg-emerald-700 text-white rounded font-semibold cursor-pointer"
                            >
                              Schedule next cycle
                            </button>
                          </div>
                        ) : <span />}
                        <button
                          type="button"
                          disabled={!reschedStart || !reschedEnd || !reschedReason.trim()}
                          onClick={() => {
                            if (onRescheduleEngagement) {
                              onRescheduleEngagement(eng.id, reschedStart, reschedEnd, reschedReason, reschedStatus);
                            } else {
                              const updated = rescheduleEngagementData(eng, reschedStart, reschedEnd, reschedReason, reschedStatus, currentUser.name);
                              onUpdateEngagement?.(updated);
                            }
                            setReschedReason('');
                            notify(`${eng.ref} rescheduled (${reschedStart} → ${reschedEnd}).`);
                          }}
                          className="px-3.5 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold rounded cursor-pointer disabled:opacity-50"
                        >
                          Apply reschedule
                        </button>
                      </div>
                      {(eng.rescheduleHistory ?? []).length > 0 && (
                        <div className="pt-2 border-t border-slate-200/75 dark:border-purple-300/15 space-y-1">
                          <div className="font-semibold text-slate-700 dark:text-purple-200">Reschedule History</div>
                          {eng.rescheduleHistory!.map((rh) => (
                            <div key={rh.id} className="text-[11px] text-slate-600 dark:text-purple-200/80">
                              {rh.at} by <strong>{rh.by}</strong>: {rh.oldStart}–{rh.oldEnd} → {rh.newStart}–{rh.newEnd} · {rh.reason}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Formal Engagement Revision, Rebaseline & Status Change Requests (EP-03) */}
                    <div className="p-3.5 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-slate-900 dark:text-purple-50 uppercase tracking-wider">
                          Formal Revision, Rebaseline &amp; Deferral / Cancellation Requests
                        </div>
                        {eng.baselineSnapshot && (
                          <span className="text-[11px] font-mono-tabular text-[#492785] dark:text-purple-300">
                            Baseline locked {eng.baselineSnapshot.lockedAt}: {eng.baselineSnapshot.startDate}–{eng.baselineSnapshot.endDate} ({eng.baselineSnapshot.budgetedHours} hrs)
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                        <div>
                          <label className="block font-semibold mb-1">Proposed Status</label>
                          <select
                            value={revStatus}
                            onChange={(e) => setRevStatus(e.target.value as 'Planned' | 'Scheduled' | 'In progress' | 'Deferred' | 'Cancelled')}
                            className="w-full px-2 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                          >
                            <option value="Deferred">Deferred</option>
                            <option value="Cancelled">Cancelled</option>
                            <option value="Scheduled">Scheduled (Rebaseline)</option>
                            <option value="In progress">In progress (Rebaseline)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Revised Start</label>
                          <input
                            type="date"
                            value={revStart}
                            onChange={(e) => setRevStart(e.target.value)}
                            className="w-full px-2 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Revised End</label>
                          <input
                            type="date"
                            value={revEnd}
                            onChange={(e) => setRevEnd(e.target.value)}
                            className="w-full px-2 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Revised Hours</label>
                          <input
                            type="number"
                            min={16}
                            value={revHours}
                            onChange={(e) => setRevHours(Number(e.target.value) || 0)}
                            className="w-full px-2 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Justification *</label>
                          <input
                            type="text"
                            value={revReason}
                            onChange={(e) => setRevReason(e.target.value)}
                            placeholder="Reason for revision..."
                            className="w-full px-2 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={!revReason.trim()}
                          onClick={() => {
                            const req: EngagementRevisionRequest = {
                              id: `rev-${Date.now()}`,
                              requestedAt: formatDateForDisplay(new Date().toISOString().slice(0, 10)),
                              requestedBy: currentUser.name,
                              reason: sanitizeText(revReason, 300),
                              newStart: revStart || undefined,
                              newEnd: revEnd || undefined,
                              newBudgetedHours: revHours || undefined,
                              newStatus: revStatus,
                              status: 'Pending',
                            };
                            saveEngagementPatch(
                              { revisionRequests: [req, ...(eng.revisionRequests ?? [])] },
                              `Submitted engagement revision request (${revStatus})`
                            );
                            setRevReason('');
                            notify(`Revision request submitted for approval (${revStatus}).`);
                          }}
                          className="px-3.5 py-1.5 bg-[#492785] text-white font-semibold rounded cursor-pointer disabled:opacity-50"
                        >
                          Submit revision request
                        </button>
                      </div>
                      {(eng.revisionRequests ?? []).length > 0 && (
                        <div className="divide-y divide-slate-200/75 dark:divide-purple-300/15 border-t border-slate-200/80 dark:border-purple-300/15 pt-2">
                          {(eng.revisionRequests ?? []).map((rr) => (
                            <div key={rr.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div>
                                <strong className="text-slate-900 dark:text-purple-50">
                                  {rr.newStatus || 'Revision'} · {rr.status}
                                </strong>{' '}
                                by {rr.requestedBy} ({rr.requestedAt}) — {rr.reason}
                                {rr.newStart && rr.newEnd ? ` · ${rr.newStart}→${rr.newEnd}` : ''}
                                {rr.newBudgetedHours ? ` · ${rr.newBudgetedHours} hrs` : ''}
                              </div>
                              {rr.status === 'Pending' && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const todayStr = formatDateForDisplay(new Date().toISOString().slice(0, 10));
                                      const nextRevs = (eng.revisionRequests ?? []).map((x) =>
                                        x.id === rr.id ? { ...x, status: 'Approved' as const, decidedAt: todayStr, decidedBy: currentUser.name } : x
                                      );
                                      saveEngagementPatch(
                                        {
                                          status: rr.newStatus || eng.status,
                                          startDate: rr.newStart ? formatDateForDisplay(rr.newStart) : eng.startDate,
                                          endDate: rr.newEnd ? formatDateForDisplay(rr.newEnd) : eng.endDate,
                                          budgetedHours: rr.newBudgetedHours || eng.budgetedHours,
                                          revisionRequests: nextRevs,
                                          baselineSnapshot: {
                                            lockedAt: todayStr,
                                            lockedBy: currentUser.name,
                                            startDate: rr.newStart ? formatDateForDisplay(rr.newStart) : eng.startDate,
                                            endDate: rr.newEnd ? formatDateForDisplay(rr.newEnd) : eng.endDate,
                                            budgetedHours: rr.newBudgetedHours || eng.budgetedHours,
                                            status: rr.newStatus || eng.status,
                                          },
                                        },
                                        `Approved engagement revision & locked new baseline (${rr.newStatus || eng.status})`
                                      );
                                      notify(`Approved revision request & updated baseline for ${eng.ref}.`);
                                    }}
                                    className="px-2.5 py-1 bg-emerald-700 text-white rounded font-semibold cursor-pointer"
                                  >
                                    Approve &amp; Rebaseline
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const todayStr = formatDateForDisplay(new Date().toISOString().slice(0, 10));
                                      const nextRevs = (eng.revisionRequests ?? []).map((x) =>
                                        x.id === rr.id ? { ...x, status: 'Rejected' as const, decidedAt: todayStr, decidedBy: currentUser.name } : x
                                      );
                                      saveEngagementPatch({ revisionRequests: nextRevs }, 'Rejected engagement revision request');
                                    }}
                                    className="px-2 py-1 border border-slate-300/90 rounded font-semibold cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 4: PRE-FIELDWORK DOCS (NL, TA, TL, DRL) */}
                {cockpitTab === 'docs' && (
                  <div className="space-y-3">
                    {DOC_TYPE_DEFS.map((def) => {
                      const doc = docsMap[def.key];
                      return (
                        <div
                          key={def.key}
                          className="p-3.5 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-mono-tabular font-bold text-[#492785] dark:text-purple-300 mr-2">
                                {def.key}
                              </span>
                              <span className="font-bold text-slate-900 dark:text-purple-50">{def.label}</span>
                              <span className="text-[11px] text-slate-500 ml-2">{def.purpose}</span>
                            </div>
                            <span
                              className={`px-2.5 py-0.5 rounded-full font-semibold ${
                                doc.status === 'Sent'
                                  ? 'bg-[#DCEFE2] text-[#1E6339]'
                                  : doc.status === 'Signed'
                                  ? 'bg-[#DCE8FB] text-[#1D4ED8]'
                                  : doc.status === 'For signature'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {doc.status}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                            <div>
                              <label className="block font-semibold mb-1">Signatory</label>
                              <select
                                value={doc.signer || ''}
                                onChange={(e) => updatePreDoc(def.key, { signer: e.target.value })}
                                className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                              >
                                <option value="">Select signer…</option>
                                {auditorUsers.map((u) => (
                                  <option key={`sig-${def.key}-${u.id}`} value={u.name}>{u.name}</option>
                                ))}
                              </select>
                            </div>
                            {def.key === 'NL' && (
                              <div>
                                <label className="block font-semibold mb-1">Addressee</label>
                                <input
                                  type="text"
                                  value={doc.sentTo ?? eng.addresseeName ?? ''}
                                  onChange={(e) => updatePreDoc(def.key, { sentTo: e.target.value })}
                                  placeholder="Recipient name & title..."
                                  className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                                />
                              </div>
                            )}
                            {def.key === 'DRL' && (
                              <div>
                                <label className="block font-semibold mb-1">DRL Due Date</label>
                                <input
                                  type="date"
                                  value={toDateInputValue(doc.drlDue || '')}
                                  onChange={(e) => updatePreDoc(def.key, { drlDue: formatDateForDisplay(e.target.value) })}
                                  className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                                />
                              </div>
                            )}
                            <div>
                              <label className="block font-semibold mb-1">Document Status</label>
                              <div className="flex flex-wrap gap-1">
                                {PRE_DOC_STATUSES.map((st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => updatePreDoc(def.key, { status: st })}
                                    className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                                      doc.status === st
                                        ? 'bg-[#492785] text-white'
                                        : 'bg-white/80 dark:bg-white/10 border border-slate-300/80 dark:border-purple-300/20 text-slate-700 dark:text-purple-200'
                                    }`}
                                  >
                                    {st}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>

                          {def.key === 'DRL' && (
                            <div className="pt-2 border-t border-slate-200/75 dark:border-purple-300/15 space-y-2">
                              <div className="font-semibold">
                                Requested PBC Items ({(doc.drlItems ?? []).length}) — marking Sent seeds the Auditee PBC portal:
                              </div>
                              <ul className="space-y-1">
                                {(doc.drlItems ?? []).map((item, i) => (
                                  <li key={`${item}-${i}`} className="flex items-center justify-between gap-2 bg-white/70 dark:bg-white/[0.04] px-2.5 py-1 rounded">
                                    <span>{i + 1}. {item}</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updatePreDoc('DRL', {
                                          drlItems: (doc.drlItems ?? []).filter((_, idx) => idx !== i),
                                        })
                                      }
                                      className="text-rose-600 font-bold cursor-pointer"
                                    >
                                      ✕
                                    </button>
                                  </li>
                                ))}
                              </ul>
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={drlItemInput}
                                  onChange={(e) => setDrlItemInput(e.target.value)}
                                  placeholder="Add item to Document Request List..."
                                  className="flex-1 px-2.5 py-1 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const clean = sanitizeText(drlItemInput, 200);
                                    if (!clean) return;
                                    updatePreDoc('DRL', { drlItems: [...(doc.drlItems ?? []), clean] });
                                    setDrlItemInput('');
                                  }}
                                  className="px-3 py-1 bg-[#5A626A] text-white rounded font-semibold cursor-pointer"
                                >
                                  Add item
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-purple-300/10">
                  <div className="text-[11px] text-slate-500 dark:text-purple-300/75">
                    {startGate.allowed
                      ? 'Ready: Notification letter is Sent and Team assignment memo is Signed.'
                      : startGate.reason}
                  </div>
                  <div className="flex items-center gap-2">
                    {(eng.status === 'Planned' || eng.status === 'Scheduled') && (
                      <button
                        type="button"
                        onClick={() => {
                          handleStartFieldwork();
                          if (startGate.allowed) setShowCockpitModal(false);
                        }}
                        className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-md cursor-pointer"
                      >
                        Start fieldwork
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowCockpitModal(false)}
                      className="px-4 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold rounded-md cursor-pointer"
                    >
                      Close cockpit
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </ModalPortal>
        );
      })()}
    </div>
  );
};
