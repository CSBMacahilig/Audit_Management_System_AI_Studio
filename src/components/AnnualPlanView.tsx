import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileText,
  Plus,
  RotateCcw,
  Sparkles,
  Users,
} from 'lucide-react';
import { ModalPortal } from './ModalPortal';
import { AuditTrailSection, FormSectionDef, SectionedModalForm } from './SectionedModalForm';
import {
  createActivityLogId,
  nextUniqueYearIdentifier,
  normalizeYearIdentifier,
} from '../utils/identifiers';
import { formatAuditDate, getCurrentAccountEmail } from '../utils/auditMetadata';
import {
  AuditDivisionRiskScale,
  AuditEngagement,
  AuditRiskLevel,
  INITIAL_SIZING,
  SizingConfig,
  UniverseEntity,
  UserProfile,
} from '../data/auditData';
import { fetchActiveMasterData, fetchMasterData, fetchSizing, saveMasterData } from '../utils/db';
import { formatDateForDisplay } from '../utils/date';
import { getAuditFieldworkWeeks, getAuditRiskLevel } from '../utils/riskScale';
import {
  AutoAssignPoolMember,
  AutoAssignUtilizationRow,
  autoAssignPlanEngagements,
  buildDefaultMilestones,
  buildDefaultPreFieldworkDocs,
  findEligibleUniverseCandidates,
  hydrateEngagementWorkflow,
  UniversePlanCandidate,
} from '../utils/engagementWorkflow';

interface AuditorDirItem {
  name: string;
  role: string;
  email: string;
  skills: string;
  isActive?: boolean;
}

interface AuditeeDirItem {
  id?: string;
  unit: string;
  head: string;
  title: string;
  email: string;
  isActive?: boolean;
}

type PlanLifecycleStatus = 'Draft' | 'Submitted for approval' | 'Changes requested' | 'Approved';

interface PlanReviewHistoryEntry {
  status: PlanLifecycleStatus;
  actor: string;
  timestamp: string;
  note?: string;
}

interface PlanReviewRecord {
  status: PlanLifecycleStatus;
  submittedBy?: string;
  submittedAt?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  comments?: string;
  history?: PlanReviewHistoryEntry[];
}

const DEFAULT_AUDIT_TYPES = [
  'Financial audit',
  'Operational audit',
  'Compliance audit',
  'IT audit',
  'Thematic audit',
];

interface AnnualPlanViewProps {
  engagements: AuditEngagement[];
  allEngagements?: AuditEngagement[];
  universe: UniverseEntity[];
  userProfiles: UserProfile[];
  auditDivisionRiskScales: AuditDivisionRiskScale[];
  onSelectEngagement: (engagement: AuditEngagement) => void;
  onAddEngagement: (newEng: AuditEngagement) => void;
  onUpdateEngagement: (engagement: AuditEngagement) => void;
  onUpdateEngagementStatus: (engagementId: string, status: string) => void;
  onAutoAssignLeads?: () => void;
  onDraftFromUniverse?: () => void;
  onDraftSelectedFromUniverse?: (candidates: UniversePlanCandidate[], targetYear: number) => void;
  onBulkReplaceEngagements?: (updatedList: AuditEngagement[]) => void;
  preselectedEntityId?: string | null;
  onClearPreselectedEntity?: () => void;
  onOpenReadme?: () => void;
  canEditPlan?: boolean;
  canApprovePlan?: boolean;
}

