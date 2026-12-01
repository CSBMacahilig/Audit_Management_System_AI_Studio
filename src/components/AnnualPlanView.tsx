import React, { useEffect, useState } from 'react';
import { ModalPortal } from './ModalPortal';
import { AuditTrailSection, FormSectionDef, SectionedModalForm } from './SectionedModalForm';
import { nextUniqueYearIdentifier, normalizeYearIdentifier } from '../utils/identifiers';
import { formatAuditDate, getCurrentAccountEmail } from '../utils/auditMetadata';
import { AuditDivisionRiskScale, AuditEngagement, AuditRiskLevel, UniverseEntity, UserProfile } from '../data/auditData';
import { fetchActiveMasterData } from '../utils/db';
import { formatDateForDisplay } from '../utils/date';
import { getAuditFieldworkWeeks, getAuditRiskLevel } from '../utils/riskScale';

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
  onAutoAssignLeads: () => void;
  onDraftFromUniverse: () => void;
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
  onAutoAssignLeads,
  onDraftFromUniverse,
}) => {
  const [selectedYear, setSelectedYear] = useState<string>('2026');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [showNewModal, setShowNewModal] = useState<boolean>(false);
  const [newModalStep, setNewModalStep] = useState<number>(0);
  const [newModalError, setNewModalError] = useState<string | null>(null);
  const [showPlanDocModal, setShowPlanDocModal] = useState<boolean>(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  type PlanLifecycleStatus = 'Draft' | 'Submitted for approval' | 'Changes requested' | 'Approved';
  const [planLifecycleStatus, setPlanLifecycleStatus] = useState<PlanLifecycleStatus>('Draft');
  const [showPlanChangeModal, setShowPlanChangeModal] = useState(false);
  const [planChangeReason, setPlanChangeReason] = useState('');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(`ams_annual_plan_status_${selectedYear}`);
      if (
        saved === 'Draft' ||
        saved === 'Submitted for approval' ||
        saved === 'Changes requested' ||
        saved === 'Approved'
      ) {
        setPlanLifecycleStatus(saved);
      }
    } catch {
      // local persistence may be unavailable; keep the in-session lifecycle state.
    }
  }, [selectedYear]);

  const savePlanLifecycleStatus = (status: PlanLifecycleStatus) => {
    setPlanLifecycleStatus(status);
    try {
      localStorage.setItem(`ams_annual_plan_status_${selectedYear}`, status);
      localStorage.setItem(`ams_annual_plan_status_trail_${selectedYear}`, JSON.stringify({
        status,
        changedBy: getCurrentAccountEmail(),
        changedAt: new Date().toISOString(),
        reason: planChangeReason.trim() || undefined,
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
  }, []);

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

    const created: AuditEngagement = {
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
          id: `AL-${Date.now().toString().slice(-4).padStart(4, '0')}`,
          timestamp: new Date().toLocaleString('en-GB'),
          actor: newLead,
          action: `${ref} added to Annual Audit Plan ${selectedYear}`,
        },
      ],
    };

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

  return (
    <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
      {/* Top Card Header matching Audit-Management-System (2).png */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[19px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
            Annual audit plan {selectedYear}
          </h2>
          <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5 tabular-nums">
            {engagements.length} {engagements.length === 1 ? 'engagement' : 'engagements'} · {totalBudgetedHours.toLocaleString()} budgeted hours
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
            planLifecycleStatus === 'Approved'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : planLifecycleStatus === 'Submitted for approval'
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : planLifecycleStatus === 'Changes requested'
              ? 'bg-orange-50 text-orange-800 border-orange-200'
              : 'bg-slate-100 text-slate-700 border-slate-200'
          }`}>
            {planLifecycleStatus}
          </span>
          <button
            type="button"
            onClick={() => setShowPlanDocModal(true)}
            className="px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer whitespace-nowrap"
          >
            Plan document
          </button>
          {planLifecycleStatus === 'Draft' || planLifecycleStatus === 'Changes requested' ? (
            <button
              type="button"
              onClick={() => {
                savePlanLifecycleStatus('Submitted for approval');
                setBannerMessage('Annual Audit Plan submitted to the Audit Committee for approval.');
              }}
              className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              Submit for approval
            </button>
          ) : planLifecycleStatus === 'Submitted for approval' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  savePlanLifecycleStatus('Approved');
                  setBannerMessage('Annual Audit Plan approved by the Audit Committee.');
                }}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                Committee approve
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlanChangeReason('');
                  setShowPlanChangeModal(true);
                }}
                className="px-3.5 py-2 bg-white border border-amber-300 text-amber-800 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
              >
                Return for changes
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setPlanChangeReason('');
                setShowPlanChangeModal(true);
              }}
              className="px-3.5 py-2 bg-white/75 border border-slate-300 text-slate-700 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
            >
              Request plan change
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onAutoAssignLeads();
              setBannerMessage('Auditors automatically balanced across planned engagements by specialization and risk tier.');
            }}
            className="px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer whitespace-nowrap"
          >
            Auto-assign auditors
          </button>
          <button
            type="button"
            onClick={() => {
              onDraftFromUniverse();
              setBannerMessage('Drafted overdue high-risk entities from the Audit Universe into the Annual Plan.');
            }}
            className="px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer whitespace-nowrap"
          >
            Draft from universe
          </button>
          <button
            type="button"
            onClick={() => {
              setNewModalStep(0);
              setNewModalError(null);
              setShowNewModal(true);
            }}
            className="px-4 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            New audit
          </button>
        </div>
      </div>

      {bannerMessage && (
        <div className="mt-4 px-3.5 py-2.5 bg-purple-50/85 dark:bg-purple-500/15 border border-purple-200 rounded-md flex items-center justify-between text-xs text-purple-950">
          <span>{bannerMessage}</span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-purple-700 hover:text-purple-950 font-semibold ml-4 cursor-pointer"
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

      {/* Engagements Table */}
      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
              <th className="py-2.5 pr-4 w-36">REF</th>
              <th className="py-2.5 px-4">AUDIT</th>
              <th className="py-2.5 px-4">ENTITY &amp; RISK</th>
              <th className="py-2.5 px-4">AUDIT DIVISION</th>
              <th className="py-2.5 px-4 w-32">LEAD</th>
              <th className="py-2.5 px-4 w-44">DATES</th>
              <th className="py-2.5 pl-4 w-32">STATUS</th>
              <th className="py-2.5 px-4">ADDED BY</th>
              <th className="py-2.5 px-4">MODIFIED BY</th>
              <th className="py-2.5 px-4">LAST MODIFIED</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-[13px]">
            {displayedEngagements.map((eng, index) => {
              const identifier = normalizeYearIdentifier(eng.ref, 'AE', eng.year, index + 1);
              return (
                <tr
                  key={eng.id || eng.ref}
                  onClick={() => onSelectEngagement(eng)}
                  className="hover:bg-purple-50/40 transition-colors cursor-pointer group"
                >
                  <td className="py-3.5 pr-4 align-top font-mono-tabular text-xs font-medium text-slate-800 dark:text-purple-100 whitespace-nowrap">
                    {identifier}
                  </td>
                  <td className="py-3.5 px-4 align-top">
                    <div className="font-bold text-slate-900 dark:text-purple-50 group-hover:text-[#492785] transition-colors">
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
                  <td className="py-3.5 px-4 align-top">
                    <select
                      aria-label={`Audit division for ${eng.ref}`}
                      value={eng.auditDivisionId || ''}
                       disabled={planLifecycleStatus === 'Approved' || planLifecycleStatus === 'Submitted for approval'}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => {
                        event.stopPropagation();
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
                      className="max-w-52 px-2 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded text-[11px] text-slate-700 dark:text-purple-200"
                    >
                      <option value="">Unassigned</option>
                      {auditDivisionRiskScales.map((scale) => (
                        <option key={scale.id} value={scale.id}>{scale.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3.5 px-4 align-top font-medium text-slate-800 dark:text-purple-100">
                    {eng.lead || '—'}
                  </td>
                  <td className="py-3.5 px-4 align-top tabular-nums">
                    <div className="text-slate-900 dark:text-purple-50 font-medium">{formatDateForDisplay(eng.startDate)} – {formatDateForDisplay(eng.endDate)}</div>
                    <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">{eng.durationDays} days</div>
                  </td>
                  <td className="py-3.5 pl-4 align-top">
                    <div className="flex flex-col items-start gap-1" onClick={(event) => event.stopPropagation()}>
                      {getStatusBadge(eng.status)}
                      <select
                        aria-label={`Audit status for ${eng.ref}`}
                        value={eng.status}
                         disabled={planLifecycleStatus === 'Approved' || planLifecycleStatus === 'Submitted for approval'}
                        onChange={(event) => onUpdateEngagementStatus(eng.id, event.target.value)}
                        className="max-w-40 px-2 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded text-[11px] text-slate-700 dark:text-purple-200"
                      >
                        {[...new Set([...auditStatuses, eng.status])].map((status) => (
                          <option key={status} value={status}>{status}</option>
                        ))}
                      </select>
                      <span className="inline-block px-2 py-0.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded text-[11px] font-mono-tabular text-slate-600 dark:text-purple-200/80">
                        {eng.readyRatio || '0/9 ready'}
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 align-top text-xs text-slate-700 dark:text-purple-200 break-all">
                    {eng.addedBy || '—'}
                  </td>
                  <td className="py-3.5 px-4 align-top text-xs text-slate-700 dark:text-purple-200 break-all">
                    {eng.modifiedBy || '—'}
                  </td>
                  <td className="py-3.5 px-4 align-top text-xs text-slate-600 dark:text-purple-200/80 whitespace-nowrap">
                    {formatAuditDate(eng.modifiedAt)}
                  </td>
                </tr>
              );
            })}

            {displayedEngagements.length === 0 && (
              <tr>
                <td colSpan={10} className="py-12 text-center">
                  <div className="flex flex-col items-center justify-center max-w-md mx-auto">
                    <div className="w-12 h-12 rounded-full bg-purple-100/55 dark:bg-white/[0.08] flex items-center justify-center text-slate-400 dark:text-purple-300/55 mb-3">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                    </div>
                    {engagements.length === 0 ? (
                      <>
                        <p className="text-sm font-semibold text-slate-800 dark:text-purple-100">No audit engagements yet</p>
                        <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1 mb-4">The audit database is fresh and ready for testing. Click &ldquo;New audit&rdquo; to plan an audit or &ldquo;Draft from universe&rdquo; to generate engagements from registered entities.</p>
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
                  onChange={(e) => setNewEntityId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                >
                  <option value="">Select an audited entity</option>
                  {universe.map((entity) => (
                    <option key={entity.id} value={entity.id}>{entity.code} · {entity.name}</option>
                  ))}
                </select>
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
                    {userProfiles
                      .filter((u) => u.accountStatus !== 'Inactive' && u.accountStatus !== 'Deactivated')
                      .map((u) => (
                        <option key={u.id} value={u.name}>{u.name}</option>
                      ))}
                  </select>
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
                    {userProfiles
                      .filter(
                        (profile) =>
                          profile.canApproveHead &&
                          profile.accountStatus !== 'Inactive' &&
                          profile.accountStatus !== 'Deactivated'
                      )
                      .map((profile) => (
                        <option key={profile.id} value={profile.name}>{profile.name}</option>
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
                    {userProfiles
                      .filter(
                        (profile) =>
                          profile.canApproveIndependent &&
                          profile.accountStatus !== 'Inactive' &&
                          profile.accountStatus !== 'Deactivated'
                      )
                      .map((profile) => (
                        <option key={profile.id} value={profile.name}>{profile.name}</option>
                      ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Notification Addressee *
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={newAddresseeName}
                    onChange={(e) => setNewAddresseeName(e.target.value)}
                    placeholder="e.g. M. Ocampo"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Addressee Title *
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={newAddresseeTitle}
                    onChange={(e) => setNewAddresseeTitle(e.target.value)}
                    placeholder="e.g. VP, Head of Digital Banking"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Copy Furnished
                </label>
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
                <strong className="font-mono-tabular">92 entities</strong>
              </div>
              <div className="flex justify-between">
                <span>Total Budgeted Staff Hours:</span>
                <strong className="font-mono-tabular">2,520 hours (6 FTE auditors)</strong>
              </div>
              <div className="flex justify-between">
                <span>High Risk Coverage (12-month cycle):</span>
                <strong className="font-mono-tabular">100% scheduled</strong>
              </div>
              <div className="flex justify-between">
                <span>Chief Audit Executive Sign-off:</span>
                <strong>M. Santos (15 Jan 2026)</strong>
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
    </div>
  );
};