export const AnnualPlanView: React.FC<AnnualPlanViewProps> = ({
  engagements,
  allEngagements,
  universe,
  userProfiles,
  auditDivisionRiskScales,
  onSelectEngagement,
  onAddEngagement,
  onUpdateEngagement,
  onUpdateEngagementStatus,
  onDraftSelectedFromUniverse,
  onBulkReplaceEngagements,
  preselectedEntityId,
  onClearPreselectedEntity,
  onOpenReadme,
  canEditPlan = true,
  canApprovePlan = true,
}) => {
  const [selectedYear, setSelectedYear] = useState<string>('2026');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [showNewModal, setShowNewModal] = useState<boolean>(false);
  const [newModalStep, setNewModalStep] = useState<number>(0);
  const [newModalError, setNewModalError] = useState<string | null>(null);
  const [showPlanDocModal, setShowPlanDocModal] = useState<boolean>(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [planReviewsByYear, setPlanReviewsByYear] = useState<Record<string, PlanReviewRecord>>({});
  const [planLifecycleStatus, setPlanLifecycleStatus] = useState<PlanLifecycleStatus>('Draft');
  const [showPlanReviewPanel, setShowPlanReviewPanel] = useState(false);
  const [planReviewComment, setPlanReviewComment] = useState('');
  const [showPlanChangeModal, setShowPlanChangeModal] = useState(false);
  const [planChangeReason, setPlanChangeReason] = useState('');
  const [auditorsDirectory, setAuditorsDirectory] = useState<AuditorDirItem[]>([]);
  const [auditeeDirectory, setAuditeeDirectory] = useState<AuditeeDirItem[]>([]);
  const [sizingConfigs, setSizingConfigs] = useState<SizingConfig[]>(INITIAL_SIZING);

  // Interactive Draft-from-Universe modal state
  const [showDraftModal, setShowDraftModal] = useState(false);
  const [draftSearch, setDraftSearch] = useState('');
  const [draftDivisionFilter, setDraftDivisionFilter] = useState('All');
  const [draftRiskFilter, setDraftRiskFilter] = useState('All');
  const [draftReasonFilter, setDraftReasonFilter] = useState('All');
  const [draftCategoryFilter, setDraftCategoryFilter] = useState('All');
  const [draftSelectedIds, setDraftSelectedIds] = useState<string[]>([]);

  // Interactive Auto-assign modal state
  const [showAutoAssignModal, setShowAutoAssignModal] = useState(false);
  const [autoAssignResult, setAutoAssignResult] = useState<{
    assignedCount: number;
    utilization: AutoAssignUtilizationRow[];
    snapshotBefore: AuditEngagement[];
  } | null>(null);

  const autoFilledTitleRef = useRef<string>('');
  const autoFilledHoursRef = useRef<string>('');

  useEffect(() => {
    fetchMasterData<Record<string, PlanReviewRecord>>('annual_plan_reviews', {}).then((savedMap) => {
      if (savedMap && typeof savedMap === 'object' && !Array.isArray(savedMap)) {
        setPlanReviewsByYear(savedMap);
      }
    });
    fetchSizing().then((configs) => {
      if (Array.isArray(configs) && configs.length > 0) setSizingConfigs(configs);
    });
  }, []);

  useEffect(() => {
    const dbRecord = planReviewsByYear[selectedYear];
    if (dbRecord?.status) {
      setPlanLifecycleStatus(dbRecord.status);
      return;
    }
    try {
      const saved = localStorage.getItem(`ams_annual_plan_status_${selectedYear}`);
      if (
        saved === 'Draft' ||
        saved === 'Submitted for approval' ||
        saved === 'Changes requested' ||
        saved === 'Approved'
      ) {
        setPlanLifecycleStatus(saved);
        return;
      }
    } catch {
      // local persistence may be unavailable
    }
    setPlanLifecycleStatus('Draft');
  }, [selectedYear, planReviewsByYear]);

  const savePlanLifecycleStatus = (status: PlanLifecycleStatus, explicitNote?: string) => {
    const actor = getCurrentAccountEmail();
    const nowIso = new Date().toISOString();
    const note = (explicitNote ?? planChangeReason).trim() || undefined;
    setPlanLifecycleStatus(status);

    setPlanReviewsByYear((prev) => {
      const existing = prev[selectedYear] || { status: 'Draft', history: [] };
      const nextEntry: PlanReviewHistoryEntry = {
        status,
        actor,
        timestamp: nowIso,
        ...(note ? { note } : {}),
      };
      const updatedRecord: PlanReviewRecord = {
        ...existing,
        status,
        submittedBy: status === 'Submitted for approval' ? actor : existing.submittedBy,
        submittedAt: status === 'Submitted for approval' ? nowIso : existing.submittedAt,
        reviewedBy:
          status === 'Approved' || status === 'Changes requested'
            ? actor
            : existing.reviewedBy,
        reviewedAt:
          status === 'Approved' || status === 'Changes requested'
            ? nowIso
            : existing.reviewedAt,
        comments: note ?? existing.comments,
        history: [nextEntry, ...(existing.history || [])].slice(0, 12),
      };
      const nextMap = { ...prev, [selectedYear]: updatedRecord };
      saveMasterData('annual_plan_reviews', nextMap);
      return nextMap;
    });

    try {
      localStorage.setItem(`ams_annual_plan_status_${selectedYear}`, status);
      localStorage.setItem(`ams_annual_plan_status_trail_${selectedYear}`, JSON.stringify({
        status,
        changedBy: actor,
        changedAt: nowIso,
        reason: note,
      }));
    } catch {
      // local persistence may be unavailable; the current screen remains usable.
    }
  };

  // New audit form state
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState(DEFAULT_AUDIT_TYPES[0]);
  const [auditTypes, setAuditTypes] = useState(DEFAULT_AUDIT_TYPES);
  const [auditStatuses, setAuditStatuses] = useState(['Planned', 'Scheduled', 'In progress', 'Reporting', 'Closed', 'Deferred', 'Cancelled']);
  const [newEntityId, setNewEntityId] = useState('');
  const [newAuditDivisionId, setNewAuditDivisionId] = useState('');
  const [newLikelihood, setNewLikelihood] = useState(4);
  const [newImpact, setNewImpact] = useState(5);
  const [newLead, setNewLead] = useState('');
  const [newHeadReviewer, setNewHeadReviewer] = useState('');
  const [newIndependentReviewer, setNewIndependentReviewer] = useState('Not needed');
  const [newStart, setNewStart] = useState('');
  const [newEnd, setNewEnd] = useState('');
  const [newStatus, setNewStatus] = useState('Planned');
  const [newObjectives, setNewObjectives] = useState('');
  const [newScope, setNewScope] = useState('');
  const [newCriteria, setNewCriteria] = useState('');
  const [newAddresseeName, setNewAddresseeName] = useState('');
  const [newAddresseeTitle, setNewAddresseeTitle] = useState('');
  const [newCopyFurnished, setNewCopyFurnished] = useState('');
  const [newBudgetedHours, setNewBudgetedHours] = useState('');

  useEffect(() => {
    fetchActiveMasterData('audit_types', DEFAULT_AUDIT_TYPES).then((types) => {
      if (types.length === 0) return;
      setAuditTypes(types);
      setNewCategory((current) => types.includes(current) ? current : types[0]);
    });
    fetchActiveMasterData('audit_statuses', ['Planned', 'Scheduled', 'In progress', 'Reporting', 'Closed', 'Deferred', 'Cancelled']).then((statuses) => {
      if (statuses.length === 0) return;
      setAuditStatuses(statuses);
      setNewStatus((current) => statuses.includes(current) ? current : statuses[0]);
    });
    fetchMasterData<AuditorDirItem[]>('auditors', []).then((auds) => {
      if (Array.isArray(auds)) {
        setAuditorsDirectory(auds.filter((a) => a && a.name && a.isActive !== false));
      }
    });
    fetchMasterData<AuditeeDirItem[]>('auditee_directory', []).then((dirs) => {
      if (Array.isArray(dirs)) {
        setAuditeeDirectory(dirs.filter((d) => d && d.head && d.isActive !== false));
      }
    });
  }, []);

  const activeAuditors = React.useMemo(() => {
    const map = new Map<string, { name: string; role: string; skills?: string; email?: string; canApproveHead?: boolean; canApproveIndependent?: boolean }>();
    userProfiles
      .filter(
        (u) =>
          u.accountStatus !== 'Inactive' &&
          u.accountStatus !== 'Deactivated' &&
          !(u.headerSubtitle || u.roleTitle || '').toLowerCase().includes('auditee')
      )
      .forEach((u) => {
        map.set(u.name.trim().toLowerCase(), {
          name: u.name.trim(),
          role: u.headerSubtitle || u.roleTitle || 'Auditor',
          email: u.email,
          canApproveHead: u.canApproveHead,
          canApproveIndependent: u.canApproveIndependent,
        });
      });
    auditorsDirectory.forEach((a) => {
      const key = a.name.trim().toLowerCase();
      const existing = map.get(key);
      const roleLower = (a.role || '').toLowerCase();
      map.set(key, {
        name: a.name.trim(),
        role: existing?.role || a.role || 'Auditor',
        skills: a.skills,
        email: existing?.email || a.email,
        canApproveHead:
          existing?.canApproveHead ||
          roleLower.includes('chief audit executive') ||
          roleLower.includes('head') ||
          roleLower.includes('system administrator'),
        canApproveIndependent:
          existing?.canApproveIndependent ||
          roleLower.includes('division head') ||
          roleLower.includes('supervisor') ||
          roleLower.includes('independent reviewer'),
      });
    });
    return Array.from(map.values());
  }, [userProfiles, auditorsDirectory]);

  const activeAuditees = React.useMemo(() => {
    const list: Array<{ key: string; head: string; unit: string; title: string; email?: string }> = [];
    const seen = new Set<string>();
    auditeeDirectory.forEach((dir) => {
      const key = `${dir.head.trim().toLowerCase()}|${dir.unit.trim().toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push({
          key: dir.id || key,
          head: dir.head.trim(),
          unit: dir.unit.trim(),
          title: dir.title.trim() || 'Unit Head',
          email: dir.email,
        });
      }
    });
    userProfiles
      .filter(
        (u) =>
          u.accountStatus !== 'Inactive' &&
          u.accountStatus !== 'Deactivated' &&
          (u.headerSubtitle || u.roleTitle || '').toLowerCase().includes('auditee')
      )
      .forEach((u) => {
        const unit = u.department || 'Business Unit';
        const key = `${u.name.trim().toLowerCase()}|${unit.trim().toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push({
            key: u.id,
            head: u.name.trim(),
            unit,
            title: u.roleTitle || 'Auditee Unit Head',
            email: u.email,
          });
        }
      });
    return list;
  }, [auditeeDirectory, userProfiles]);

  const activePlanReview = planReviewsByYear[selectedYear];
  const selectedLeadInfo = activeAuditors.find((a) => a.name.toLowerCase() === newLead.trim().toLowerCase());
  const selectedAddresseeInfo = activeAuditees.find((a) => a.head.toLowerCase() === newAddresseeName.trim().toLowerCase());
  const selectedNewEntity = universe.find((entity) => entity.id === newEntityId);

  const handleSelectUniverseEntity = (entityId: string) => {
    setNewEntityId(entityId);
    const entity = universe.find((e) => e.id === entityId);
    if (!entity) return;

    const matchedDivision =
      auditDivisionRiskScales.find((s) => s.id === entity.auditDivisionId) ||
      auditDivisionRiskScales.find((s) => s.name.trim().toLowerCase() === entity.division.trim().toLowerCase());
    const resolvedDivId = matchedDivision?.id || newAuditDivisionId || auditDivisionRiskScales[0]?.id || '';
    if (resolvedDivId) {
      setNewAuditDivisionId(resolvedDivId);
    }

    setNewLikelihood(entity.likelihood);
    setNewImpact(entity.impact);

    const suggestedTitle = `${entity.name} Audit`;
    if (!newTitle.trim() || newTitle === autoFilledTitleRef.current) {
      setNewTitle(suggestedTitle);
      autoFilledTitleRef.current = suggestedTitle;
    }

    const score = entity.likelihood * entity.impact;
    const riskLevel = getAuditRiskLevel(score, resolvedDivId, auditDivisionRiskScales);
    const suggestedHours = String(getAuditFieldworkWeeks(riskLevel, resolvedDivId, auditDivisionRiskScales) * 40);
    if (!newBudgetedHours.trim() || newBudgetedHours === autoFilledHoursRef.current) {
      setNewBudgetedHours(suggestedHours);
      autoFilledHoursRef.current = suggestedHours;
    }

    if (entity.defaultLead) {
      const ownerMatch = activeAuditees.find(
        (a) =>
          `${a.head} (${a.unit})`.toLowerCase() === entity.defaultLead.trim().toLowerCase() ||
          a.head.toLowerCase() === entity.defaultLead.trim().toLowerCase() ||
          entity.defaultLead.toLowerCase().includes(a.head.toLowerCase())
      );
      if (ownerMatch) {
        setNewAddresseeName(ownerMatch.head);
        setNewAddresseeTitle(ownerMatch.title);
      }
    }
  };

  useEffect(() => {
    if (!preselectedEntityId) return;
    const target = universe.find((e) => e.id === preselectedEntityId);
    if (target) {
      handleSelectUniverseEntity(target.id);
      setNewModalStep(0);
      setNewModalError(null);
      setShowNewModal(true);
    }
    onClearPreselectedEntity?.();
  }, [preselectedEntityId, universe]);

  const draftCandidates = useMemo(
    () =>
      findEligibleUniverseCandidates(
        universe,
        allEngagements ?? engagements,
        Number(selectedYear) || 2026,
        auditDivisionRiskScales
      ),
    [universe, allEngagements, engagements, selectedYear, auditDivisionRiskScales]
  );

  const filteredDraftCandidates = useMemo(() => {
    const q = draftSearch.trim().toLowerCase();
    return draftCandidates.filter((c) => {
      if (q) {
        const hay = `${c.entity.code} ${c.entity.name} ${c.entity.division} ${c.entity.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (draftDivisionFilter !== 'All' && c.entity.auditDivisionId !== draftDivisionFilter) return false;
      if (draftRiskFilter !== 'All' && c.entity.riskLevel !== draftRiskFilter) return false;
      if (draftReasonFilter !== 'All' && c.reasonTag !== draftReasonFilter) return false;
      if (draftCategoryFilter !== 'All' && c.entity.category !== draftCategoryFilter) return false;
      return true;
    });
  }, [
    draftCandidates,
    draftSearch,
    draftDivisionFilter,
    draftRiskFilter,
    draftReasonFilter,
    draftCategoryFilter,
  ]);

  const runAutoAssign = (reshuffleAll: boolean) => {
    const pool: AutoAssignPoolMember[] = activeAuditors.map((a) => ({
      name: a.name,
      role: a.role || 'Auditor',
      skills: a.skills || '',
      canApproveHead: Boolean(a.canApproveHead),
      canApproveIndependent: Boolean(a.canApproveIndependent),
      annualCapacity: 1200,
    }));
    const yearNum = Number(selectedYear) || 2026;
    const yearEngagements = engagements.filter((e) => e.year === yearNum);
    const snapshotBefore = yearEngagements.map((e) => ({ ...e }));
    const res = autoAssignPlanEngagements(
      yearEngagements,
      allEngagements ?? engagements,
      pool,
      sizingConfigs,
      getCurrentAccountEmail(),
      reshuffleAll
    );
    if (res.assignedCount > 0) {
      if (onBulkReplaceEngagements) {
        onBulkReplaceEngagements(res.updatedEngagements);
      } else {
        res.updatedEngagements.forEach((updated) => onUpdateEngagement(updated));
      }
    }
    setAutoAssignResult({
      assignedCount: res.assignedCount,
      utilization: res.utilization,
      snapshotBefore,
    });
    setShowAutoAssignModal(true);
  };

  const filteredEngagements = engagements.filter((eng) => {
    const matchesSearch =
      searchQuery.trim() === '' ||
      eng.ref.toLowerCase().includes(searchQuery.toLowerCase()) ||
      eng.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      eng.entityName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      eng.lead.toLowerCase().includes(searchQuery.toLowerCase()) ||
      eng.category.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesStatus =
      statusFilter === 'All' ||
      eng.status.toLowerCase() === statusFilter.toLowerCase();

    return matchesSearch && matchesStatus;
  });

  const getRiskBadgeColor = (level: AuditRiskLevel) => {
    switch (level) {
      case 'High':
        return 'bg-[#D97724] text-white';
      case 'Medium':
        return 'bg-[#C99E2C] text-white';
      case 'Low':
        return 'bg-[#519E66] text-white';
    }
  };

  const getStatusBadge = (status: AuditEngagement['status']) => {
    switch (status) {
      case 'Closed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#DCEFE2] text-[#1E6339]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1E6339]" />
            Closed
          </span>
        );
      case 'Reporting':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FBE7D3] text-[#B8500B]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#D97724]" />
            Reporting
          </span>
        );
      case 'In progress':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-300">
            <span className="w-1.5 h-1.5 rounded-full bg-[#492785]" />
            In progress
          </span>
        );
      case 'Scheduled':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#DCE8FB] text-[#1D4ED8]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1D4ED8]" />
            Scheduled
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-100/55 dark:bg-white/[0.08] text-slate-600 dark:text-purple-200/80 border border-slate-200/85 dark:border-purple-300/15">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
            {status}
          </span>
        );
    }
  };

  const totalBudgetedHours = engagements.reduce(
    (sum, e) => sum + (e.budgetedHours || 0),
    0
  );
  const highRiskCount = engagements.filter((e) => e.riskLevel === 'High').length;
  const assignedLeadCount = engagements.filter(
    (e) => Boolean(e.lead && e.lead.trim() && e.lead.trim().toLowerCase() !== 'unassigned')
  ).length;
  const unassignedLeadCount = Math.max(0, engagements.length - assignedLeadCount);
  const inExecutionCount = engagements.filter((e) =>
    ['Scheduled', 'In progress', 'Reporting', 'Closed'].includes(e.status)
  ).length;

  const activeWorkflowStep: 1 | 2 | 3 | 4 =
    planLifecycleStatus === 'Approved'
      ? 4
      : planLifecycleStatus === 'Submitted for approval'
      ? 3
      : engagements.length === 0
      ? 1
      : unassignedLeadCount > 0
      ? 2
      : 3;

  const planStatusTextClass =
    planLifecycleStatus === 'Approved'
      ? 'text-emerald-700 dark:text-emerald-300'
      : planLifecycleStatus === 'Submitted for approval'
      ? 'text-amber-700 dark:text-amber-300'
      : planLifecycleStatus === 'Changes requested'
      ? 'text-orange-700 dark:text-orange-300'
      : 'text-slate-700 dark:text-purple-100';

  const availableAuditStatuses = [...new Set([...auditStatuses, ...engagements.map((engagement) => engagement.status)])];
  const statusFilterTabs = [
    { id: "All", label: `All ${engagements.length > 0 ? `(${engagements.length})` : ""}`.trim() },
    ...availableAuditStatuses.map((status) => ({
      id: status,
      label: `${status} ${engagements.filter((engagement) => engagement.status === status).length}`,
    })),
  ];

  const displayedEngagements = filteredEngagements;

  const newAuditSections: FormSectionDef[] = [
    {
      id: 'details',
      label: 'Engagement Details',
      description: 'Define the audit title, classification, auditable entity, and owning audit division.',
    },
    {
      id: 'team',
      label: 'Team & Notification',
      description: 'Assign engagement lead, reviewers, and notification addressees.',
    },
    {
      id: 'scope',
      label: 'Risk, Hours & Scope',
      description: 'Score inherent risk, allocate budgeted hours, and define audit objectives, scope, and criteria.',
    },
    {
      id: 'schedule',
      label: 'Dates & Record Trail',
      description: 'Set planned start and end dates and review the creation audit trail before saving.',
    },
  ];

  const handleNewModalBeforeNext = (step: number): boolean => {
    setNewModalError(null);
    if (step === 0) {
      if (!newTitle.trim() || !newEntityId || !newAuditDivisionId) {
        setNewModalError('Complete Audit Title, Audit Universe Entity, and Audit Division before continuing.');
        return false;
      }
    } else if (step === 1) {
      if (!newLead || !newHeadReviewer || !newIndependentReviewer || !newAddresseeName.trim() || !newAddresseeTitle.trim()) {
        setNewModalError('Select Engagement Lead, Reviewers, and complete Notification Addressee details.');
        return false;
      }
    } else if (step === 2) {
      const hours = Number(newBudgetedHours);
      if (!Number.isFinite(hours) || hours <= 0 || !newObjectives.trim() || !newScope.trim() || !newCriteria.trim()) {
        setNewModalError('Enter valid Budgeted Hours (> 0) and complete Objectives, Scope, and Criteria.');
        return false;
      }
    }
    return true;
  };

  const handleCreateAudit = (e: React.FormEvent) => {
    e.preventDefault();
    setNewModalError(null);
    const selectedEntity = universe.find((entity) => entity.id === newEntityId);
    const startTime = Date.parse(`${newStart}T00:00:00Z`);
    const endTime = Date.parse(`${newEnd}T00:00:00Z`);
    const budgetedHours = Number(newBudgetedHours);

    if (!newTitle.trim() || !selectedEntity || !newAuditDivisionId) {
      setNewModalStep(0);
      setNewModalError('Complete Audit Title, Audit Universe Entity, and Audit Division before creating.');
      return;
    }
    if (!newLead || !newHeadReviewer || !newIndependentReviewer || !newAddresseeName.trim() || !newAddresseeTitle.trim()) {
      setNewModalStep(1);
      setNewModalError('Assign Engagement Lead, Reviewers, and Notification Addressee details.');
      return;
    }
    if (!Number.isFinite(budgetedHours) || budgetedHours <= 0 || !newObjectives.trim() || !newScope.trim() || !newCriteria.trim()) {
      setNewModalStep(2);
      setNewModalError('Enter valid Budgeted Hours and complete Objectives, Scope, and Criteria.');
      return;
    }
    if (!newStart || !newEnd || !Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime < startTime) {
      setNewModalStep(3);
      setNewModalError('Provide valid Start Date and End Date (End Date must be on or after Start Date).');
      return;
    }
    const score = newLikelihood * newImpact;
    const riskLevel = getAuditRiskLevel(score, newAuditDivisionId, auditDivisionRiskScales);
    const fieldworkWeeks = getAuditFieldworkWeeks(riskLevel, newAuditDivisionId, auditDivisionRiskScales);
    const refPool = allEngagements ?? engagements;
    const yearNum = Number(selectedYear);
    const ref = nextUniqueYearIdentifier(refPool, 'AE', yearNum);
    const seqMatch = ref.match(/(\d+)$/);
    const nextNum = seqMatch ? Number(seqMatch[1]) : refPool.length + 1;
    const candidateId = ref.toLowerCase();
    const idExists = refPool.some((item) => item.id.toLowerCase() === candidateId);

    const createdBase: AuditEngagement = {
      id: idExists ? `${candidateId}-${Date.now()}` : candidateId,
      ref,
      year: yearNum,
      title: newTitle.trim(),
      category: newCategory,
      department: newCategory,
      auditDivisionId: newAuditDivisionId,
      entityName: selectedEntity.name,
      likelihood: newLikelihood,
      impact: newImpact,
      riskScore: score,
      riskLevel,
      lead: newLead,
      headReviewer: newHeadReviewer,
      independentReviewer: newIndependentReviewer,
      startDate: newStart,
      endDate: newEnd,
      objectives: newObjectives.trim(),
      scope: newScope.trim(),
      criteria: newCriteria.trim(),
      addresseeName: newAddresseeName.trim(),
      addresseeTitle: newAddresseeTitle.trim(),
      copyFurnished: newCopyFurnished.trim(),
      durationDays: Math.floor((endTime - startTime) / 86_400_000) + 1,
      budgetedHours,
      status: newStatus,
      readyRatio: '0/9 ready',
      lifecycleStage: 1,
      fieldworkPct: 0,
      fieldworkDayCurrent: 0,
      fieldworkDayTotal: fieldworkWeeks * 5,
      reportStatus: 'Draft',
      reportRef: `IA-${selectedYear}-${String(nextNum).padStart(3, '0')}-RPT`,
      executiveSummary: newObjectives.trim(),
      addedBy: getCurrentAccountEmail(),
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
      workingNotes: [],
      findings: [],
      timelineActivities: [],
      files: [],
      activityLog: [
        {
          id: createActivityLogId(),
          timestamp: new Date().toLocaleString('en-GB'),
          actor: newLead,
          action: `${ref} added to Annual Audit Plan ${selectedYear}`,
        },
      ],
    };

    const created = hydrateEngagementWorkflow({
      ...createdBase,
      preFieldworkDocs: buildDefaultPreFieldworkDocs(createdBase),
      workflowMilestones: buildDefaultMilestones(createdBase),
    });

    onAddEngagement(created);
    setNewTitle('');
    setNewEntityId('');
    setNewAuditDivisionId('');
    setNewHeadReviewer('');
    setNewIndependentReviewer('Not needed');
    setNewStart('');
    setNewEnd('');
    setNewObjectives('');
    setNewScope('');
    setNewCriteria('');
    setNewAddresseeName('');
    setNewAddresseeTitle('');
    setNewCopyFurnished('');
    setNewBudgetedHours('');
    setNewModalStep(0);
    setNewModalError(null);
    setShowNewModal(false);
    setBannerMessage(`Added ${created.ref} (${created.title}) to Annual Plan ${selectedYear}.`);
  };

  const isPlanLocked =
    planLifecycleStatus === 'Approved' || planLifecycleStatus === 'Submitted for approval';
  const canEditRows = canEditPlan && !isPlanLocked;

  const workflowSteps = [
    { id: 1 as const, label: '1. Scope plan', detail: `${engagements.length} scheduled` },
    {
      id: 2 as const,
      label: '2. Assign leads',
      detail: engagements.length === 0 ? 'Pending' : `${assignedLeadCount}/${engagements.length} assigned`,
    },
    { id: 3 as const, label: '3. AuditCom approval', detail: planLifecycleStatus },
    { id: 4 as const, label: '4. Execute fieldwork', detail: `${inExecutionCount} active / closed` },
  ];

  return (
    <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
      {/* Clean Top Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[19px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
            Annual audit plan {selectedYear}
          </h2>
          <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5 tabular-nums">
            {engagements.length} {engagements.length === 1 ? 'engagement' : 'engagements'} ·{' '}
            {totalBudgetedHours.toLocaleString()} budgeted hours · {highRiskCount} high-risk · Status:{' '}
            <strong className={planStatusTextClass}>{planLifecycleStatus}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenReadme && (
            <button
              type="button"
              onClick={onOpenReadme}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-700 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#492785] dark:text-purple-300" />
              <span>How this works</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowPlanDocModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-[#492785] dark:text-purple-300" />
            <span>Plan document</span>
          </button>
        </div>
      </div>

      {/* Clear Linear Progress Stepper + Contextual Next-Action Bar */}
      <div className="mt-5 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/55 dark:bg-white/[0.03] divide-y divide-slate-200/80 dark:divide-purple-300/15">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/75 dark:divide-purple-300/15">
          {workflowSteps.map((step) => {
            const isCurrent = activeWorkflowStep === step.id;
            const isDone =
              step.id === 1
                ? engagements.length > 0 && activeWorkflowStep > 1
                : step.id === 2
                ? engagements.length > 0 && unassignedLeadCount === 0 && activeWorkflowStep > 2
                : step.id === 3
                ? planLifecycleStatus === 'Approved'
                : false;
            return (
              <div
                key={step.id}
                className={`px-4 py-3 ${
                  isCurrent ? 'bg-purple-50/70 dark:bg-purple-500/15' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-bold">
                  <span className={isCurrent ? 'text-[#492785] dark:text-purple-200' : 'text-slate-800 dark:text-purple-100'}>
                    {step.label}
                  </span>
                  {isDone && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  )}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-0.5 tabular-nums">
                  {step.detail}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-700 dark:text-purple-200 max-w-2xl">
            <strong className="text-slate-900 dark:text-purple-50">Next step: </strong>
            {planLifecycleStatus === 'Approved'
              ? 'This annual plan is approved. Click Open on any engagement row below to work in Fieldwork, or request a plan change if scope updates are needed.'
              : planLifecycleStatus === 'Submitted for approval'
              ? 'Submitted to the Audit Committee for approval. Plan editing is locked until approved or returned.'
              : planLifecycleStatus === 'Changes requested'
              ? 'Updates were requested during review. Adjust your audits or leads below, then re-submit for approval.'
              : engagements.length === 0
              ? 'Start by adding audits from the Audit Universe or scheduling a new engagement.'
              : unassignedLeadCount > 0
              ? `${unassignedLeadCount} ${unassignedLeadCount === 1 ? 'audit still needs' : 'audits still need'} an Engagement Lead. Assign leads before submitting for approval.`
              : 'All leads are assigned. Submit the Annual Plan to the Audit Committee for approval.'}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(planLifecycleStatus === 'Draft' || planLifecycleStatus === 'Changes requested') && canEditPlan && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setDraftSearch('');
                    setDraftDivisionFilter('All');
                    setDraftRiskFilter('All');
                    setDraftReasonFilter('All');
                    setDraftCategoryFilter('All');
                    setDraftSelectedIds(draftCandidates.slice(0, 6).map((c) => c.entity.id));
                    setShowDraftModal(true);
                  }}
                  className="px-3 py-1.5 bg-white/90 dark:bg-[#1B1330]/90 hover:bg-purple-50 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 cursor-pointer whitespace-nowrap"
                >
                  Draft from universe
                </button>
                {engagements.length > 0 && (
                  <button
                    type="button"
                    onClick={() => runAutoAssign(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/90 dark:bg-[#1B1330]/90 hover:bg-purple-50 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#492785] dark:text-purple-300" />
                    <span>Auto-assign auditors</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setNewModalStep(0);
                    setNewModalError(null);
                    setShowNewModal(true);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-white/90 dark:bg-[#1B1330]/90 hover:bg-purple-50 dark:hover:bg-white/10 text-[#492785] dark:text-purple-200 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New audit</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    savePlanLifecycleStatus('Submitted for approval', 'Submitted to Audit Committee for annual plan review.');
                    setShowPlanReviewPanel(true);
                    setBannerMessage('Annual Audit Plan submitted to the Audit Committee for review & approval.');
                  }}
                  className="px-3.5 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
                >
                  {planLifecycleStatus === 'Changes requested' ? 'Re-submit for approval' : 'Submit for approval'}
                </button>
              </>
            )}

            {planLifecycleStatus === 'Submitted for approval' && canApprovePlan && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    savePlanLifecycleStatus('Approved', 'Approved by the Audit Committee.');
                    setShowPlanReviewPanel(true);
                    setBannerMessage('Annual Audit Plan approved by the Audit Committee. Review record remains visible below.');
                  }}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
                >
                  Committee approve
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlanChangeReason('');
                    setShowPlanChangeModal(true);
                  }}
                  className="px-3 py-1.5 bg-white/90 dark:bg-[#1B1330]/90 border border-amber-300 text-amber-800 dark:text-amber-200 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
                >
                  Return for changes
                </button>
              </>
            )}

            {planLifecycleStatus === 'Approved' && (canEditPlan || canApprovePlan) && (
              <button
                type="button"
                onClick={() => {
                  setPlanChangeReason('');
                  setShowPlanChangeModal(true);
                }}
                className="px-3 py-1.5 bg-white/90 dark:bg-[#1B1330]/90 hover:bg-purple-50 dark:hover:bg-white/10 border border-slate-300/90 dark:border-purple-300/25 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
              >
                Request plan change
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setPlanReviewComment('');
                setShowPlanReviewPanel((prev) => !prev);
              }}
              className="px-3 py-1.5 bg-white/90 dark:bg-[#1B1330]/90 hover:bg-purple-50 dark:hover:bg-white/10 text-slate-700 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 cursor-pointer whitespace-nowrap"
            >
              {showPlanReviewPanel ? 'Hide review log' : 'Review log'}
            </button>
          </div>
        </div>
      </div>

      {/* Persistent Annual Plan Review & Approval Record (stays visible even once Approved) */}
      {(showPlanReviewPanel || planLifecycleStatus !== 'Draft' || Boolean(activePlanReview?.history?.length)) && (
        <div className="mt-4 p-4 rounded-lg border border-purple-200/80 dark:border-purple-300/20 bg-purple-50/55 dark:bg-purple-500/10 text-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-slate-900 dark:text-purple-50">
                  Annual Plan {selectedYear} — Review &amp; Approval Record
                </span>
                <span className="text-slate-400 dark:text-purple-300/40">·</span>
                <span className={`font-bold ${planStatusTextClass}`}>
                  {planLifecycleStatus}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-purple-200/80 tabular-nums">
                {engagements.length} engagements · {totalBudgetedHours.toLocaleString()} budgeted hrs
                {activePlanReview?.submittedBy ? ` · Submitted by ${activePlanReview.submittedBy}` : ''}
                {activePlanReview?.reviewedBy ? ` · Reviewed by ${activePlanReview.reviewedBy} (${formatAuditDate(activePlanReview.reviewedAt)})` : ''}
              </p>
              {activePlanReview?.comments && (
                <p className="text-[11px] text-slate-700 dark:text-purple-100">
                  Latest review note: <strong>{activePlanReview.comments}</strong>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {planLifecycleStatus === 'Approved' && (
                <button
                  type="button"
                  onClick={() => {
                    savePlanLifecycleStatus('Submitted for approval', 'Re-opened for Committee review.');
                    setShowPlanReviewPanel(true);
                    setBannerMessage(`Annual Audit Plan ${selectedYear} re-opened for Committee review.`);
                  }}
                  className="px-3 py-1.5 bg-white/90 dark:bg-[#1B1330]/90 hover:bg-purple-50 border border-slate-300/90 dark:border-purple-300/25 text-slate-800 dark:text-purple-100 font-semibold rounded-md cursor-pointer"
                >
                  Re-open for review
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowPlanReviewPanel((prev) => !prev)}
                className="px-3 py-1.5 bg-white/90 dark:bg-[#1B1330]/90 hover:bg-purple-50 border border-slate-300/90 dark:border-purple-300/25 text-[#492785] dark:text-purple-200 font-semibold rounded-md cursor-pointer"
              >
                {showPlanReviewPanel ? 'Hide review details' : 'View review details'}
              </button>
            </div>
          </div>

          {showPlanReviewPanel && (
            <div className="pt-3 border-t border-purple-200/70 dark:border-purple-300/15 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={planReviewComment}
                  onChange={(e) => setPlanReviewComment(e.target.value)}
                  placeholder="Optional Committee / CAE review note..."
                  className="flex-1 min-w-[220px] px-3 py-1.5 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-slate-900 dark:text-purple-50"
                />
                {planLifecycleStatus !== 'Approved' && (
                  <button
                    type="button"
                    onClick={() => {
                      savePlanLifecycleStatus('Approved', planReviewComment.trim() || 'Reviewed and approved.');
                      setPlanReviewComment('');
                      setBannerMessage(`Annual Audit Plan ${selectedYear} approved and retained in review log.`);
                    }}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-md cursor-pointer"
                  >
                    Approve annual plan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    savePlanLifecycleStatus('Changes requested', planReviewComment.trim() || 'Returned for plan updates.');
                    setPlanReviewComment('');
                    setBannerMessage(`Annual Audit Plan ${selectedYear} returned for revisions.`);
                  }}
                  className="px-3 py-1.5 bg-white/90 dark:bg-[#1B1330]/90 border border-amber-300 text-amber-800 dark:text-amber-200 font-semibold rounded-md cursor-pointer"
                >
                  Return for changes
                </button>
              </div>

              {activePlanReview?.history && activePlanReview.history.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                    Review history ({selectedYear})
                  </div>
                  <div className="divide-y divide-purple-200/50 dark:divide-purple-300/10 bg-white/70 dark:bg-[#1B1330]/70 rounded-md border border-purple-200/60 dark:border-purple-300/15 px-3">
                    {activePlanReview.history.slice(0, 5).map((entry, idx) => (
                      <div key={`${entry.timestamp}-${idx}`} className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div>
                          <strong className="text-slate-900 dark:text-purple-50">{entry.status}</strong>
                          <span className="text-slate-600 dark:text-purple-200/80"> · {entry.actor}</span>
                          {entry.note && <span className="text-slate-500 dark:text-purple-300/75"> — {entry.note}</span>}
                        </div>
                        <span className="font-mono-tabular text-slate-500 dark:text-purple-300/75">
                          {formatAuditDate(entry.timestamp)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {bannerMessage && (
        <div className="mt-4 px-3.5 py-2.5 bg-purple-50/85 dark:bg-purple-500/15 border border-purple-200 rounded-md flex items-center justify-between text-xs text-purple-950 dark:text-purple-100">
          <span>{bannerMessage}</span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-purple-700 dark:text-purple-300 hover:text-purple-950 font-semibold ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Status Filter Bar */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-1 min-w-[280px]">
          <select
            aria-label="Select plan year"
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
          >
            <option value="2026">2026</option>
            <option value="2027">2027</option>
            <option value="2025">2025</option>
          </select>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ref, audit, entity, lead"
            className="w-full max-w-lg px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 placeholder:text-slate-400 focus:outline-none focus:border-[#492785]"
          />
        </div>

        {/* Dynamic Status Filter Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {statusFilterTabs.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                    : 'bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-slate-700 dark:text-purple-200 border-slate-300/90 dark:border-purple-300/25 hover:bg-purple-50/70 dark:hover:bg-white/10'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Clean 7-Column Engagements Table */}
      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
              <th className="py-2.5 pr-4">REF &amp; AUDIT</th>
              <th className="py-2.5 px-4">ENTITY &amp; RISK</th>
              <th className="py-2.5 px-4">DIVISION &amp; LEAD</th>
              <th className="py-2.5 px-4">SCHEDULE</th>
              <th className="py-2.5 px-4">STATUS</th>
              <th className="py-2.5 px-4">RECORD</th>
              <th className="py-2.5 pl-4 text-right">FIELDWORK</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-[13px]">
            {displayedEngagements.map((eng, index) => {
              const identifier = normalizeYearIdentifier(eng.ref, 'AE', eng.year, index + 1);
              const divisionName =
                auditDivisionRiskScales.find((s) => s.id === eng.auditDivisionId)?.name ||
                eng.department ||
                'Unassigned';
              return (
                <tr
                  key={eng.id || eng.ref}
                  onClick={() => onSelectEngagement(eng)}
                  className="hover:bg-purple-50/40 dark:hover:bg-white/[0.04] transition-colors cursor-pointer group"
                >
                  <td className="py-3.5 pr-4 align-top">
                    <div className="font-mono-tabular text-[11px] font-semibold text-[#492785] dark:text-purple-300">
                      {identifier}
                    </div>
                    <div className="font-bold text-slate-900 dark:text-purple-50 group-hover:text-[#492785] dark:group-hover:text-purple-300 transition-colors mt-0.5">
                      {eng.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">{eng.category}</div>
                  </td>

                  <td className="py-3.5 px-4 align-top">
                    <div className="text-slate-800 dark:text-purple-100 font-medium">{eng.entityName}</div>
                    <div className="flex items-center gap-2 mt-1">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-mono-tabular font-bold ${getRiskBadgeColor(
                          eng.riskLevel
                        )}`}
                      >
                        {eng.likelihood}×{eng.impact}={eng.riskScore}
                      </span>
                      <span className="text-xs text-slate-600 dark:text-purple-200/80">{eng.riskLevel}</span>
                    </div>
                  </td>

                  <td className="py-3.5 px-4 align-top" onClick={(event) => event.stopPropagation()}>
                    {canEditRows ? (
                      <div className="space-y-1.5">
                        <select
                          aria-label={`Audit division for ${eng.ref}`}
                          value={eng.auditDivisionId || ''}
                          onChange={(event) => {
                            const auditDivisionId = event.target.value || undefined;
                            const riskLevel = getAuditRiskLevel(eng.riskScore, auditDivisionId, auditDivisionRiskScales);
                            const fieldworkWeeks = getAuditFieldworkWeeks(riskLevel, auditDivisionId, auditDivisionRiskScales);
                            onUpdateEngagement({
                              ...eng,
                              auditDivisionId,
                              riskLevel,
                              fieldworkDayTotal: fieldworkWeeks * 5,
                              modifiedBy: getCurrentAccountEmail(),
                              modifiedAt: new Date().toISOString(),
                            });
                          }}
                          className="w-full max-w-48 px-2 py-1 bg-white/80 dark:bg-[#1B1330]/80 border border-slate-300/90 dark:border-purple-300/25 rounded text-[11px] text-slate-700 dark:text-purple-200"
                        >
                          <option value="">Division: Unassigned</option>
                          {auditDivisionRiskScales.map((scale) => (
                            <option key={scale.id} value={scale.id}>{scale.name}</option>
                          ))}
                        </select>
                        <select
                          aria-label={`Engagement lead for ${eng.ref}`}
                          value={eng.lead || ''}
                          onChange={(event) => {
                            onUpdateEngagement({
                              ...eng,
                              lead: event.target.value,
                              modifiedBy: getCurrentAccountEmail(),
                              modifiedAt: new Date().toISOString(),
                            });
                          }}
                          className="w-full max-w-48 px-2 py-1 bg-white/80 dark:bg-[#1B1330]/80 border border-slate-300/90 dark:border-purple-300/25 rounded text-[11px] text-slate-800 dark:text-purple-100"
                        >
                          <option value="">Lead: Unassigned</option>
                          {eng.lead && !activeAuditors.some((a) => a.name === eng.lead) && (
                            <option value={eng.lead}>{eng.lead}</option>
                          )}
                          {activeAuditors.map((auditor) => (
                            <option key={auditor.name} value={auditor.name}>
                              {auditor.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div>
                        <div className="text-xs font-semibold text-slate-800 dark:text-purple-100">
                          {eng.lead || 'Unassigned'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-0.5">
                          {divisionName}
                        </div>
                      </div>
                    )}
                  </td>

                  <td className="py-3.5 px-4 align-top tabular-nums">
                    <div className="text-xs text-slate-900 dark:text-purple-50 font-medium whitespace-nowrap">
                      {formatDateForDisplay(eng.startDate)} – {formatDateForDisplay(eng.endDate)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-0.5">
                      {eng.durationDays} days · {(eng.budgetedHours || 0).toLocaleString()} hrs
                    </div>
                  </td>

                  <td className="py-3.5 px-4 align-top" onClick={(event) => event.stopPropagation()}>
                    <div className="flex flex-col items-start gap-1">
                      {canEditRows ? (
                        <select
                          aria-label={`Audit status for ${eng.ref}`}
                          value={eng.status}
                          onChange={(event) => onUpdateEngagementStatus(eng.id, event.target.value)}
                          className="max-w-36 px-2 py-1 bg-white/80 dark:bg-[#1B1330]/80 border border-slate-300/90 dark:border-purple-300/25 rounded text-[11px] font-medium text-slate-800 dark:text-purple-100"
                        >
                          {[...new Set([...auditStatuses, eng.status])].map((status) => (
                            <option key={status} value={status}>{status}</option>
                          ))}
                        </select>
                      ) : (
                        getStatusBadge(eng.status)
                      )}
                      <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-purple-300/75">
                        {eng.readyRatio || '0/9 ready'}
                      </span>
                    </div>
                  </td>

                  <td className="py-3.5 px-4 align-top text-[11px] text-slate-600 dark:text-purple-200/80">
                    <div className="truncate max-w-44" title={eng.addedBy || '—'}>
                      {eng.addedBy || '—'}
                    </div>
                    <div className="text-slate-500 dark:text-purple-300/65 mt-0.5 whitespace-nowrap">
                      {formatAuditDate(eng.modifiedAt)}
                    </div>
                  </td>

                  <td className="py-3.5 pl-4 align-top text-right">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelectEngagement(eng);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white/85 dark:bg-white/10 hover:bg-[#492785] hover:text-white dark:hover:bg-purple-500 border border-slate-300/85 dark:border-purple-300/20 text-[11px] font-semibold text-[#492785] dark:text-purple-200 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>Open</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              );
            })}

            {displayedEngagements.length === 0 && (
              <tr>
                <td colSpan={7} className="py-12 text-center">
                  <div className="flex flex-col items-center justify-center max-w-md mx-auto">
                    <div className="w-12 h-12 rounded-full bg-purple-100/55 dark:bg-white/[0.08] flex items-center justify-center text-slate-400 dark:text-purple-300/55 mb-3">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                    </div>
                    {engagements.length === 0 ? (
                      <>
                        <p className="text-sm font-semibold text-slate-800 dark:text-purple-100">No audit engagements visible</p>
                        <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1 mb-4">
                          {canEditPlan
                            ? 'Create a new engagement or draft overdue entities from your Audit Universe to start this plan.'
                            : 'Only engagements created by or assigned to your account appear here.'}
                        </p>
                        {canEditPlan && (
                          <button
                            type="button"
                            onClick={() => {
                              setNewModalStep(0);
                              setNewModalError(null);
                              setShowNewModal(true);
                            }}
                            className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
                          >
                            + Plan First Audit
                          </button>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-purple-300/75">No audit engagements match your current filter criteria.</p>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Modal: New Audit (4-Page Sectioned Form) */}
      {showNewModal && (
        <SectionedModalForm
          title="Schedule New Audit Engagement"
          subtitle={`Adds a new risk-scored audit engagement to Annual Plan ${selectedYear} (Stage 01).`}
          sections={newAuditSections}
          currentStep={newModalStep}
          onStepChange={(step) => {
            setNewModalError(null);
            setNewModalStep(step);
          }}
          onBeforeNext={handleNewModalBeforeNext}
          onClose={() => {
            setNewModalError(null);
            setShowNewModal(false);
          }}
          onSubmit={handleCreateAudit}
          submitLabel="Create engagement"
          maxWidthClass="max-w-2xl"
          error={newModalError}
        >
          {newModalStep === 0 && (
            <div className="space-y-3.5">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Audit Title *
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Bancassurance Fee Reconciliation Audit"
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Audit Type *
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  >
                    {auditTypes.map((type) => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Audit Status *
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  >
                    {auditStatuses.map((status) => (
                      <option key={status} value={status}>{status}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Audit Universe Entity *
                </label>
                <select
                  value={newEntityId}
                  onChange={(e) => handleSelectUniverseEntity(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                >
                  <option value="">Select an audited entity</option>
                  {universe.map((entity) => (
                    <option key={entity.id} value={entity.id}>{entity.code} · {entity.name}</option>
                  ))}
                </select>
                {selectedNewEntity && (
                  <div className="mt-1.5 px-2.5 py-1.5 rounded bg-purple-50/75 dark:bg-purple-500/10 border border-purple-200/75 dark:border-purple-300/20 text-[11px] text-slate-700 dark:text-purple-200 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>Division: <strong>{selectedNewEntity.division}</strong></span>
                    <span>Inherent Risk: <strong>{selectedNewEntity.likelihood}×{selectedNewEntity.impact}={selectedNewEntity.riskScore} ({selectedNewEntity.riskLevel})</strong></span>
                    {selectedNewEntity.defaultLead && <span>Process Owner: <strong>{selectedNewEntity.defaultLead}</strong></span>}
                  </div>
                )}
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Audit Division *
                </label>
                <select
                  value={newAuditDivisionId}
                  onChange={(e) => setNewAuditDivisionId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                >
                  <option value="">Select audit division</option>
                  {auditDivisionRiskScales.map((scale) => (
                    <option key={scale.id} value={scale.id}>{scale.name}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {newModalStep === 1 && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Engagement Lead *
                  </label>
                  <select
                    value={newLead}
                    onChange={(e) => setNewLead(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  >
                    <option value="">Select lead</option>
                    {activeAuditors.map((aud) => (
                      <option key={aud.name} value={aud.name}>{aud.name} — {aud.role}</option>
                    ))}
                  </select>
                  {selectedLeadInfo && (
                    <p className="text-[10.5px] text-slate-500 dark:text-purple-300/75 mt-1">
                      {selectedLeadInfo.role}{selectedLeadInfo.skills ? ` · ${selectedLeadInfo.skills}` : ''}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Head Reviewer *
                  </label>
                  <select
                    value={newHeadReviewer}
                    onChange={(e) => setNewHeadReviewer(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  >
                    <option value="">Select head reviewer</option>
                    {activeAuditors
                      .filter((aud) => aud.canApproveHead)
                      .map((aud) => (
                        <option key={aud.name} value={aud.name}>{aud.name} — {aud.role}</option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Independent Reviewer *
                  </label>
                  <select
                    value={newIndependentReviewer}
                    onChange={(e) => setNewIndependentReviewer(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  >
                    <option value="Not needed">Not needed</option>
                    {activeAuditors
                      .filter((aud) => aud.canApproveIndependent)
                      .map((aud) => (
                        <option key={aud.name} value={aud.name}>{aud.name} — {aud.role}</option>
                      ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Notification Addressee *
                  </label>
                  <select
                    value={newAddresseeName}
                    onChange={(e) => {
                      const selectedName = e.target.value;
                      setNewAddresseeName(selectedName);
                      const match = activeAuditees.find(
                        (a) => a.head.toLowerCase() === selectedName.trim().toLowerCase()
                      );
                      if (match) {
                        setNewAddresseeTitle(match.title);
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  >
                    <option value="">Select addressee</option>
                    {newAddresseeName && !activeAuditees.some((a) => a.head === newAddresseeName) && (
                      <option value={newAddresseeName}>{newAddresseeName}</option>
                    )}
                    {activeAuditees.map((a) => (
                      <option key={a.key} value={a.head}>
                        {a.head} — {a.unit}
                      </option>
                    ))}
                  </select>
                  {selectedAddresseeInfo && (
                    <p className="text-[10.5px] text-slate-500 dark:text-purple-300/75 mt-1">
                      Unit: <strong>{selectedAddresseeInfo.unit}</strong>
                      {selectedAddresseeInfo.email ? ` · ${selectedAddresseeInfo.email}` : ''}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Addressee Title * <span className="text-[10.5px] font-normal text-slate-500 dark:text-purple-300/75">(auto-lookup)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={newAddresseeTitle}
                    onChange={(e) => setNewAddresseeTitle(e.target.value)}
                    placeholder="Auto-filled when addressee is selected"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="block font-semibold text-slate-700 dark:text-purple-200">
                    Copy Furnished
                  </label>
                  <select
                    aria-label="Quick add copy furnished recipient"
                    value=""
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setNewCopyFurnished((prev) => {
                        const existing = prev.split(/[\n;]+/).map((s) => s.trim()).filter(Boolean);
                        if (existing.some((item) => item.toLowerCase() === val.toLowerCase())) return prev;
                        return [...existing, val].join('; ');
                      });
                    }}
                    className="px-2 py-1 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-[11px] text-slate-800 dark:text-purple-100"
                  >
                    <option value="">+ Add recipient from directory...</option>
                    <option value="President & Chief Executive Officer">President &amp; Chief Executive Officer</option>
                    <option value="Chair, Board Audit Committee">Chair, Board Audit Committee</option>
                    {activeAuditees.map((a) => (
                      <option key={`cc-auditee-${a.key}`} value={`${a.head} – ${a.title}`}>
                        {a.head} – {a.title} ({a.unit})
                      </option>
                    ))}
                    {activeAuditors.map((aud) => (
                      <option key={`cc-auditor-${aud.name}`} value={`${aud.name} – ${aud.role}`}>
                        {aud.name} – {aud.role}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={newCopyFurnished}
                  onChange={(e) => setNewCopyFurnished(e.target.value)}
                  placeholder="Optional recipients to receive copies of the engagement notice"
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
            </div>
          )}

          {newModalStep === 2 && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Likelihood (1–5) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={newLikelihood}
                    onChange={(e) => setNewLikelihood(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md tabular-nums focus:outline-none focus:border-[#492785]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Impact (1–5) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={newImpact}
                    onChange={(e) => setNewImpact(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md tabular-nums focus:outline-none focus:border-[#492785]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Budgeted Hours *
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={newBudgetedHours}
                    onChange={(e) => setNewBudgetedHours(e.target.value)}
                    placeholder="e.g. 160"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md tabular-nums focus:outline-none focus:border-[#492785]"
                  />
                </div>
              </div>
              <div className="px-3 py-2 rounded-lg bg-purple-50/75 dark:bg-purple-500/10 border border-purple-200/80 dark:border-purple-300/20 flex items-center justify-between text-xs">
                <span className="font-semibold text-[#492785] dark:text-purple-300">
                  Computed Inherent Risk Score
                </span>
                <span className="font-bold tabular-nums text-slate-900 dark:text-purple-50">
                  {newLikelihood} × {newImpact} = {newLikelihood * newImpact} ({getAuditRiskLevel(newLikelihood * newImpact, newAuditDivisionId, auditDivisionRiskScales)})
                </span>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Objectives *
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={newObjectives}
                  onChange={(e) => setNewObjectives(e.target.value)}
                  placeholder="Describe the primary assurance objectives for this engagement"
                  className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Scope *
                  </label>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={newScope}
                    onChange={(e) => setNewScope(e.target.value)}
                    placeholder="In-scope systems, periods, or locations"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Criteria *
                  </label>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={newCriteria}
                    onChange={(e) => setNewCriteria(e.target.value)}
                    placeholder="Applicable BSP circulars, policies, or standards"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>
              </div>
            </div>
          )}

          {newModalStep === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Start Date *
                  </label>
                  <input
                    type="date"
                    max={newEnd || undefined}
                    value={newStart}
                    onChange={(e) => setNewStart(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    End Date *
                  </label>
                  <input
                    type="date"
                    min={newStart || undefined}
                    value={newEnd}
                    onChange={(e) => setNewEnd(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                  />
                </div>
              </div>

              <AuditTrailSection
                summaryTitle="Engagement summary"
                summaryItems={[
                  { label: 'Audit Title', value: newTitle.trim() || '—' },
                  {
                    label: 'Entity',
                    value: universe.find((e) => e.id === newEntityId)?.name || '—',
                  },
                  {
                    label: 'Lead / Head Reviewer',
                    value: [newLead, newHeadReviewer].filter(Boolean).join(' · ') || '—',
                  },
                  {
                    label: 'Risk & Hours',
                    value: `${newLikelihood * newImpact} (${getAuditRiskLevel(newLikelihood * newImpact, newAuditDivisionId, auditDivisionRiskScales)}) · ${newBudgetedHours || 0} hrs`,
                  },
                ]}
                trailItems={[
                  { label: 'Plan Year', value: selectedYear },
                  { label: 'Lifecycle Stage', value: 'Stage 01 · Planning & Risk Assessment' },
                  { label: 'Created By', value: getCurrentAccountEmail() },
                  { label: 'Last Modified By', value: getCurrentAccountEmail() },
                  { label: 'Last Modified Date', value: 'Recorded upon creation' },
                ]}
              />
            </div>
          )}
        </SectionedModalForm>
      )}

      {showPlanChangeModal && (
        <ModalPortal>
          <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 z-[70]">
            <div className="bg-white/95 dark:bg-[#1B1330]/95 backdrop-blur-2xl rounded-xl border border-white/80 dark:border-purple-300/20 shadow-2xl max-w-lg w-full p-5">
              <h3 className="text-base font-bold text-slate-900 dark:text-purple-50">
                {planLifecycleStatus === 'Submitted for approval' ? 'Return plan for changes' : 'Request annual plan change'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
                Document the change reason for Committee review and the audit trail.
              </p>
              <textarea
                value={planChangeReason}
                onChange={(event) => setPlanChangeReason(event.target.value)}
                rows={5}
                placeholder="Describe the required changes..."
                className="mt-4 w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-xs text-slate-900 dark:text-purple-50"
              />
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPlanChangeModal(false)}
                  className="px-3.5 py-1.5 border border-slate-300 rounded-md text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!planChangeReason.trim()}
                  onClick={() => {
                    savePlanLifecycleStatus('Changes requested');
                    setShowPlanChangeModal(false);
                    setBannerMessage('Plan changes submitted for Committee consideration.');
                  }}
                  className="px-3.5 py-1.5 bg-[#492785] disabled:opacity-50 text-white rounded-md text-xs font-semibold"
                >
                  Submit change request
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Modal: Plan Document */}
      {showPlanDocModal && (
        <ModalPortal>
        <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 z-[70]">
          <div className="bg-white/95 dark:bg-[#1B1330]/95 backdrop-blur-2xl rounded-xl border border-white/80 dark:border-purple-300/20 shadow-2xl max-w-lg w-full p-5">
            <h3 className="text-base font-bold text-slate-900 dark:text-purple-50">
              Annual Audit Plan {selectedYear} — Board Audit Committee Charter Memo
            </h3>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
              {planLifecycleStatus === 'Approved'
                ? `Approved by the Audit Committee (Ref: BAC-RES-${selectedYear}-01).`
                : `Current lifecycle status: ${planLifecycleStatus}. Committee approval is required before execution.`}
            </p>
            <div className="mt-4 p-3.5 bg-white/55 dark:bg-white/[0.04] rounded-md border border-slate-200/85 dark:border-purple-300/15 text-xs space-y-2 text-slate-700 dark:text-purple-200">
              <div className="flex justify-between">
                <span>Total Auditable Universe Entities:</span>
                <strong className="font-mono-tabular">{universe.length} entities</strong>
              </div>
              <div className="flex justify-between">
                <span>Scheduled Annual Plan Engagements:</span>
                <strong className="font-mono-tabular">
                  {engagements.length} engagements ({totalBudgetedHours.toLocaleString()} hours)
                </strong>
              </div>
              <div className="flex justify-between">
                <span>High-Risk Engagements Scheduled:</span>
                <strong className="font-mono-tabular">{highRiskCount} high-risk</strong>
              </div>
              <div className="flex justify-between">
                <span>Latest Submission / Approval Trail:</span>
                <strong>
                  {activePlanReview?.reviewedBy
                    ? `${activePlanReview.reviewedBy} (${formatAuditDate(activePlanReview.reviewedAt)})`
                    : activePlanReview?.submittedBy
                    ? `Submitted by ${activePlanReview.submittedBy}`
                    : 'Pending submission'}
                </strong>
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setShowPlanDocModal(false)}
                className="px-4 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer"
              >
                Close preview
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Modal: Draft from Audit Universe (Candidate Picker) */}
      {showDraftModal && (
        <ModalPortal>
          <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 z-[70]">
            <div className="bg-white/95 dark:bg-[#1B1330]/95 backdrop-blur-2xl rounded-xl border border-white/80 dark:border-purple-300/20 shadow-2xl max-w-4xl w-full p-5 max-h-[88vh] flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-purple-300/15">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-purple-50">
                    Draft {selectedYear} engagements from Audit Universe
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                    Showing entities overdue, never audited, or due on cycle in {selectedYear} (not currently open or scheduled).
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#492785] dark:text-purple-300 tabular-nums">
                  {draftSelectedIds.length} selected of {filteredDraftCandidates.length} shown
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                <input
                  type="text"
                  value={draftSearch}
                  onChange={(e) => setDraftSearch(e.target.value)}
                  placeholder="Search entity or code..."
                  className="px-3 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-xs text-slate-900 dark:text-purple-50"
                />
                <select
                  value={draftDivisionFilter}
                  onChange={(e) => setDraftDivisionFilter(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-xs text-slate-800 dark:text-purple-100"
                >
                  <option value="All">All audit divisions</option>
                  {auditDivisionRiskScales.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <select
                  value={draftRiskFilter}
                  onChange={(e) => setDraftRiskFilter(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-xs text-slate-800 dark:text-purple-100"
                >
                  <option value="All">All risk tiers</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
                <select
                  value={draftReasonFilter}
                  onChange={(e) => setDraftReasonFilter(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-xs text-slate-800 dark:text-purple-100"
                >
                  <option value="All">Any due reason</option>
                  <option value="Overdue">Overdue</option>
                  <option value="Never audited">Never audited</option>
                  <option value="Due in plan year">Due in plan year</option>
                </select>
                <select
                  value={draftCategoryFilter}
                  onChange={(e) => setDraftCategoryFilter(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-xs text-slate-800 dark:text-purple-100"
                >
                  <option value="All">All categories</option>
                  {[...new Set(draftCandidates.map((c) => c.entity.category))].map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setDraftSelectedIds(filteredDraftCandidates.map((c) => c.entity.id))}
                    className="font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
                  >
                    Select all shown ({filteredDraftCandidates.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftSelectedIds([])}
                    className="font-medium text-slate-500 dark:text-purple-300/75 hover:underline cursor-pointer"
                  >
                    Deselect all
                  </button>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-purple-300/75 tabular-nums">
                  {draftCandidates
                    .filter((c) => draftSelectedIds.includes(c.entity.id))
                    .reduce((s, c) => s + c.suggestedHours, 0)
                    .toLocaleString()} est. hrs selected
                </span>
              </div>

              <div className="flex-1 overflow-y-auto border border-slate-200/80 dark:border-purple-300/15 rounded-lg divide-y divide-slate-200/70 dark:divide-purple-300/10">
                {filteredDraftCandidates.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500 dark:text-purple-300/75">
                    No eligible universe entities match these filters for {selectedYear}.
                  </div>
                ) : (
                  filteredDraftCandidates.map((c) => {
                    const checked = draftSelectedIds.includes(c.entity.id);
                    return (
                      <label
                        key={c.entity.id}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-purple-50/75 dark:bg-purple-500/15'
                            : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setDraftSelectedIds((prev) =>
                                prev.includes(c.entity.id)
                                  ? prev.filter((id) => id !== c.entity.id)
                                  : [...prev, c.entity.id]
                              )
                            }
                            className="accent-[#492785] h-4 w-4 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-purple-50 truncate">
                              <span className="font-mono-tabular text-[#492785] dark:text-purple-300 mr-1.5">
                                {c.entity.code}
                              </span>
                              {c.entity.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-purple-300/75 truncate">
                              {c.entity.division} · {c.entity.category} · Suggested:{' '}
                              {formatDateForDisplay(c.suggestedStartIso)} ({c.suggestedWeeks}w / {c.suggestedHours} hrs)
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0 tabular-nums">
                          <span
                            className={`text-[11px] font-semibold ${
                              c.reasonTag === 'Overdue'
                                ? 'text-[#B93829]'
                                : c.reasonTag === 'Never audited'
                                ? 'text-[#D97724]'
                                : 'text-slate-600 dark:text-purple-200'
                            }`}
                          >
                            {c.reasonTag}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${getRiskBadgeColor(c.entity.riskLevel)}`}>
                            {c.entity.riskLevel} ({c.entity.riskScore})
                          </span>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-purple-300/15">
                <button
                  type="button"
                  onClick={() => setShowDraftModal(false)}
                  className="px-3.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-semibold text-slate-700 dark:text-purple-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={draftSelectedIds.length === 0}
                  onClick={() => {
                    const chosen = draftCandidates.filter((c) => draftSelectedIds.includes(c.entity.id));
                    const yearNum = Number(selectedYear) || 2026;
                    if (onDraftSelectedFromUniverse) {
                      onDraftSelectedFromUniverse(chosen, yearNum);
                    } else {
                      // Fallback creation via onAddEngagement
                      let pool = [...(allEngagements ?? engagements)];
                      chosen.forEach((cand) => {
                        const ref = nextUniqueYearIdentifier(pool, 'AE', yearNum);
                        const base: AuditEngagement = {
                          id: `${ref.toLowerCase()}-${Math.random().toString(36).slice(2, 6)}`,
                          ref,
                          year: yearNum,
                          title: `${cand.entity.name} Audit`,
                          category: cand.entity.category,
                          department: cand.entity.division || cand.entity.category,
                          auditDivisionId: cand.entity.auditDivisionId,
                          entityName: cand.entity.name,
                          likelihood: cand.entity.likelihood,
                          impact: cand.entity.impact,
                          riskScore: cand.entity.riskScore,
                          riskLevel: cand.entity.riskLevel,
                          lead: 'Unassigned',
                          headReviewer: activeAuditors.find((a) => a.canApproveHead)?.name || 'M. Santos',
                          independentReviewer: activeAuditors.find((a) => a.canApproveIndependent)?.name || 'A. Villanueva',
                          startDate: formatDateForDisplay(cand.suggestedStartIso),
                          endDate: formatDateForDisplay(cand.suggestedEndIso),
                          durationDays: cand.suggestedWeeks * 5,
                          budgetedHours: cand.suggestedHours,
                          status: 'Planned',
                          readyRatio: '0/9 ready',
                          lifecycleStage: 1,
                          fieldworkPct: 0,
                          fieldworkDayCurrent: 0,
                          fieldworkDayTotal: cand.suggestedWeeks * 5,
                          workingNotes: [],
                          findings: [],
                          timelineActivities: [],
                          files: [],
                          activityLog: [],
                          reportStatus: 'Draft',
                          reportRef: ref.replace(/^AE-/i, 'IA-') + '-RPT',
                          executiveSummary: cand.entity.riskNotes || `Risk-based ${cand.entity.name} engagement.`,
                          addedBy: getCurrentAccountEmail(),
                          modifiedBy: getCurrentAccountEmail(),
                          modifiedAt: new Date().toISOString(),
                        };
                        const hydrated = hydrateEngagementWorkflow({
                          ...base,
                          preFieldworkDocs: buildDefaultPreFieldworkDocs(base),
                          workflowMilestones: buildDefaultMilestones(base),
                        });
                        pool = [hydrated, ...pool];
                        onAddEngagement(hydrated);
                      });
                    }
                    setShowDraftModal(false);
                    setBannerMessage(`Added ${chosen.length} engagement(s) from the Audit Universe to Annual Plan ${selectedYear}.`);
                  }}
                  className="px-4 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] disabled:opacity-45 text-white text-xs font-semibold rounded-md cursor-pointer"
                >
                  Add {draftSelectedIds.length} engagement{draftSelectedIds.length === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Modal: Auto-Assign Auditors Utilization Summary */}
      {showAutoAssignModal && autoAssignResult && (
        <ModalPortal>
          <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 z-[70]">
            <div className="bg-white/95 dark:bg-[#1B1330]/95 backdrop-blur-2xl rounded-xl border border-white/80 dark:border-purple-300/20 shadow-2xl max-w-2xl w-full p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-purple-300/15">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-purple-50 flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#492785] dark:text-purple-300" />
                    <span>Auditor team auto-assignment ({selectedYear})</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5 tabular-nums">
                    {autoAssignResult.assignedCount > 0
                      ? `Staffed ${autoAssignResult.assignedCount} Planned/Scheduled engagement(s) balancing specialization and annual capacity.`
                      : 'All Planned & Scheduled engagements already have leads assigned. Use "Reshuffle all" to rebalance every editable engagement.'}
                  </p>
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-200/70 dark:divide-purple-300/10 border border-slate-200/80 dark:border-purple-300/15 rounded-lg px-3.5">
                {autoAssignResult.utilization.map((u) => {
                  const pct = Math.min(100, Math.round((u.assignedHours / Math.max(1, u.annualCapacity)) * 100));
                  return (
                    <div key={u.name} className="py-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <strong className="text-slate-900 dark:text-purple-50">{u.name}</strong>
                          <span className="text-slate-500 dark:text-purple-300/75 ml-1.5">· {u.role}</span>
                        </div>
                        <span className="font-mono-tabular text-slate-700 dark:text-purple-200">
                          {u.assignedHours.toLocaleString()} / {u.annualCapacity.toLocaleString()} hrs ({pct}%) · {u.engagementsCount} audits
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${pct >= 95 ? 'bg-[#B93829]' : pct >= 75 ? 'bg-[#D97724]' : 'bg-[#492785]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-purple-300/15">
                <div className="flex items-center gap-2">
                  {autoAssignResult.assignedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (onBulkReplaceEngagements) {
                          onBulkReplaceEngagements(autoAssignResult.snapshotBefore);
                        } else {
                          autoAssignResult.snapshotBefore.forEach((orig) => onUpdateEngagement(orig));
                        }
                        setShowAutoAssignModal(false);
                        setBannerMessage('Reverted the last auto-assignment.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-semibold text-slate-700 dark:text-purple-200 hover:bg-slate-50 dark:hover:bg-white/10 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Undo this assignment</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => runAutoAssign(true)}
                    className="px-3 py-1.5 border border-purple-300 dark:border-purple-400/40 rounded-md text-xs font-semibold text-[#492785] dark:text-purple-200 hover:bg-purple-50 dark:hover:bg-purple-500/15 cursor-pointer"
                  >
                    Reshuffle all Planned &amp; Scheduled
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAutoAssignModal(false)}
                  className="px-4 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
