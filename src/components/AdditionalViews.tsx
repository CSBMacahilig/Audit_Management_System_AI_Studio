import React, { useState, useEffect } from 'react';
import { AuditTrailSection, FormSectionDef, SectionedModalForm } from './SectionedModalForm';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  KeyRound,
  Paperclip,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatIdentifier,
  nextIdentifierSequence,
  normalizeLegacyIdentifier,
} from '../utils/identifiers';
import { formatAuditDate, getCurrentAccountEmail } from '../utils/auditMetadata';
import { fetchActiveMasterData, fetchMasterData, saveMasterData } from '../utils/db';
import {
  AuditEngagement,
  IssuePendingRequest,
  IssueRegisterItem,
  IssueUpdateEntry,
  IssueWorkflowStatus,
  LifecycleStageId,
  MainTabId,
  AuditRiskLevel,
  AuditDivisionRiskScale,
  RiskLevel,
  UniverseAttachment,
  UniverseEntity,
  UniverseRecord,
  UniverseRiskCriterion,
  UserProfile,
} from '../data/auditData';
import {
  safeParseBackupJson,
  sanitizeText,
  exportAccessListCsv,
  downloadCsv,
  processFailedLogin,
  unlockAccount,
  getPasswordExpiryState,
  validatePasswordStrength,
  generateTemporaryPassword,
  scorePasswordStrength,
  PASSWORD_STRENGTH_LABELS,
  PASSWORD_STRENGTH_COLORS,
  isUsernameTaken,
  genericAuthError,
  AccessListRow,
} from '../utils/security';
import {
  adminResetPassword,
  adminToggleActive,
  adminUnlockUser,
  approvePasswordChangeRequest,
  createOrSyncSystemUser,
  deriveUsername,
  fetchPasswordChangeRequests,
  hasDbRoleConstraintNotice,
  isSystemAdminRole,
  loadSession,
  PasswordChangeRequest,
  rejectPasswordChangeRequest,
  resolveAuditRoleLabel,
} from '../utils/authStore';
import { formatDateForDisplay, parseFlexibleDateToIso, toDateInputValue } from '../utils/date';
import {
  getAuditCycleMonths,
  getAuditRiskLevel,
  getScaleMaxScore,
  getScaleMinScore,
} from '../utils/riskScale';
import {
  AppRoleDefinition,
  DEFAULT_ROLE_DEFINITIONS,
  getRoleAuthorityInfo,
  mergeMatrixWithDefaultRows,
  mergeWithDefaultRoles,
  normalizeRole,
} from '../utils/rbac';
import {
  computeInitialClosureStepStatus,
  computeUniverseEntityDueState,
  ISSUE_CLOSURE_STEPS,
  UniverseDueKey,
} from '../utils/engagementWorkflow';

// 1. OVERVIEW VIEW
interface CustomOverviewKpi {
  id: string;
  label: string;
  metricKey:
    | 'closedIssuesPct'
    | 'overdueIssuesCount'
    | 'dueIn30DaysCount'
    | 'highRiskUniversePct'
    | 'clearedWorkpapersPct'
    | 'avgFieldworkPct'
    | 'totalBudgetedHours'
    | 'activeEngagements'
    | 'findingsPerEngagement';
  target: number;
  unit: '%' | 'count' | 'hrs' | 'ratio';
}

const DEFAULT_CUSTOM_OVERVIEW_KPIS: CustomOverviewKpi[] = [
  {
    id: 'kpi-default-1',
    label: 'Issue closure rate',
    metricKey: 'closedIssuesPct',
    target: 80,
    unit: '%',
  },
  {
    id: 'kpi-default-2',
    label: 'Workpaper clearance rate',
    metricKey: 'clearedWorkpapersPct',
    target: 85,
    unit: '%',
  },
];

const OVERVIEW_KPI_METRIC_OPTIONS: {
  key: CustomOverviewKpi['metricKey'];
  label: string;
  unit: CustomOverviewKpi['unit'];
  defaultTarget: number;
}[] = [
  { key: 'closedIssuesPct', label: 'Issue Closure Rate (%)', unit: '%', defaultTarget: 80 },
  { key: 'overdueIssuesCount', label: 'Overdue Issues (Lower is better)', unit: 'count', defaultTarget: 0 },
  { key: 'dueIn30DaysCount', label: 'Issues Due in 30 Days', unit: 'count', defaultTarget: 3 },
  { key: 'highRiskUniversePct', label: 'High-Risk Universe Coverage (%)', unit: '%', defaultTarget: 50 },
  { key: 'clearedWorkpapersPct', label: 'Cleared Workpapers (%)', unit: '%', defaultTarget: 85 },
  { key: 'avgFieldworkPct', label: 'Average Fieldwork Completion (%)', unit: '%', defaultTarget: 75 },
  { key: 'totalBudgetedHours', label: 'Total Planned Audit Hours', unit: 'hrs', defaultTarget: 2000 },
  { key: 'activeEngagements', label: 'Active Engagements in Flight', unit: 'count', defaultTarget: 4 },
  { key: 'findingsPerEngagement', label: 'Avg Findings per Engagement', unit: 'ratio', defaultTarget: 2 },
];

export const OverviewView: React.FC<{
  engagements: AuditEngagement[];
  universe?: UniverseEntity[];
  issues?: IssueRegisterItem[];
  onSelectLifecycleStage: (stageId: LifecycleStageId) => void;
  onOpenEngagement: (eng: AuditEngagement) => void;
  onSelectTab: (tab: MainTabId) => void;
}> = ({ onOpenEngagement, onSelectTab, onSelectLifecycleStage, engagements, universe = [], issues = [] }) => {
  const [customKpis, setCustomKpis] = useState<CustomOverviewKpi[]>(DEFAULT_CUSTOM_OVERVIEW_KPIS);
  const [showAddKpiForm, setShowAddKpiForm] = useState(false);
  const [newKpiLabel, setNewKpiLabel] = useState('');
  const [newKpiMetric, setNewKpiMetric] = useState<CustomOverviewKpi['metricKey']>('closedIssuesPct');
  const [newKpiTarget, setNewKpiTarget] = useState<number>(80);

  React.useEffect(() => {
    fetchMasterData<CustomOverviewKpi[]>('overview_custom_kpis', DEFAULT_CUSTOM_OVERVIEW_KPIS).then(
      (stored) => {
        if (Array.isArray(stored) && stored.length > 0) {
          setCustomKpis(stored);
        }
      }
    );
  }, []);

  const persistCustomKpis = (next: CustomOverviewKpi[]) => {
    setCustomKpis(next);
    void saveMasterData('overview_custom_kpis', next);
  };

  const getRiskLevel = (score: number): AuditRiskLevel => {
    if (score >= 7) return 'High';
    if (score >= 4) return 'Medium';
    return 'Low';
  };

  // Dynamic heat map cells
  const heatMapCells: {
    l: number;
    i: number;
    count: number;
    level: AuditRiskLevel;
  }[][] = [5, 4, 3, 2, 1].map((l) =>
    [1, 2, 3, 4, 5].map((i) => {
      const count = universe.filter((u) => u.likelihood === l && u.impact === i).length;
      return {
        l,
        i,
        count,
        level: getRiskLevel(l * i),
      };
    })
  );

  const getCellStyle = (level: AuditRiskLevel, count: number) => {
    switch (level) {
      case 'High':
        return count > 0
          ? 'bg-[#D97724] text-white'
          : 'bg-[#FDF3EA] text-slate-400 border border-[#D97724]/20';
      case 'Medium':
        return count > 0
          ? 'bg-[#C99E2C] text-white'
          : 'bg-[#FAF6EC] text-slate-400 border border-[#C99E2C]/20';
      case 'Low':
        return count > 0
          ? 'bg-[#519E66] text-white'
          : 'bg-[#EFF7F2] text-slate-400 border border-[#519E66]/20';
    }
  };

  const highUniverseCount = universe.filter((u) => u.riskLevel === 'High').length;
  const mediumUniverseCount = universe.filter((u) => u.riskLevel === 'Medium').length;
  const lowUniverseCount = universe.filter((u) => u.riskLevel === 'Low').length;

  const closedEngagementsCount = engagements.filter((e) => e.status === 'Closed').length;
  const activeEngagementsCount = engagements.filter(
    (e) => e.status === 'In progress' || e.status === 'Reporting'
  ).length;
  const plannedEngagementsCount = engagements.filter(
    (e) => e.status === 'Planned' || e.status === 'Scheduled'
  ).length;
  const planProgressPct =
    engagements.length > 0 ? Math.round((closedEngagementsCount / engagements.length) * 100) : 0;

  const isIssueClosed = (status: IssueWorkflowStatus) => status === 'Closed' || status === 'Closed (MAR)';
  const openIssues = issues.filter((i) => !isIssueClosed(i.status));
  const overdueIssues = issues.filter((i) => i.isOverdue && !isIssueClosed(i.status));
  const dueSoonIssues = issues.filter((i) => i.isDueSoon && !isIssueClosed(i.status));

  const computeKpiMetricValue = (metricKey: CustomOverviewKpi['metricKey']): number => {
    const allWorkpapers = engagements.flatMap((e) => e.workingNotes ?? []);
    const allFindings = engagements.flatMap((e) => e.findings ?? []);
    switch (metricKey) {
      case 'closedIssuesPct':
        return issues.length > 0
          ? Math.round((issues.filter((i) => isIssueClosed(i.status)).length / issues.length) * 100)
          : 0;
      case 'overdueIssuesCount':
        return overdueIssues.length;
      case 'dueIn30DaysCount':
        return dueSoonIssues.length;
      case 'highRiskUniversePct':
        return universe.length > 0 ? Math.round((highUniverseCount / universe.length) * 100) : 0;
      case 'clearedWorkpapersPct':
        return allWorkpapers.length > 0
          ? Math.round((allWorkpapers.filter((w) => w.status === 'Cleared').length / allWorkpapers.length) * 100)
          : 0;
      case 'avgFieldworkPct':
        return engagements.length > 0
          ? Math.round(engagements.reduce((sum, e) => sum + (e.fieldworkPct || 0), 0) / engagements.length)
          : 0;
      case 'totalBudgetedHours':
        return engagements.reduce((sum, e) => sum + (e.budgetedHours || 0), 0);
      case 'activeEngagements':
        return activeEngagementsCount;
      case 'findingsPerEngagement':
        return engagements.length > 0
          ? Number((allFindings.length / engagements.length).toFixed(1))
          : 0;
    }
  };

  const reauditWatchlist = universe
    .filter((u) => u.nextDue && u.nextDue.toLowerCase().includes('overdue'))
    .slice(0, 5)
    .map((u) => ({
      name: u.name,
      risk: u.riskLevel,
      dueText: `Due: ${u.nextDue || 'Pending'}`,
    }));

  const overdueReauditCount = universe.filter(
    (u) => u.nextDue && u.nextDue.toLowerCase().includes('overdue')
  ).length;

  const overdueRemediation = overdueIssues.slice(0, 5).map((iss) => ({
    ref: iss.ref,
    title: iss.title,
    severity: iss.severity,
    meta: `${iss.owner} · Overdue`,
  }));

  const activeAndUpcoming = engagements
    .filter((e) => e.status === 'In progress' || e.status === 'Reporting' || e.status === 'Scheduled')
    .slice(0, 5);

  return (
    <div className="space-y-5">
      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: AUDIT UNIVERSE */}
        <button
          type="button"
          onClick={() => {
            onSelectLifecycleStage(1);
            onSelectTab('universe');
          }}
          className="text-left bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 shadow-[0_1px_3px_rgba(73,39,133,0.05)] cursor-pointer hover:border-[#492785]/40 hover:shadow-sm transition-all"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-purple-300/75">
              Audit universe
            </span>
            <span className="w-8 h-8 rounded-lg bg-[#F3EFFB] dark:bg-purple-500/20 text-[#492785] dark:text-purple-300 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </span>
          </div>
          <div className="text-[30px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-2">
            {universe.length}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-purple-200/80 mt-3 tabular-nums">
            <span className="inline-flex items-center gap-1 font-medium">
              <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 dark:text-orange-200 font-semibold text-[11px]">
                {highUniverseCount}
              </span>
              High
            </span>
            <span className="inline-flex items-center gap-1 font-medium">
              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:text-amber-200 font-semibold text-[11px]">
                {mediumUniverseCount}
              </span>
              Medium
            </span>
            <span className="inline-flex items-center gap-1 font-medium">
              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:text-emerald-200 font-semibold text-[11px]">
                {lowUniverseCount}
              </span>
              Low
            </span>
          </div>
        </button>

        {/* Card 2: PLAN PROGRESS */}
        <button
          type="button"
          onClick={() => {
            onSelectLifecycleStage(1);
            onSelectTab('annual-plan');
          }}
          className="text-left bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 shadow-[0_1px_3px_rgba(73,39,133,0.05)] cursor-pointer hover:border-[#492785]/40 hover:shadow-sm transition-all"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-purple-300/75">
              Annual plan progress
            </span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="text-[30px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-2">
            {closedEngagementsCount}/{engagements.length}
          </div>
          <div className="w-full h-1.5 bg-purple-100/55 dark:bg-white/[0.08] rounded-full overflow-hidden mt-3">
            <div className="h-full bg-[#492785] rounded-full transition-all" style={{ width: `${planProgressPct}%` }} />
          </div>
          <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-2 tabular-nums">
            {activeEngagementsCount} active · {plannedEngagementsCount} planned
          </div>
        </button>

        {/* Card 3: OPEN ISSUES */}
        <button
          type="button"
          onClick={() => {
            onSelectLifecycleStage(5);
            onSelectTab('issues');
          }}
          className="text-left bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 shadow-[0_1px_3px_rgba(73,39,133,0.05)] cursor-pointer hover:border-[#492785]/40 hover:shadow-sm transition-all"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-purple-300/75">
              Open issues
            </span>
            <span className="w-8 h-8 rounded-lg bg-amber-50/90 dark:bg-amber-500/15 text-amber-700 flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4" />
            </span>
          </div>
          <div className="text-[30px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-2">
            {openIssues.length}
          </div>
          <div className="text-xs text-slate-600 dark:text-purple-200/80 mt-3 tabular-nums">
            <span className="text-[#B93829] font-semibold">{overdueIssues.length} overdue</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span>{dueSoonIssues.length} due in 30 days</span>
          </div>
        </button>

        {/* Card 4: RE-AUDIT DUE / OVERDUE */}
        <button
          type="button"
          onClick={() => {
            onSelectLifecycleStage(7);
            onSelectTab('universe');
          }}
          className="text-left bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 shadow-[0_1px_3px_rgba(73,39,133,0.05)] cursor-pointer hover:border-[#492785]/40 hover:shadow-sm transition-all"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-purple-300/75">
              Re-audits overdue
            </span>
            <span className="w-8 h-8 rounded-lg bg-rose-50/90 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
              <CalendarClock className="w-4 h-4" />
            </span>
          </div>
          <div className="text-[30px] font-bold text-[#B93829] font-mono-tabular leading-tight mt-2">
            {overdueReauditCount}
          </div>
          <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-3 tabular-nums">
            {reauditWatchlist.length} entities on watchlist
          </div>
        </button>
      </div>

      {/* Custom KPI Builder & Cards (OP-02) */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 shadow-[0_1px_3px_rgba(73,39,133,0.05)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Custom operational KPIs
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
              Track department-scoped audit metrics against target thresholds.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddKpiForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddKpiForm ? 'Close builder' : 'Add KPI'}</span>
          </button>
        </div>

        {showAddKpiForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const meta = OVERVIEW_KPI_METRIC_OPTIONS.find((m) => m.key === newKpiMetric);
              const label = newKpiLabel.trim() || meta?.label || 'Custom KPI';
              const created: CustomOverviewKpi = {
                id: `kpi-${Date.now()}`,
                label,
                metricKey: newKpiMetric,
                target: Number.isFinite(newKpiTarget) ? newKpiTarget : meta?.defaultTarget ?? 0,
                unit: meta?.unit ?? 'count',
              };
              persistCustomKpis([...customKpis, created]);
              setNewKpiLabel('');
              setShowAddKpiForm(false);
            }}
            className="mt-4 p-3.5 rounded-lg border border-purple-200/80 dark:border-purple-300/20 bg-purple-50/50 dark:bg-white/[0.03] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end text-xs"
          >
            <div>
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Metric Source
              </label>
              <select
                value={newKpiMetric}
                onChange={(e) => {
                  const key = e.target.value as CustomOverviewKpi['metricKey'];
                  setNewKpiMetric(key);
                  const opt = OVERVIEW_KPI_METRIC_OPTIONS.find((m) => m.key === key);
                  if (opt) setNewKpiTarget(opt.defaultTarget);
                }}
                className="w-full px-2.5 py-2 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
              >
                {OVERVIEW_KPI_METRIC_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                KPI Display Title
              </label>
              <input
                type="text"
                value={newKpiLabel}
                onChange={(e) => setNewKpiLabel(e.target.value)}
                placeholder="e.g. Monthly Closure SLA"
                className="w-full px-2.5 py-2 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Target Threshold
              </label>
              <input
                type="number"
                step="0.1"
                value={newKpiTarget}
                onChange={(e) => setNewKpiTarget(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 tabular-nums"
              />
            </div>
            <button
              type="submit"
              className="px-3.5 py-2 rounded-md bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              Save KPI card
            </button>
          </form>
        )}

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {customKpis.map((kpi) => {
            const actual = computeKpiMetricValue(kpi.metricKey);
            const lowerIsBetter = kpi.metricKey === 'overdueIssuesCount' || kpi.metricKey === 'dueIn30DaysCount';
            const onTarget = lowerIsBetter ? actual <= kpi.target : actual >= kpi.target;
            const unitSuffix = kpi.unit === '%' ? '%' : kpi.unit === 'hrs' ? ' hrs' : '';
            return (
              <div
                key={kpi.id}
                className="rounded-lg border border-slate-200/80 dark:border-purple-300/15 bg-white/70 dark:bg-white/[0.03] p-3.5 flex flex-col justify-between"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-purple-200">
                    {kpi.label}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove KPI ${kpi.label}`}
                    onClick={() => persistCustomKpis(customKpis.filter((item) => item.id !== kpi.id))}
                    className="text-slate-400 hover:text-rose-600 dark:text-purple-300/60 dark:hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
                  <span className="text-2xl font-bold text-slate-900 dark:text-purple-50 font-mono-tabular">
                    {actual}{unitSuffix}
                  </span>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                      onTarget
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200'
                        : 'bg-amber-50 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200'
                    }`}
                  >
                    Target: {kpi.target}{unitSuffix}
                  </span>
                </div>
              </div>
            );
          })}
          {customKpis.length === 0 && (
            <div className="col-span-full py-4 text-center text-xs text-slate-500 dark:text-purple-300/75">
              No custom KPI cards configured. Click &ldquo;Add KPI&rdquo; to track custom operational indicators.
            </div>
          )}
        </div>
      </div>

      {/* Middle Row: Inherent risk heat map & Re-audit schedule watchlist */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left Card: Inherent risk heat map */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-6 shadow-[0_1px_3px_rgba(73,39,133,0.05)]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                Inherent risk heat map
              </h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Likelihood (vertical) × Impact (horizontal) across registered entities.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-purple-300/75">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#519E66]" /> Low
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#C99E2C]" /> Medium
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#D97724]" /> High
              </span>
            </div>
          </div>

          <div className="mt-5">
            <div className="grid grid-cols-6 gap-2 items-center">
              {heatMapCells.map((row, rIdx) => (
                <React.Fragment key={rIdx}>
                  <div className="text-xs text-slate-500 dark:text-purple-300/75 font-mono-tabular pr-2">
                    L = {5 - rIdx}
                  </div>
                  {row.map((cell) => (
                    <button
                      type="button"
                      key={`${cell.l}-${cell.i}`}
                      onClick={() => {
                        onSelectLifecycleStage(1);
                        onSelectTab('universe');
                      }}
                      className={`h-11 rounded-lg flex items-center justify-center font-mono-tabular text-sm font-bold cursor-pointer transition-transform hover:scale-[1.02] ${getCellStyle(
                        cell.level,
                        cell.count
                      )}`}
                      title={`Likelihood ${cell.l} × Impact ${cell.i} = ${
                        cell.l * cell.i
                      } (${cell.level}): ${cell.count} entities`}
                    >
                      {cell.count}
                    </button>
                  ))}
                </React.Fragment>
              ))}

              {/* Bottom Impact Label Row */}
              <div />
              {[1, 2, 3, 4, 5].map((imp) => (
                <div
                  key={imp}
                  className="text-center text-xs text-slate-500 dark:text-purple-300/75 font-mono-tabular pt-1"
                >
                  I = {imp}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Card: Re-audit schedule watchlist */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-6 shadow-[0_1px_3px_rgba(73,39,133,0.05)]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                Re-audit schedule watchlist
              </h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Entities whose next cyclical audit is overdue or due within 60 days.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onSelectLifecycleStage(7);
                onSelectTab('universe');
              }}
              className="text-xs font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer shrink-0"
            >
              View all
            </button>
          </div>

          {reauditWatchlist.length > 0 ? (
            <div className="mt-4 divide-y divide-slate-200/60 dark:divide-purple-300/10">
              {reauditWatchlist.map((item, idx) => (
                <button
                  type="button"
                  key={idx}
                  onClick={() => {
                    onSelectLifecycleStage(7);
                    onSelectTab('universe');
                  }}
                  className="w-full text-left py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3 cursor-pointer hover:bg-purple-50/60 dark:hover:bg-white/10 px-2 rounded-lg transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="px-2 py-0.5 rounded text-[11px] font-semibold text-orange-900 bg-orange-100 shrink-0">
                      {item.risk}
                    </span>
                    <span className="text-[13px] font-medium text-slate-900 dark:text-purple-50 truncate">
                      {item.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono-tabular font-medium text-[#B93829] whitespace-nowrap">
                      {item.dueText}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-purple-300/55" />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-8 py-8 text-center text-xs text-slate-500 dark:text-purple-300/75 bg-white/50 dark:bg-white/[0.04] rounded-lg border border-dashed border-slate-200/85 dark:border-purple-300/15">
              No cyclical re-audits are currently due or overdue. Auditable entities are on schedule.
            </div>
          )}
        </div>
      </div>

      {/* Bottom 2-Column Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left Bottom Card: Overdue remediation items */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-6 shadow-[0_1px_3px_rgba(73,39,133,0.05)]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                Overdue remediation items
              </h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Issues past their target due date requiring follow-up.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onSelectLifecycleStage(5);
                onSelectTab('issues');
              }}
              className="text-xs font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer shrink-0"
            >
              Open register
            </button>
          </div>

          {overdueRemediation.length > 0 ? (
            <div className="mt-4 divide-y divide-slate-200/60 dark:divide-purple-300/10">
              {overdueRemediation.map((iss) => (
                <button
                  type="button"
                  key={iss.ref}
                  onClick={() => {
                    onSelectLifecycleStage(5);
                    onSelectTab('issues');
                  }}
                  className="w-full text-left py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3 hover:bg-purple-50/60 dark:hover:bg-white/10 px-2 rounded-lg cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold shrink-0 ${
                        iss.severity === 'Critical'
                          ? 'bg-rose-100 text-rose-800 dark:text-rose-200'
                          : iss.severity === 'High'
                          ? 'bg-orange-100 text-orange-800 dark:text-orange-200'
                          : 'bg-amber-100 text-amber-800 dark:text-amber-200'
                      }`}
                    >
                      {iss.severity}
                    </span>
                    <span className="text-[13px] font-medium text-slate-900 dark:text-purple-50 truncate">
                      <span className="font-mono-tabular text-slate-500 dark:text-purple-300/75 mr-1.5">{iss.ref}</span>
                      {iss.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono-tabular font-medium text-[#B93829] whitespace-nowrap">
                      {iss.meta}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-purple-300/55" />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-8 py-8 text-center text-xs text-slate-500 dark:text-purple-300/75 bg-white/50 dark:bg-white/[0.04] rounded-lg border border-dashed border-slate-200/85 dark:border-purple-300/15">
              No overdue remediation items. All audit findings are resolved or within target dates.
            </div>
          )}
        </div>

        {/* Right Bottom Card: Active & upcoming engagements */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-6 shadow-[0_1px_3px_rgba(73,39,133,0.05)]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                Active &amp; upcoming engagements
              </h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Audits currently in fieldwork, reporting, or scheduled next.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab('annual-plan')}
              className="text-xs font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer shrink-0"
            >
              Annual plan
            </button>
          </div>

          {activeAndUpcoming.length > 0 ? (
            <div className="mt-4 divide-y divide-slate-200/60 dark:divide-purple-300/10">
              {activeAndUpcoming.map((item) => {
                return (
                  <button
                    type="button"
                    key={item.ref}
                    onClick={() => onOpenEngagement(item)}
                    className="w-full text-left py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3 hover:bg-purple-50/60 dark:hover:bg-white/10 px-2 rounded-lg cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-slate-900 dark:text-purple-50 truncate">
                        <span className="font-mono-tabular text-slate-500 dark:text-purple-300/75 mr-1.5">{item.ref}</span>
                        {item.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5 tabular-nums">
                        {item.lead || 'Unassigned'} · {item.startDate} – {item.endDate}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${
                          item.status === 'Reporting'
                            ? 'bg-orange-50/90 dark:bg-orange-500/15 text-orange-800 dark:text-orange-200 border border-orange-200/70'
                            : item.status === 'In progress'
                            ? 'bg-[#F3EFFB] dark:bg-purple-500/20 text-[#492785] dark:text-purple-300 border border-[#492785]/15'
                            : 'bg-sky-50/90 dark:bg-sky-500/15 text-sky-800 dark:text-sky-200 border border-sky-200/70'
                        }`}
                      >
                        {item.status}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-purple-300/55" />
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mt-8 py-8 text-center text-xs text-slate-500 dark:text-purple-300/75 bg-white/50 dark:bg-white/[0.04] rounded-lg border border-dashed border-slate-200/85 dark:border-purple-300/15">
              No active or scheduled engagements. Use &ldquo;Annual audit plan&rdquo; to schedule new audits.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// 2. AUDIT UNIVERSE VIEW (Exact match to Audit-Management-System (8).png)
export const AuditUniverseView: React.FC<{
  universe: UniverseEntity[];
  universeRecords: UniverseRecord[];
  engagements?: AuditEngagement[];
  frequencies: { high: number; medium: number; low: number };
  auditDivisionRiskScales: AuditDivisionRiskScale[];
  entityTypes?: string[];
  auditCategories?: string[];
  isReauditMode?: boolean;
  canEditUniverse?: boolean;
  initialSearchQuery?: string | null;
  onClearInitialSearch?: () => void;
  onAddUniverseEntity?: (entity: UniverseEntity) => void;
  onUpdateUniverseEntity?: (entity: UniverseEntity) => void;
  onDeleteUniverseEntity?: (id: string) => void;
  onPlanAuditFromUniverse?: (entityId: string) => void;
  onViewInAnnualPlan?: (engagementRef: string) => void;
}> = ({
  universe,
  frequencies,
  auditDivisionRiskScales,
  entityTypes: sharedEntityTypes,
  auditCategories: sharedAuditCategories,
  universeRecords,
  engagements = [],
  canEditUniverse = true,
  initialSearchQuery,
  onClearInitialSearch,
  onAddUniverseEntity,
  onUpdateUniverseEntity,
  onDeleteUniverseEntity,
  onPlanAuditFromUniverse,
  onViewInAnnualPlan,
}) => {
  const [records, setRecords] = useState<UniverseRecord[]>(universeRecords);
  const [dynamicEntityTypes, setDynamicEntityTypes] = useState<string[]>(
    sharedEntityTypes && sharedEntityTypes.length > 0 ? sharedEntityTypes : DEFAULT_ENTITY_TYPES
  );
  const [dynamicCategories, setDynamicCategories] = useState<string[]>(
    sharedAuditCategories && sharedAuditCategories.length > 0 ? sharedAuditCategories : DEFAULT_AUDIT_CATEGORIES
  );
  const [dynamicOwners, setDynamicOwners] = useState<AuditeeUnitRecord[]>(DEFAULT_AUDITEE_DIRECTORY);

  React.useEffect(() => {
    setRecords(universeRecords);
  }, [universeRecords]);

  React.useEffect(() => {
    if (sharedEntityTypes && sharedEntityTypes.length > 0) {
      setDynamicEntityTypes(sharedEntityTypes);
      setNewType((current) => sharedEntityTypes.includes(current) ? current : sharedEntityTypes[0]);
    }
  }, [sharedEntityTypes]);

  React.useEffect(() => {
    if (sharedAuditCategories && sharedAuditCategories.length > 0) {
      setDynamicCategories(sharedAuditCategories);
      setNewSubtitle((current) => sharedAuditCategories.includes(current) ? current : sharedAuditCategories[0]);
    }
  }, [sharedAuditCategories]);

  React.useEffect(() => {
    fetchActiveMasterData('entity_types', DEFAULT_ENTITY_TYPES).then((types) => {
      if (types && types.length > 0) {
        setDynamicEntityTypes(types);
        setNewType((current) => types.includes(current) ? current : types[0]);
      }
    });
    fetchActiveMasterData('audit_categories', DEFAULT_AUDIT_CATEGORIES).then((cats) => {
      if (cats && cats.length > 0) {
        setDynamicCategories(cats);
        setNewSubtitle((current) => cats.includes(current) ? current : cats[0]);
      }
    });
    fetchMasterData('auditee_directory', DEFAULT_AUDITEE_DIRECTORY).then((dirs) => {
      if (dirs && dirs.length > 0) {
        const activeOwners = normalizeAuditeeDirectory(dirs).filter((dir) => dir.isActive);
        const resolvedOwners = activeOwners.length > 0 ? activeOwners : DEFAULT_AUDITEE_DIRECTORY;
        setDynamicOwners(resolvedOwners);
        setNewOwner((current) =>
          resolvedOwners.some((o) => `${o.head} (${o.unit})` === current)
            ? current
            : `${resolvedOwners[0].head} (${resolvedOwners[0].unit})`
        );
      }
    });
  }, []);

  const [searchQuery, setSearchQuery] = useState('');

  React.useEffect(() => {
    if (initialSearchQuery && initialSearchQuery.trim()) {
      setSearchQuery(initialSearchQuery.trim());
      onClearInitialSearch?.();
    }
  }, [initialSearchQuery, onClearInitialSearch]);
  const [typeFilters, setTypeFilters] = useState<string[]>([]);
  const [showTypeFilterMenu, setShowTypeFilterMenu] = useState(false);
  const typeFilterRef = React.useRef<HTMLDivElement | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('All categories');
  const [divisionFilter, setDivisionFilter] = useState('All audit divisions');
  const [riskFilter, setRiskFilter] = useState('All risk levels');
  const [dueFilter, setDueFilter] = useState<'all' | 'due_or_never' | UniverseDueKey>('all');
  const [showAddModal, setShowAddModal] = useState(false);
  const [addModalStep, setAddModalStep] = useState(0);
  const [editModalStep, setEditModalStep] = useState(0);
  const [universeFormError, setUniverseFormError] = useState<string | null>(null);

  const buildDefaultCriteria = (): UniverseRiskCriterion[] => [
    { id: 'crit-1', name: 'Financial Materiality', weightPct: 30, likelihood: 4, impact: 4 },
    { id: 'crit-2', name: 'Regulatory / Compliance Exposure', weightPct: 30, likelihood: 4, impact: 4 },
    { id: 'crit-3', name: 'Control & Operational Complexity', weightPct: 25, likelihood: 3, impact: 4 },
    { id: 'crit-4', name: 'Transaction Volume / Change Velocity', weightPct: 15, likelihood: 3, impact: 3 },
  ];

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (typeFilterRef.current && !typeFilterRef.current.contains(event.target as Node)) {
        setShowTypeFilterMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Add entity form
  const [newName, setNewName] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('Operations');
  const [newType, setNewType] = useState<UniverseRecord['type']>(DEFAULT_ENTITY_TYPES[0]);
  const [newOwner, setNewOwner] = useState(
    `${DEFAULT_AUDITEE_DIRECTORY[0].head} (${DEFAULT_AUDITEE_DIRECTORY[0].unit})`
  );
  const [newAuditDivisionId, setNewAuditDivisionId] = useState('');
  const [newLikelihood, setNewLikelihood] = useState(4);
  const [newImpact, setNewImpact] = useState(4);
  const [newRiskScore, setNewRiskScore] = useState(16);
  const [newRiskNotes, setNewRiskNotes] = useState('');
  const [newRiskCriteria, setNewRiskCriteria] = useState<UniverseRiskCriterion[]>(buildDefaultCriteria);
  const [newOverridingFactor, setNewOverridingFactor] = useState('');
  const [newAttachments, setNewAttachments] = useState<UniverseAttachment[]>([]);
  const [newAttachmentRefInput, setNewAttachmentRefInput] = useState('');
  const [scoreOverridden, setScoreOverridden] = useState(false);
  const [newLastAudit, setNewLastAudit] = useState('');
  const [newCycleMonths, setNewCycleMonths] = useState(12);
  const [cycleOverridden, setCycleOverridden] = useState(false);
  const [newNextDue, setNewNextDue] = useState('');
  const [nextDueOverridden, setNextDueOverridden] = useState(false);

  // Edit entity modal form
  const [editingRecord, setEditingRecord] = useState<UniverseRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editSubtitle, setEditSubtitle] = useState('');
  const [editType, setEditType] = useState<UniverseRecord['type']>('Process');
  const [editOwner, setEditOwner] = useState('');
  const [editAuditDivisionId, setEditAuditDivisionId] = useState('');
  const [editLikelihood, setEditLikelihood] = useState(4);
  const [editImpact, setEditImpact] = useState(4);
  const [editRiskScore, setEditRiskScore] = useState(16);
  const [editRiskNotes, setEditRiskNotes] = useState('');
  const [editRiskCriteria, setEditRiskCriteria] = useState<UniverseRiskCriterion[]>(buildDefaultCriteria);
  const [editOverridingFactor, setEditOverridingFactor] = useState('');
  const [editAttachments, setEditAttachments] = useState<UniverseAttachment[]>([]);
  const [editAttachmentRefInput, setEditAttachmentRefInput] = useState('');
  const [editLastAudit, setEditLastAudit] = useState('2026-10-04');
  const [editCycleMonths, setEditCycleMonths] = useState(12);
  const [editCycleOverridden, setEditCycleOverridden] = useState(false);
  const [editNextDue, setEditNextDue] = useState('');
  const [editNextDueOverridden, setEditNextDueOverridden] = useState(false);
  const [editNextDueStatus, setEditNextDueStatus] = useState<'Overdue' | 'Due soon' | 'On track'>('On track');

  const calculateRiskLevel = (score: number, divisionId = ''): AuditRiskLevel =>
    getAuditRiskLevel(score, divisionId, auditDivisionRiskScales);

  const getCycleMonths = (level: AuditRiskLevel, divisionId = ''): number =>
    getAuditCycleMonths(level, divisionId, auditDivisionRiskScales, frequencies);

  const formatDateDisplay = (dateStr: string): string => {
    return formatDateForDisplay(dateStr) || '—';
  };

  const computeNextDueIso = (dateStr: string, months: number): string => {
    const iso = toDateInputValue(dateStr);
    if (!iso || !Number.isFinite(months) || months < 1) return '';
    const due = new Date(`${iso}T00:00:00.000Z`);
    if (isNaN(due.getTime())) return '';
    const day = due.getUTCDate();
    due.setUTCDate(1);
    due.setUTCMonth(due.getUTCMonth() + months);
    const finalDay = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth() + 1, 0)).getUTCDate();
    due.setUTCDate(Math.min(day, finalDay));
    return due.toISOString().slice(0, 10);
  };

  const computeNextDueDate = (dateStr: string, months: number): string => {
    const nextIso = computeNextDueIso(dateStr, months);
    return nextIso ? formatDateForDisplay(nextIso) : 'Pending';
  };

  const computeNextDueStatus = (nextDueIso: string): 'Overdue' | 'Due soon' | 'On track' => {
    const iso = toDateInputValue(nextDueIso);
    if (!iso) return 'On track';
    const todayIso = new Date().toISOString().slice(0, 10);
    const diffDays = Math.ceil((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000);
    if (diffDays < 0) return 'Overdue';
    if (diffDays <= 30) return 'Due soon';
    return 'On track';
  };

  const syncAddScheduleDefaults = (
    score: number,
    divisionId: string,
    lastAudit: string,
    nextCycleOverride = cycleOverridden,
    nextDueOverride = nextDueOverridden,
    explicitCycle?: number
  ) => {
    const computedCycle = explicitCycle ?? (
      nextCycleOverride
        ? newCycleMonths
        : getCycleMonths(calculateRiskLevel(score, divisionId), divisionId)
    );
    if (!nextCycleOverride && explicitCycle === undefined) {
      setNewCycleMonths(computedCycle);
    }
    if (!nextDueOverride) {
      const iso = computeNextDueIso(lastAudit, computedCycle);
      setNewNextDue(iso);
    }
  };

  const computeWeightedCriteriaValues = (criteria: UniverseRiskCriterion[]) => {
    const totalWeight = criteria.reduce((sum, c) => sum + (Number(c.weightPct) || 0), 0);
    if (criteria.length === 0 || totalWeight <= 0) {
      return { totalWeight, weightedL: 3, weightedI: 3, weightedScore: 9 };
    }
    const weightedL = Number(
      (
        criteria.reduce((sum, c) => sum + c.likelihood * (Number(c.weightPct) || 0), 0) /
        totalWeight
      ).toFixed(1)
    );
    const weightedI = Number(
      (
        criteria.reduce((sum, c) => sum + c.impact * (Number(c.weightPct) || 0), 0) /
        totalWeight
      ).toFixed(1)
    );
    const weightedScore = Math.round(
      criteria.reduce((sum, c) => sum + c.likelihood * c.impact * (Number(c.weightPct) || 0), 0) /
        totalWeight
    );
    return {
      totalWeight,
      weightedL: Math.min(5, Math.max(1, Math.round(weightedL))),
      weightedI: Math.min(5, Math.max(1, Math.round(weightedI))),
      weightedScore: Math.max(1, weightedScore),
    };
  };

  const handleOpenAddModal = () => {
    setUniverseFormError(null);
    setAddModalStep(0);
    const initialScore = newLikelihood * newImpact;
    setNewRiskScore(initialScore);
    setScoreOverridden(false);
    setNewRiskCriteria(buildDefaultCriteria());
    setNewOverridingFactor('');
    setNewAttachments([]);
    setNewAttachmentRefInput('');
    const initialCycle = getCycleMonths(calculateRiskLevel(initialScore, newAuditDivisionId), newAuditDivisionId);
    setNewCycleMonths(initialCycle);
    setCycleOverridden(false);
    setNewNextDue(newLastAudit ? computeNextDueIso(newLastAudit, initialCycle) : '');
    setNextDueOverridden(false);
    setShowAddModal(true);
  };

  const handleOpenEditModal = (rec: UniverseRecord) => {
    setUniverseFormError(null);
    setEditModalStep(0);
    setEditingRecord(rec);
    setEditName(rec.name);
    setEditSubtitle(rec.subtitle);
    setEditType(rec.type);
    setEditOwner(rec.owner);
    setEditAuditDivisionId(rec.auditDivisionId || '');
    setEditLikelihood(rec.likelihood);
    setEditImpact(rec.impact);
    setEditRiskScore(rec.riskScore);
    setEditRiskNotes(rec.riskNotes ?? '');
    setEditRiskCriteria(
      rec.riskCriteria && rec.riskCriteria.length > 0 ? rec.riskCriteria : buildDefaultCriteria()
    );
    setEditOverridingFactor(rec.overridingFactor ?? '');
    setEditAttachments(rec.attachments ?? []);
    setEditAttachmentRefInput('');
    setEditLastAudit(toDateInputValue(rec.lastAudit));
    setEditCycleMonths(rec.cycleMonths || getCycleMonths(rec.riskLevel, rec.auditDivisionId || ''));
    setEditCycleOverridden(false);
    setEditNextDue(toDateInputValue(rec.nextDue));
    setEditNextDueOverridden(false);
    setEditNextDueStatus(rec.nextDueStatus);
  };

  const availableTypeOptions = React.useMemo(() => {
    const merged = new Set<string>(dynamicEntityTypes);
    records.forEach((r) => {
      if (r.type) merged.add(r.type);
    });
    return Array.from(merged);
  }, [dynamicEntityTypes, records]);

  const filtered = records.filter((r) => {
    const matchesSearch =
      searchQuery.trim() === '' ||
      (r.code && r.code.toLowerCase().includes(searchQuery.toLowerCase())) ||
      r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.subtitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.owner.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilters.length === 0 || typeFilters.includes(r.type);
    const matchesCat =
      categoryFilter === 'All categories' ||
      r.subtitle.trim().toLowerCase() === categoryFilter.trim().toLowerCase();
    const matchedDiv = auditDivisionRiskScales.find((s) => s.id === divisionFilter);
    const matchesDivision =
      divisionFilter === 'All audit divisions' ||
      r.auditDivisionId === divisionFilter ||
      (matchedDiv
        ? r.subtitle.trim().toLowerCase().includes(matchedDiv.name.trim().toLowerCase())
        : false);
    const matchesRisk =
      riskFilter === 'All risk levels' || r.riskLevel === riskFilter;
    const dueState = computeUniverseEntityDueState(
      { name: r.name, lastAudited: r.lastAudit, nextDue: r.nextDue, cycleMonths: r.cycleMonths },
      engagements
    );
    const matchesDue =
      dueFilter === 'all'
        ? true
        : dueFilter === 'due_or_never'
        ? dueState.key === 'overdue' || dueState.key === 'never' || dueState.key === 'due'
        : dueState.key === dueFilter;
    return matchesSearch && matchesType && matchesCat && matchesDivision && matchesRisk && matchesDue;
  });

  const validateAddEntityStep = (step: number): boolean => {
    const activeScale = auditDivisionRiskScales.find((s) => s.id === newAuditDivisionId);
    const maxAllowedScore = Math.max(25, getScaleMaxScore(activeScale));
    const minAllowedScore = Math.min(1, getScaleMinScore(activeScale));
    if (step === 0) {
      if (!newName.trim() || !newSubtitle.trim() || !newType.trim() || !newOwner.trim() || !newAuditDivisionId) {
        setUniverseFormError('Complete Entity Name, Division/Category, Audit Division, Entity Type, and Process Owner before continuing.');
        return false;
      }
    } else if (step === 1) {
      if (
        !Number.isInteger(newLikelihood) ||
        newLikelihood < 1 ||
        newLikelihood > 5 ||
        !Number.isInteger(newImpact) ||
        newImpact < 1 ||
        newImpact > 5 ||
        !Number.isFinite(newRiskScore) ||
        newRiskScore < minAllowedScore ||
        newRiskScore > maxAllowedScore
      ) {
        setUniverseFormError(`Enter valid Likelihood (1–5), Impact (1–5), and Risk Score (${minAllowedScore}–${maxAllowedScore}).`);
        return false;
      }
    } else if (step === 2) {
      if (
        !newLastAudit ||
        !Number.isInteger(newCycleMonths) ||
        newCycleMonths < 1 ||
        newCycleMonths > 60
      ) {
        setUniverseFormError('Provide a valid Last Audit Date and Audit Cycle (1–60 months) before continuing.');
        return false;
      }
    }
    setUniverseFormError(null);
    return true;
  };

  const handleAddEntity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateAddEntityStep(0)) {
      setAddModalStep(0);
      return;
    }
    if (!validateAddEntityStep(1)) {
      setAddModalStep(1);
      return;
    }
    if (!validateAddEntityStep(2)) {
      setAddModalStep(2);
      return;
    }
    setUniverseFormError(null);
    let seq = nextIdentifierSequence(
      records.map((record) => ({ id: record.id, code: record.code })),
      'AU'
    );
    const existingCodes = new Set(
      records.map((record) => (record.code || record.id || '').trim().toUpperCase())
    );
    while (existingCodes.has(formatIdentifier('AU', seq).toUpperCase())) {
      seq += 1;
    }
    const identifier = formatIdentifier('AU', seq);
    const score = newRiskScore;
    const riskLevel: AuditRiskLevel = calculateRiskLevel(score, newAuditDivisionId);
    const cycleMonths = newCycleMonths > 0 ? newCycleMonths : getCycleMonths(riskLevel, newAuditDivisionId);
    const formattedLastAudit = formatDateDisplay(newLastAudit);
    const nextDueIso = newNextDue || computeNextDueIso(newLastAudit, cycleMonths);
    const nextDue = nextDueIso ? formatDateDisplay(nextDueIso) : computeNextDueDate(newLastAudit, cycleMonths);
    const nextDueStatus = computeNextDueStatus(nextDueIso);

    const added: UniverseRecord = {
      id: identifier.toLowerCase(),
      code: identifier,
      name: newName.trim(),
      subtitle: newSubtitle.trim(),
      type: newType,
      auditDivisionId: newAuditDivisionId,
      owner: newOwner.trim(),
      riskNotes: newRiskNotes.trim(),
      riskCriteria: newRiskCriteria,
      overridingFactor: newOverridingFactor.trim() || undefined,
      attachments: newAttachments,
      likelihood: newLikelihood,
      impact: newImpact,
      riskScore: score,
      riskLevel,
      cycleMonths,
      lastAudit: formattedLastAudit,
      nextDue,
      nextDueStatus,
      addedBy: getCurrentAccountEmail(),
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    };
    setRecords((prev) => [added, ...prev]);

    if (onAddUniverseEntity) {
      onAddUniverseEntity({
        id: added.id,
        code: identifier,
        name: added.name,
        division: added.subtitle,
        category: added.type,
        auditDivisionId: added.auditDivisionId,
        likelihood: added.likelihood,
        impact: added.impact,
        riskScore: added.riskScore,
        riskLevel: added.riskLevel,
        lastAudited: added.lastAudit,
        nextDue: added.nextDue,
        cycleMonths: added.cycleMonths,
        defaultLead: added.owner,
        riskNotes: added.riskNotes,
        riskCriteria: added.riskCriteria,
        overridingFactor: added.overridingFactor,
        attachments: added.attachments,
        addedBy: added.addedBy,
        modifiedBy: added.modifiedBy,
        modifiedAt: added.modifiedAt,
      });
    }

    setNewName('');
    setNewRiskNotes('');
    setNewOverridingFactor('');
    setNewAttachments([]);
    setNewAttachmentRefInput('');
    setScoreOverridden(false);
    setCycleOverridden(false);
    setNextDueOverridden(false);
    setNewAuditDivisionId('');
    setNewLastAudit('');
    setNewNextDue('');
    setShowAddModal(false);
  };

  const validateEditEntityStep = (step: number): boolean => {
    const activeScale = auditDivisionRiskScales.find((s) => s.id === editAuditDivisionId);
    const maxAllowedScore = Math.max(25, getScaleMaxScore(activeScale));
    const minAllowedScore = Math.min(1, getScaleMinScore(activeScale));
    if (step === 0) {
      if (!editName.trim() || !editSubtitle.trim() || !editType.trim() || !editOwner.trim()) {
        setUniverseFormError('Complete Entity Name, Division/Category, Entity Type, and Process Owner before continuing.');
        return false;
      }
    } else if (step === 1) {
      if (
        !Number.isInteger(editLikelihood) ||
        editLikelihood < 1 ||
        editLikelihood > 5 ||
        !Number.isInteger(editImpact) ||
        editImpact < 1 ||
        editImpact > 5 ||
        !Number.isFinite(editRiskScore) ||
        editRiskScore < minAllowedScore ||
        editRiskScore > maxAllowedScore
      ) {
        setUniverseFormError(`Enter valid Likelihood (1–5), Impact (1–5), and Risk Score (${minAllowedScore}–${maxAllowedScore}).`);
        return false;
      }
    } else if (step === 2) {
      if (!Number.isInteger(editCycleMonths) || editCycleMonths < 1 || editCycleMonths > 60) {
        setUniverseFormError('Audit Cycle must be between 1 and 60 months.');
        return false;
      }
    }
    setUniverseFormError(null);
    return true;
  };

  const handleSaveEditEntity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;
    if (!validateEditEntityStep(0)) {
      setEditModalStep(0);
      return;
    }
    if (!validateEditEntityStep(1)) {
      setEditModalStep(1);
      return;
    }
    if (!validateEditEntityStep(2)) {
      setEditModalStep(2);
      return;
    }
    setUniverseFormError(null);

    const score = editRiskScore;
    const riskLevel: AuditRiskLevel = calculateRiskLevel(score, editAuditDivisionId);
    const cycleMonths = editCycleMonths || getCycleMonths(riskLevel, editAuditDivisionId);
    const formattedLastAudit = formatDateDisplay(editLastAudit);
    const nextDueIso = editNextDue.trim() || computeNextDueIso(editLastAudit, cycleMonths);
    const nextDue = nextDueIso
      ? formatDateDisplay(nextDueIso)
      : computeNextDueDate(editLastAudit, cycleMonths);

    const updated: UniverseRecord = {
      ...editingRecord,
      code: editingRecord.code,
      name: editName.trim(),
      subtitle: editSubtitle.trim(),
      type: editType,
      auditDivisionId: editAuditDivisionId || undefined,
      owner: editOwner.trim(),
      riskNotes: editRiskNotes.trim(),
      riskCriteria: editRiskCriteria,
      overridingFactor: editOverridingFactor.trim() || undefined,
      attachments: editAttachments,
      likelihood: editLikelihood,
      impact: editImpact,
      riskScore: score,
      riskLevel,
      cycleMonths,
      lastAudit: formattedLastAudit,
      nextDue,
      nextDueStatus: editNextDueStatus,
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    };

    setRecords((prev) => prev.map((r) => (r.id === editingRecord.id ? updated : r)));

    if (onUpdateUniverseEntity) {
      const currentEntity = universe.find((entity) => entity.id === updated.id);
      onUpdateUniverseEntity({
        id: updated.id,
        code: updated.code || currentEntity?.code || formatIdentifier('AU', 1),
        name: updated.name,
        division: updated.subtitle,
        category: updated.type,
        auditDivisionId: updated.auditDivisionId,
        likelihood: updated.likelihood,
        impact: updated.impact,
        riskScore: updated.riskScore,
        riskLevel: updated.riskLevel,
        lastAudited: updated.lastAudit,
        nextDue: updated.nextDue,
        cycleMonths: updated.cycleMonths,
        defaultLead: updated.owner,
        riskNotes: updated.riskNotes,
        riskCriteria: updated.riskCriteria,
        overridingFactor: updated.overridingFactor,
        attachments: updated.attachments,
        addedBy: updated.addedBy,
        modifiedBy: updated.modifiedBy,
        modifiedAt: updated.modifiedAt,
      });
    }

    setEditingRecord(null);
  };

  return (
    <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[19px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
            Audit universe
          </h2>
          <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
            All auditable entities (departments, branches, products, IT systems) with inherent risk scoring and audit cycle tracking.
          </p>
        </div>

        {canEditUniverse && (
          <button
            type="button"
            onClick={handleOpenAddModal}
            className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
          >
            Add entity
          </button>
        )}
      </div>

      {/* Connected Workflow Strip: Universe -> Annual Plan -> Fieldwork */}
      <div className="mt-4 px-3.5 py-2.5 rounded-md border border-purple-200/75 dark:border-purple-300/20 bg-purple-50/55 dark:bg-purple-500/10 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 dark:text-purple-100">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-[#492785] dark:text-purple-200">Workflow connection:</span>
          <span>1. Rate entity &amp; cycle in <strong>Audit Universe</strong></span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          <span>2. Schedule via <strong>Plan audit</strong> or <strong>Annual Plan &rarr; Draft from universe</strong></span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          <span>3. Execute in <strong>Fieldwork</strong> (completed audits auto-update Last Audit &amp; Next Due)</span>
        </div>
        {onViewInAnnualPlan && (
          <button
            type="button"
            onClick={() => onViewInAnnualPlan('')}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#492785] dark:text-purple-200 hover:underline cursor-pointer whitespace-nowrap"
          >
            <span>Open Annual Plan</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Filter Bar matching Audit-Management-System (2).png */}
      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search ID, entity, division, owner"
          className="w-full sm:w-64 px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 placeholder:text-slate-400 focus:outline-none focus:border-[#492785]"
        />

        {/* Multi-selection filter for Entity Types */}
        <div ref={typeFilterRef} className="relative">
          <button
            type="button"
            aria-label="Filter by entity types"
            onClick={() => setShowTypeFilterMenu((open) => !open)}
            className={`inline-flex items-center gap-2 px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border rounded-md text-xs font-medium cursor-pointer focus:outline-none ${
              typeFilters.length > 0
                ? 'border-[#492785] text-[#492785] dark:text-purple-300 bg-purple-50/50 dark:bg-purple-500/10'
                : 'border-slate-300/90 dark:border-purple-300/25 text-slate-800 dark:text-purple-100'
            }`}
          >
            <span>
              {typeFilters.length === 0
                ? 'All types'
                : typeFilters.length === 1
                ? typeFilters[0]
                : `${typeFilters.length} types selected`}
            </span>
            <span className="text-[10px] text-slate-400 dark:text-purple-300/55">▾</span>
          </button>

          {showTypeFilterMenu && (
            <div className="absolute left-0 mt-1.5 w-60 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-200/85 dark:border-purple-300/15 rounded-lg shadow-lg p-2 z-30 text-xs">
              <div className="flex items-center justify-between px-2 py-1 border-b border-slate-200/60 dark:border-purple-300/10 mb-1">
                <span className="font-semibold text-slate-700 dark:text-purple-200">Entity types</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTypeFilters([...availableTypeOptions])}
                    className="text-[11px] font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setTypeFilters([])}
                    className="text-[11px] font-medium text-slate-500 dark:text-purple-300/75 hover:text-slate-800 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="max-h-52 overflow-y-auto space-y-0.5">
                {availableTypeOptions.map((et) => {
                  const checked = typeFilters.includes(et);
                  return (
                    <label
                      key={et}
                      className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-purple-50/70 dark:hover:bg-white/10 cursor-pointer text-slate-800 dark:text-purple-100"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setTypeFilters((prev) =>
                            prev.includes(et)
                              ? prev.filter((item) => item !== et)
                              : [...prev, et]
                          )
                        }
                        className="accent-[#492785]"
                      />
                      <span className="truncate">{et}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <select
          aria-label="Filter by division or category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
        >
          <option value="All categories">All categories / units</option>
          {dynamicCategories.map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>

        <select
          aria-label="Filter by audit division"
          value={divisionFilter}
          onChange={(e) => setDivisionFilter(e.target.value)}
          className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
        >
          <option value="All audit divisions">All audit divisions</option>
          {auditDivisionRiskScales.map((scale) => (
            <option key={scale.id} value={scale.id}>{scale.name}</option>
          ))}
        </select>

        <select
          aria-label="Filter by risk level"
          value={riskFilter}
          onChange={(e) => setRiskFilter(e.target.value)}
          className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
        >
          <option value="All risk levels">All risk levels</option>
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>

        <select
          aria-label="Filter by due status"
          value={dueFilter}
          onChange={(e) => setDueFilter(e.target.value as typeof dueFilter)}
          className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
        >
          <option value="all">Any due status</option>
          <option value="due_or_never">Overdue, due, or never audited</option>
          <option value="overdue">Overdue only</option>
          <option value="never">Never audited</option>
          <option value="due">Due within 90 days</option>
          <option value="scheduled">Scheduled in plan</option>
          <option value="ok">Not due</option>
        </select>

        {(typeFilters.length > 0 || categoryFilter !== 'All categories' || divisionFilter !== 'All audit divisions' || riskFilter !== 'All risk levels' || dueFilter !== 'all' || searchQuery.trim() !== '') && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setTypeFilters([]);
              setCategoryFilter('All categories');
              setDivisionFilter('All audit divisions');
              setRiskFilter('All risk levels');
              setDueFilter('all');
            }}
            className="text-xs font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer px-1.5"
          >
            Reset filters
          </button>
        )}
      </div>

      {/* Table matching Audit-Management-System (2).png */}
      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
              <th className="py-2.5 pr-4">ID</th>
              <th className="py-2.5 pr-4">ENTITY</th>
              <th className="py-2.5 px-4">TYPE</th>
              <th className="py-2.5 px-4">AUDIT DIVISION</th>
              <th className="py-2.5 px-4">OWNER</th>
              <th className="py-2.5 px-4">L × I</th>
              <th className="py-2.5 px-4">RISK</th>
              <th className="py-2.5 px-4">CYCLE</th>
              <th className="py-2.5 px-4">LAST AUDIT</th>
              <th className="py-2.5 px-4">NEXT DUE</th>
              <th className="py-2.5 px-4">ADDED BY</th>
              <th className="py-2.5 px-4">MODIFIED BY</th>
              <th className="py-2.5 px-4">LAST MODIFIED</th>
              <th className="py-2.5 pl-4 text-right">ACTIONS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-[13px] tabular-nums">
            {filtered.map((rec, index) => {
              const identifier =
                rec.code && /^AU-\d+$/i.test(rec.code)
                  ? rec.code.toUpperCase()
                  : normalizeLegacyIdentifier(rec.code || rec.id, 'AU', index + 1);
              const cycle = rec.cycleMonths || getCycleMonths(rec.riskLevel, rec.auditDivisionId);
              const divisionName = auditDivisionRiskScales.find(
                (scale) => scale.id === rec.auditDivisionId
              )?.name;
              const liveDueState = computeUniverseEntityDueState(
                { name: rec.name, lastAudited: rec.lastAudit, nextDue: rec.nextDue, cycleMonths: cycle },
                engagements
              );

              return (
                <tr key={rec.id} className="hover:bg-purple-50/60 dark:hover:bg-white/10 transition-colors">
                  <td className="py-3.5 pr-4 font-mono-tabular text-xs font-semibold text-slate-800 dark:text-purple-100 whitespace-nowrap">
                    {identifier}
                  </td>
                  <td className="py-3.5 pr-4">
                    <div className="font-bold text-slate-900 dark:text-purple-50">{rec.name}</div>
                    <div className="text-[10px] text-slate-500 dark:text-purple-300/75 mt-0.5 font-mono-tabular flex items-center gap-2">
                      <span>{identifier}</span>
                      {(rec.attachments?.length || 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[#492785] dark:text-purple-300 font-semibold">
                          <Paperclip className="w-3 h-3" />
                          {rec.attachments?.length}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">{rec.subtitle}</div>
                  </td>
                  <td className="py-3.5 px-4 text-slate-700 dark:text-purple-200">{rec.type}</td>
                  <td className="py-3.5 px-4 text-slate-700 dark:text-purple-200">{divisionName || 'Unassigned'}</td>
                  <td className="py-3.5 px-4 text-slate-800 dark:text-purple-100">{rec.owner}</td>
                  <td className="py-3.5 px-4 font-mono-tabular text-xs font-semibold text-slate-800 dark:text-purple-100">
                    {rec.likelihood} × {rec.impact} = {rec.riskScore}
                  </td>
                  <td className="py-3.5 px-4">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-xs font-bold text-white ${
                        rec.riskLevel === 'High'
                          ? 'bg-[#D97724]'
                          : rec.riskLevel === 'Medium'
                          ? 'bg-[#C99E2C]'
                          : 'bg-[#519E66]'
                      }`}
                    >
                      {rec.riskLevel}
                    </span>
                    {rec.overridingFactor && (
                      <div
                        title={rec.overridingFactor}
                        className="text-[10px] font-semibold text-[#492785] dark:text-purple-300 mt-0.5 truncate max-w-[110px]"
                      >
                        Overridden
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-slate-700 dark:text-purple-200">Every {cycle} mo</td>
                  <td className="py-3.5 px-4 text-slate-800 dark:text-purple-100">{rec.lastAudit}</td>
                  <td className="py-3.5 px-4">
                    <div className="text-slate-900 dark:text-purple-50 font-medium">{rec.nextDue}</div>
                    <div
                      className={`text-xs font-medium mt-0.5 ${
                        liveDueState.key === 'overdue'
                          ? 'text-[#B93829]'
                          : liveDueState.key === 'due' || liveDueState.key === 'never'
                          ? 'text-[#D97724]'
                          : liveDueState.key === 'scheduled'
                          ? 'text-[#492785] dark:text-purple-300'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {liveDueState.label}
                    </div>
                    {liveDueState.openEngagement && (
                      <button
                        type="button"
                        onClick={() => onViewInAnnualPlan?.(liveDueState.openEngagement!.ref)}
                        className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-100/75 dark:bg-purple-500/20 text-[10.5px] font-mono-tabular font-semibold text-[#492785] dark:text-purple-200 hover:bg-purple-200/80 dark:hover:bg-purple-500/30 cursor-pointer"
                        title="Open linked engagement in Annual Audit Plan"
                      >
                        <span>{liveDueState.openEngagement.ref} · {liveDueState.openEngagement.status}</span>
                        <ArrowRight className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-slate-700 dark:text-purple-200 text-xs break-all">
                    {rec.addedBy || '—'}
                  </td>
                  <td className="py-3.5 px-4 text-slate-700 dark:text-purple-200 text-xs break-all">
                    {rec.modifiedBy || '—'}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 dark:text-purple-200/80 text-xs whitespace-nowrap">
                    {formatAuditDate(rec.modifiedAt)}
                  </td>
                  <td className="py-3.5 pl-4 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {liveDueState.openEngagement && onViewInAnnualPlan && (
                        <button
                          type="button"
                          onClick={() => onViewInAnnualPlan(liveDueState.openEngagement!.ref)}
                          className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 hover:bg-purple-50/70 dark:hover:bg-white/10 text-[#492785] dark:text-purple-200 border border-purple-200 dark:border-purple-300/25 rounded text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
                        >
                          View in Plan
                        </button>
                      )}
                      {canEditUniverse && !liveDueState.openEngagement && onPlanAuditFromUniverse && (
                        <button
                          type="button"
                          onClick={() => onPlanAuditFromUniverse(rec.id)}
                          className="px-2.5 py-1 bg-[#492785] hover:bg-[#3b1f6b] text-white rounded text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
                        >
                          Plan audit
                        </button>
                      )}
                      {canEditUniverse && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(rec)}
                            className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-100/60 dark:hover:bg-purple-500/20 text-[#492785] dark:text-purple-300 border border-purple-200 rounded text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRecords((prev) => prev.filter((item) => item.id !== rec.id));
                              if (onDeleteUniverseEntity) {
                                onDeleteUniverseEntity(rec.id);
                              }
                            }}
                            className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-700 dark:text-purple-200 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Remove
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}

            {filtered.length === 0 && (
              <tr>
                <td colSpan={14} className="py-12 text-center">
                  <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                    <div className="w-12 h-12 rounded-full bg-purple-100/55 dark:bg-white/[0.08] flex items-center justify-center text-slate-400 dark:text-purple-300/55 mb-3">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                      </svg>
                    </div>
                    {records.length === 0 ? (
                      <>
                        <p className="text-sm font-semibold text-slate-800 dark:text-purple-100">No auditable entities found</p>
                        <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1 mb-4">
                          {canEditUniverse
                            ? 'The audit universe is currently clean and ready. Click "Add entity" to register your first auditable department, process, or system.'
                            : 'No auditable entities are currently registered in your visible scope.'}
                        </p>
                        {canEditUniverse && (
                          <button
                            type="button"
                            onClick={handleOpenAddModal}
                            className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
                          >
                            + Add Auditable Entity
                          </button>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-purple-300/75">No auditable entities match your current filter criteria.</p>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Modal: Add Entity */}
      {showAddModal && (() => {
        const addSections: FormSectionDef[] = [
          {
            id: 'details',
            label: 'Entity Details',
            description: 'Define the auditable entity name, classification, audit division, and process owner.',
          },
          {
            id: 'risk',
            label: 'Risk Assessment',
            description: 'Score likelihood and impact, confirm or override the risk score, and document rationale.',
          },
          {
            id: 'dates',
            label: 'Dates & Cycle',
            description: 'Set the last audit date, review cycle in months, and next scheduled due date.',
          },
          {
            id: 'trail',
            label: 'Record & Trail',
            description: 'Review the entity summary and audit trail metadata before adding to the universe.',
          },
        ];
        const computedAddLevel = calculateRiskLevel(newRiskScore, newAuditDivisionId);
        const addDivisionName = auditDivisionRiskScales.find((s) => s.id === newAuditDivisionId)?.name || 'Unassigned';
        const previewNextDueIso = newNextDue || computeNextDueIso(newLastAudit, newCycleMonths);
        const currentActor = getCurrentAccountEmail();

        return (
          <SectionedModalForm
            title="Add Auditable Entity to Universe"
            subtitle="Register a new process, branch, or system into the risk-based audit universe."
            sections={addSections}
            currentStep={addModalStep}
            onStepChange={(next) => {
              if (next > addModalStep && !validateAddEntityStep(addModalStep)) return;
              setUniverseFormError(null);
              setAddModalStep(next);
            }}
            onBeforeNext={(step) => validateAddEntityStep(step)}
            onClose={() => {
              setUniverseFormError(null);
              setShowAddModal(false);
            }}
            onSubmit={handleAddEntity}
            submitLabel="Save entity"
            error={universeFormError}
          >
            {addModalStep === 0 && (
              <div className="space-y-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Entity Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Davao Regional Lending Hub"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 placeholder:text-slate-400 dark:placeholder:text-purple-300/45 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Division / Category *
                    </label>
                    <select
                      required
                      value={newSubtitle}
                      onChange={(e) => {
                        const cat = e.target.value;
                        setNewSubtitle(cat);
                        if (!newAuditDivisionId) {
                          const match = auditDivisionRiskScales.find(
                            (s) => s.name.trim().toLowerCase() === cat.trim().toLowerCase()
                          );
                          if (match) {
                            setNewAuditDivisionId(match.id);
                            syncAddScheduleDefaults(newRiskScore, match.id, newLastAudit);
                          }
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      {dynamicCategories.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Audit Division *
                    </label>
                    <select
                      required
                      value={newAuditDivisionId}
                      onChange={(e) => {
                        const divId = e.target.value;
                        setNewAuditDivisionId(divId);
                        syncAddScheduleDefaults(newRiskScore, divId, newLastAudit);
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      <option value="">Select audit division</option>
                      {auditDivisionRiskScales.map((scale) => (
                        <option key={scale.id} value={scale.id}>{scale.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Entity Type *
                    </label>
                    <select
                      required
                      value={newType}
                      onChange={(e) =>
                        setNewType(e.target.value as UniverseRecord['type'])
                      }
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      {dynamicEntityTypes.map((et) => (
                        <option key={et} value={et}>{et}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Process Owner *
                    </label>
                    <select
                      required
                      value={newOwner}
                      onChange={(e) => setNewOwner(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      {dynamicOwners.map((owner, idx) => (
                        <option key={owner.id || `${owner.head}-${owner.unit}-${idx}`} value={`${owner.head} (${owner.unit})`}>
                          {owner.head} — {owner.unit}
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const matched = dynamicOwners.find((o) => `${o.head} (${o.unit})` === newOwner);
                      return matched ? (
                        <p className="text-[10.5px] text-slate-500 dark:text-purple-300/75 mt-1">
                          {matched.title}{matched.email ? ` · ${matched.email}` : ''}{matched.reportsTo ? ` · Reports to: ${matched.reportsTo}` : ''}
                        </p>
                      ) : null;
                    })()}
                  </div>
                </div>
              </div>
            )}

            {addModalStep === 1 && (
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Likelihood (1–5) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={5}
                      value={newLikelihood}
                      onChange={(e) => {
                        const l = Number(e.target.value);
                        setNewLikelihood(l);
                        if (!scoreOverridden) {
                          const nextScore = l * newImpact;
                          setNewRiskScore(nextScore);
                          syncAddScheduleDefaults(nextScore, newAuditDivisionId, newLastAudit);
                        }
                      }}
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Impact (1–5) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={5}
                      value={newImpact}
                      onChange={(e) => {
                        const i = Number(e.target.value);
                        setNewImpact(i);
                        if (!scoreOverridden) {
                          const nextScore = newLikelihood * i;
                          setNewRiskScore(nextScore);
                          syncAddScheduleDefaults(nextScore, newAuditDivisionId, newLastAudit);
                        }
                      }}
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                </div>

                <div className="bg-purple-50/75 dark:bg-purple-500/10 border border-purple-200/80 dark:border-purple-300/20 rounded-md p-3">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-semibold text-[#492785] dark:text-purple-300">
                      Risk Score (Auditor Defined)
                    </label>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold text-white ${
                        computedAddLevel === 'High'
                          ? 'bg-[#D97724]'
                          : computedAddLevel === 'Medium'
                          ? 'bg-[#C99E2C]'
                          : 'bg-[#519E66]'
                      }`}
                    >
                      {computedAddLevel} Risk (Score: {newRiskScore})
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-purple-300/75 mb-2">
                    Auditor may define or directly override the risk score per entity (Calculated: {newLikelihood} × {newImpact} = {newLikelihood * newImpact}).
                    {(() => {
                      const activeScale = auditDivisionRiskScales.find((s) => s.id === newAuditDivisionId);
                      return activeScale
                        ? ` Division scale (${activeScale.name}, ${getScaleMinScore(activeScale)}–${getScaleMaxScore(activeScale)}): High ≥ ${activeScale.highMinScore}, Medium ≥ ${activeScale.mediumMinScore}.`
                        : '';
                    })()}
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={(() => {
                        const activeScale = auditDivisionRiskScales.find((s) => s.id === newAuditDivisionId);
                        return Math.min(1, getScaleMinScore(activeScale));
                      })()}
                      max={(() => {
                        const activeScale = auditDivisionRiskScales.find((s) => s.id === newAuditDivisionId);
                        return Math.max(25, getScaleMaxScore(activeScale));
                      })()}
                      required
                      value={newRiskScore}
                      onChange={(e) => {
                        const nextScore = Number(e.target.value);
                        setNewRiskScore(nextScore);
                        setScoreOverridden(true);
                        syncAddScheduleDefaults(nextScore, newAuditDivisionId, newLastAudit);
                      }}
                      className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-bold text-slate-900 dark:text-purple-50"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const nextScore = newLikelihood * newImpact;
                        setNewRiskScore(nextScore);
                        setScoreOverridden(false);
                        syncAddScheduleDefaults(nextScore, newAuditDivisionId, newLastAudit);
                      }}
                      className="px-2.5 py-2 text-[11px] font-semibold text-slate-600 dark:text-purple-200/80 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-200/85 dark:border-purple-300/15 rounded hover:bg-purple-50/70 dark:hover:bg-white/10 shrink-0 cursor-pointer"
                    >
                      Reset to L × I
                    </button>
                  </div>
                </div>

                {/* Weighted Risk Criteria Matrix (AU-04..06) */}
                {(() => {
                  const summary = computeWeightedCriteriaValues(newRiskCriteria);
                  return (
                    <div className="border border-slate-200/85 dark:border-purple-300/15 rounded-md p-3 bg-white/70 dark:bg-white/[0.03] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900 dark:text-purple-50">
                            Weighted Risk Criteria Matrix
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-purple-300/75">
                            Weight total: <strong className={summary.totalWeight === 100 ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}>{summary.totalWeight}%</strong> · Weighted L×I: {summary.weightedL} × {summary.weightedI} = {summary.weightedScore}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setNewLikelihood(summary.weightedL);
                              setNewImpact(summary.weightedI);
                              setNewRiskScore(summary.weightedScore);
                              setScoreOverridden(false);
                              syncAddScheduleDefaults(summary.weightedScore, newAuditDivisionId, newLastAudit);
                            }}
                            className="px-2.5 py-1 rounded bg-[#492785] hover:bg-[#3b1f6b] text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Apply weighted score
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setNewRiskCriteria((prev) => [
                                ...prev,
                                { id: `crit-${Date.now()}`, name: 'New risk criterion', weightPct: 10, likelihood: 3, impact: 3 },
                              ])
                            }
                            className="px-2 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 text-[11px] font-semibold text-slate-700 dark:text-purple-200 cursor-pointer"
                          >
                            + Add criterion
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        {newRiskCriteria.map((crit) => (
                          <div key={crit.id} className="grid grid-cols-12 gap-1.5 items-center text-[11px]">
                            <input
                              type="text"
                              value={crit.name}
                              onChange={(e) =>
                                setNewRiskCriteria((prev) =>
                                  prev.map((c) => (c.id === crit.id ? { ...c, name: e.target.value } : c))
                                )
                              }
                              className="col-span-5 px-2 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                            />
                            <input
                              type="number"
                              min={0}
                              max={100}
                              title="Weight %"
                              value={crit.weightPct}
                              onChange={(e) =>
                                setNewRiskCriteria((prev) =>
                                  prev.map((c) => (c.id === crit.id ? { ...c, weightPct: Number(e.target.value) } : c))
                                )
                              }
                              className="col-span-2 px-1.5 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 tabular-nums"
                            />
                            <input
                              type="number"
                              min={1}
                              max={5}
                              title="Likelihood (1-5)"
                              value={crit.likelihood}
                              onChange={(e) =>
                                setNewRiskCriteria((prev) =>
                                  prev.map((c) => (c.id === crit.id ? { ...c, likelihood: Number(e.target.value) } : c))
                                )
                              }
                              className="col-span-2 px-1.5 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 tabular-nums"
                            />
                            <input
                              type="number"
                              min={1}
                              max={5}
                              title="Impact (1-5)"
                              value={crit.impact}
                              onChange={(e) =>
                                setNewRiskCriteria((prev) =>
                                  prev.map((c) => (c.id === crit.id ? { ...c, impact: Number(e.target.value) } : c))
                                )
                              }
                              className="col-span-2 px-1.5 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={newRiskCriteria.length <= 1}
                              onClick={() =>
                                setNewRiskCriteria((prev) => prev.filter((c) => c.id !== crit.id))
                              }
                              className="col-span-1 text-center text-slate-400 hover:text-rose-600 disabled:opacity-40 cursor-pointer"
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Overriding / Qualitative Factor {scoreOverridden ? '(Recommended for override)' : '(Optional)'}
                  </label>
                  <input
                    type="text"
                    value={newOverridingFactor}
                    onChange={(e) => setNewOverridingFactor(e.target.value)}
                    placeholder="e.g. BSP regulatory directive, recent fraud incident, or system migration"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 placeholder:text-slate-400 dark:placeholder:text-purple-300/45 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Risk Notes &amp; Assessment Rationale
                  </label>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={newRiskNotes}
                    onChange={(e) => setNewRiskNotes(e.target.value)}
                    placeholder="Document the rationale for this entity's risk assessment."
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 placeholder:text-slate-400 dark:placeholder:text-purple-300/45 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>

                {/* Risk Assessment Supporting Attachments (AU-08) */}
                <div className="border border-slate-200/85 dark:border-purple-300/15 rounded-md p-3 bg-white/60 dark:bg-white/[0.02] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-purple-200">
                      Supporting Attachments ({newAttachments.length})
                    </span>
                    <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white dark:bg-[#24193E] text-[11px] font-semibold text-slate-800 dark:text-purple-100 cursor-pointer">
                      <Paperclip className="w-3 h-3" />
                      <span>Upload file</span>
                      <input
                        type="file"
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          setNewAttachments((prev) => [
                            ...prev,
                            {
                              id: `uatt-${Date.now()}`,
                              name: f.name,
                              size: `${Math.max(1, Math.round(f.size / 1024))} KB`,
                              uploadedAt: formatAuditDate(new Date().toISOString()),
                              uploadedBy: getCurrentAccountEmail(),
                            },
                          ]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newAttachmentRefInput}
                      onChange={(e) => setNewAttachmentRefInput(e.target.value)}
                      placeholder="Or add document reference (e.g. BSP Memo 2026-04.pdf)"
                      className="flex-1 px-2.5 py-1.5 text-[11px] rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const ref = newAttachmentRefInput.trim();
                        if (!ref) return;
                        setNewAttachments((prev) => [
                          ...prev,
                          {
                            id: `uatt-${Date.now()}`,
                            name: ref,
                            size: 'Reference',
                            uploadedAt: formatAuditDate(new Date().toISOString()),
                            uploadedBy: getCurrentAccountEmail(),
                          },
                        ]);
                        setNewAttachmentRefInput('');
                      }}
                      className="px-2.5 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 text-[11px] font-semibold text-[#492785] dark:text-purple-300 cursor-pointer"
                    >
                      Attach ref
                    </button>
                  </div>
                  {newAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {newAttachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-500/15 border border-purple-200 dark:border-purple-400/25 text-[11px] text-slate-800 dark:text-purple-100"
                        >
                          <span>{att.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setNewAttachments((prev) => prev.filter((item) => item.id !== att.id))
                            }
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            ✕
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {addModalStep === 2 && (
              <div className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Last Audit Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={newLastAudit}
                      onChange={(e) => {
                        const date = e.target.value;
                        setNewLastAudit(date);
                        syncAddScheduleDefaults(newRiskScore, newAuditDivisionId, date, cycleOverridden, nextDueOverridden, newCycleMonths);
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-semibold text-slate-700 dark:text-purple-200">
                        Cycle (Months) *
                      </label>
                      {cycleOverridden && (
                        <button
                          type="button"
                          onClick={() => {
                            const defaultCycle = getCycleMonths(computedAddLevel, newAuditDivisionId);
                            setCycleOverridden(false);
                            setNewCycleMonths(defaultCycle);
                            if (!nextDueOverridden && newLastAudit) {
                              setNewNextDue(computeNextDueIso(newLastAudit, defaultCycle));
                            }
                          }}
                          className="text-[10px] font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      required
                      min={1}
                      max={60}
                      value={newCycleMonths}
                      onChange={(e) => {
                        const nextCycle = Number(e.target.value);
                        setNewCycleMonths(nextCycle);
                        setCycleOverridden(true);
                        if (!nextDueOverridden && newLastAudit) {
                          setNewNextDue(computeNextDueIso(newLastAudit, nextCycle));
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100 tabular-nums"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-semibold text-slate-700 dark:text-purple-200">
                        Next Due Date
                      </label>
                      {nextDueOverridden && (
                        <button
                          type="button"
                          onClick={() => {
                            setNextDueOverridden(false);
                            setNewNextDue(newLastAudit ? computeNextDueIso(newLastAudit, newCycleMonths) : '');
                          }}
                          className="text-[10px] font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <input
                      type="date"
                      value={newNextDue}
                      onChange={(e) => {
                        setNewNextDue(e.target.value);
                        setNextDueOverridden(true);
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-purple-300/75 leading-relaxed">
                  Cycle defaults to {computedAddLevel} risk ({getCycleMonths(computedAddLevel, newAuditDivisionId)} months) and Next Due follows Last Audit Date + Cycle; both remain editable.
                </p>
              </div>
            )}

            {addModalStep === 3 && (
              <AuditTrailSection
                summaryItems={[
                  { label: 'Entity Name', value: newName.trim() || '—' },
                  { label: 'Division / Category', value: newSubtitle || '—' },
                  { label: 'Audit Division', value: addDivisionName },
                  { label: 'Entity Type', value: newType || '—' },
                  { label: 'Process Owner', value: newOwner || '—' },
                  { label: 'Risk Rating & Score', value: `${computedAddLevel} Risk (${newRiskScore})` },
                  {
                    label: 'Audit Schedule',
                    value: `${newLastAudit ? formatDateDisplay(newLastAudit) : '—'} → ${previewNextDueIso ? formatDateDisplay(previewNextDueIso) : 'Pending'} (${newCycleMonths} mo.)`,
                  },
                ]}
                trailItems={[
                  { label: 'Entity Reference', value: 'Auto-assigned (AU-XXX) on save' },
                  { label: 'Created / Added By', value: currentActor },
                  { label: 'Last Modified By', value: currentActor },
                  { label: 'Modified Timestamp', value: 'Recorded upon submission' },
                ]}
                note="Confirm the entity details and audit schedule above. You can step back to adjust any section before saving."
              />
            )}
          </SectionedModalForm>
        );
      })()}

      {/* Modal: Edit Entity */}
      {editingRecord && (() => {
        const editSections: FormSectionDef[] = [
          {
            id: 'details',
            label: 'Entity Details',
            description: 'Update the auditable entity name, classification, audit division, and process owner.',
          },
          {
            id: 'risk',
            label: 'Risk Assessment',
            description: 'Review or update likelihood, impact, risk score, and supporting risk rationale.',
          },
          {
            id: 'dates',
            label: 'Dates & Cycle',
            description: 'Adjust last audit date, cycle length, next due date, and schedule status.',
          },
          {
            id: 'trail',
            label: 'Record & Trail',
            description: 'Inspect record creation and modification history before committing changes.',
          },
        ];
        const computedEditLevel = calculateRiskLevel(editRiskScore, editAuditDivisionId);
        const editDivisionName = auditDivisionRiskScales.find((s) => s.id === editAuditDivisionId)?.name || 'Unassigned';
        const previewEditDueIso = editNextDue.trim() || computeNextDueIso(editLastAudit, editCycleMonths);
        const currentActor = getCurrentAccountEmail();

        return (
          <SectionedModalForm
            title={`Edit Auditable Entity${editingRecord.code ? ` · ${editingRecord.code}` : ''}`}
            subtitle="Modify entity classification, risk scoring, audit cycle dates, or ownership."
            sections={editSections}
            currentStep={editModalStep}
            onStepChange={(next) => {
              if (next > editModalStep && !validateEditEntityStep(editModalStep)) return;
              setUniverseFormError(null);
              setEditModalStep(next);
            }}
            onBeforeNext={(step) => validateEditEntityStep(step)}
            onClose={() => {
              setUniverseFormError(null);
              setEditingRecord(null);
            }}
            onSubmit={handleSaveEditEntity}
            submitLabel="Update entity"
            allowQuickSave={true}
            error={universeFormError}
          >
            {editModalStep === 0 && (
              <div className="space-y-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Entity Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Division / Category *
                    </label>
                    <select
                      required
                      value={editSubtitle}
                      onChange={(e) => setEditSubtitle(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      {editSubtitle && !dynamicCategories.includes(editSubtitle) && (
                        <option value={editSubtitle}>{editSubtitle}</option>
                      )}
                      {dynamicCategories.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Audit Division
                    </label>
                    <select
                      value={editAuditDivisionId}
                      onChange={(e) => {
                        const divisionId = e.target.value;
                        const nextCycle = editCycleOverridden
                          ? editCycleMonths
                          : getCycleMonths(calculateRiskLevel(editRiskScore, divisionId), divisionId);
                        setEditAuditDivisionId(divisionId);
                        if (!editCycleOverridden) setEditCycleMonths(nextCycle);
                        if (!editNextDueOverridden) {
                          const nextDueIso = computeNextDueIso(editLastAudit, nextCycle);
                          if (nextDueIso) {
                            setEditNextDue(nextDueIso);
                            setEditNextDueStatus(computeNextDueStatus(nextDueIso));
                          }
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      <option value="">Unassigned (use fallback scale)</option>
                      {auditDivisionRiskScales.map((scale) => (
                        <option key={scale.id} value={scale.id}>{scale.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Entity Type *
                    </label>
                    <select
                      required
                      value={editType}
                      onChange={(e) =>
                        setEditType(e.target.value as UniverseRecord['type'])
                      }
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      {editType && !dynamicEntityTypes.includes(editType) && (
                        <option value={editType}>{editType}</option>
                      )}
                      {dynamicEntityTypes.map((et) => (
                        <option key={et} value={et}>{et}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Process Owner *
                    </label>
                    <select
                      required
                      value={editOwner}
                      onChange={(e) => setEditOwner(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      {editOwner && !dynamicOwners.some((owner) => `${owner.head} (${owner.unit})` === editOwner) && (
                        <option value={editOwner}>{editOwner}</option>
                      )}
                      {dynamicOwners.map((owner, idx) => (
                        <option key={owner.id || `${owner.head}-${owner.unit}-${idx}`} value={`${owner.head} (${owner.unit})`}>
                          {owner.head} — {owner.unit}
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const matched = dynamicOwners.find((o) => `${o.head} (${o.unit})` === editOwner);
                      return matched ? (
                        <p className="text-[10.5px] text-slate-500 dark:text-purple-300/75 mt-1">
                          {matched.title}{matched.email ? ` · ${matched.email}` : ''}{matched.reportsTo ? ` · Reports to: ${matched.reportsTo}` : ''}
                        </p>
                      ) : null;
                    })()}
                  </div>
                </div>
              </div>
            )}

            {editModalStep === 1 && (
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Likelihood (1–5) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={5}
                      value={editLikelihood}
                      onChange={(e) => setEditLikelihood(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Impact (1–5) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={5}
                      value={editImpact}
                      onChange={(e) => setEditImpact(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                </div>

                <div className="bg-purple-50/75 dark:bg-purple-500/10 border border-purple-200/80 dark:border-purple-300/20 rounded-md p-3">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-semibold text-[#492785] dark:text-purple-300">
                      Risk Score (Auditor Defined)
                    </label>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold text-white ${
                        computedEditLevel === 'High'
                          ? 'bg-[#D97724]'
                          : computedEditLevel === 'Medium'
                          ? 'bg-[#C99E2C]'
                          : 'bg-[#519E66]'
                      }`}
                    >
                      {computedEditLevel} Risk (Score: {editRiskScore})
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-purple-300/75 mb-2">
                    Auditor may define or directly override the risk score per entity (Calculated: {editLikelihood} × {editImpact} = {editLikelihood * editImpact}).
                    {(() => {
                      const activeScale = auditDivisionRiskScales.find((s) => s.id === editAuditDivisionId);
                      return activeScale
                        ? ` Division scale (${activeScale.name}, ${getScaleMinScore(activeScale)}–${getScaleMaxScore(activeScale)}): High ≥ ${activeScale.highMinScore}, Medium ≥ ${activeScale.mediumMinScore}.`
                        : '';
                    })()}
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={(() => {
                        const activeScale = auditDivisionRiskScales.find((s) => s.id === editAuditDivisionId);
                        return Math.min(1, getScaleMinScore(activeScale));
                      })()}
                      max={(() => {
                        const activeScale = auditDivisionRiskScales.find((s) => s.id === editAuditDivisionId);
                        return Math.max(25, getScaleMaxScore(activeScale));
                      })()}
                      required
                      value={editRiskScore}
                      onChange={(e) => {
                        const nextScore = Number(e.target.value);
                        setEditRiskScore(nextScore);
                        const nextCycle = editCycleOverridden
                          ? editCycleMonths
                          : getCycleMonths(calculateRiskLevel(nextScore, editAuditDivisionId), editAuditDivisionId);
                        if (!editCycleOverridden) setEditCycleMonths(nextCycle);
                        if (!editNextDueOverridden) {
                          const nextDueIso = computeNextDueIso(editLastAudit, nextCycle);
                          if (nextDueIso) {
                            setEditNextDue(nextDueIso);
                            setEditNextDueStatus(computeNextDueStatus(nextDueIso));
                          }
                        }
                      }}
                      className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-bold text-slate-900 dark:text-purple-50"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const nextScore = editLikelihood * editImpact;
                        setEditRiskScore(nextScore);
                        const nextCycle = editCycleOverridden
                          ? editCycleMonths
                          : getCycleMonths(calculateRiskLevel(nextScore, editAuditDivisionId), editAuditDivisionId);
                        if (!editCycleOverridden) setEditCycleMonths(nextCycle);
                        if (!editNextDueOverridden) {
                          const nextDueIso = computeNextDueIso(editLastAudit, nextCycle);
                          if (nextDueIso) {
                            setEditNextDue(nextDueIso);
                            setEditNextDueStatus(computeNextDueStatus(nextDueIso));
                          }
                        }
                      }}
                      className="px-2.5 py-2 text-[11px] font-semibold text-slate-600 dark:text-purple-200/80 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-200/85 dark:border-purple-300/15 rounded hover:bg-purple-50/70 dark:hover:bg-white/10 shrink-0 cursor-pointer"
                    >
                      Reset to L × I
                    </button>
                  </div>
                </div>

                {/* Weighted Risk Criteria Matrix (AU-04..06) */}
                {(() => {
                  const summary = computeWeightedCriteriaValues(editRiskCriteria);
                  return (
                    <div className="border border-slate-200/85 dark:border-purple-300/15 rounded-md p-3 bg-white/70 dark:bg-white/[0.03] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900 dark:text-purple-50">
                            Weighted Risk Criteria Matrix
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-purple-300/75">
                            Weight total: <strong className={summary.totalWeight === 100 ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}>{summary.totalWeight}%</strong> · Weighted L×I: {summary.weightedL} × {summary.weightedI} = {summary.weightedScore}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditLikelihood(summary.weightedL);
                              setEditImpact(summary.weightedI);
                              setEditRiskScore(summary.weightedScore);
                              const nextCycle = editCycleOverridden
                                ? editCycleMonths
                                : getCycleMonths(calculateRiskLevel(summary.weightedScore, editAuditDivisionId), editAuditDivisionId);
                              if (!editCycleOverridden) setEditCycleMonths(nextCycle);
                              if (!editNextDueOverridden) {
                                const nextDueIso = computeNextDueIso(editLastAudit, nextCycle);
                                if (nextDueIso) {
                                  setEditNextDue(nextDueIso);
                                  setEditNextDueStatus(computeNextDueStatus(nextDueIso));
                                }
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-[#492785] hover:bg-[#3b1f6b] text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Apply weighted score
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditRiskCriteria((prev) => [
                                ...prev,
                                { id: `crit-${Date.now()}`, name: 'New risk criterion', weightPct: 10, likelihood: 3, impact: 3 },
                              ])
                            }
                            className="px-2 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 text-[11px] font-semibold text-slate-700 dark:text-purple-200 cursor-pointer"
                          >
                            + Add criterion
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        {editRiskCriteria.map((crit) => (
                          <div key={crit.id} className="grid grid-cols-12 gap-1.5 items-center text-[11px]">
                            <input
                              type="text"
                              value={crit.name}
                              onChange={(e) =>
                                setEditRiskCriteria((prev) =>
                                  prev.map((c) => (c.id === crit.id ? { ...c, name: e.target.value } : c))
                                )
                              }
                              className="col-span-5 px-2 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                            />
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={crit.weightPct}
                              onChange={(e) =>
                                setEditRiskCriteria((prev) =>
                                  prev.map((c) => (c.id === crit.id ? { ...c, weightPct: Number(e.target.value) } : c))
                                )
                              }
                              className="col-span-2 px-1.5 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 tabular-nums"
                            />
                            <input
                              type="number"
                              min={1}
                              max={5}
                              value={crit.likelihood}
                              onChange={(e) =>
                                setEditRiskCriteria((prev) =>
                                  prev.map((c) => (c.id === crit.id ? { ...c, likelihood: Number(e.target.value) } : c))
                                )
                              }
                              className="col-span-2 px-1.5 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 tabular-nums"
                            />
                            <input
                              type="number"
                              min={1}
                              max={5}
                              value={crit.impact}
                              onChange={(e) =>
                                setEditRiskCriteria((prev) =>
                                  prev.map((c) => (c.id === crit.id ? { ...c, impact: Number(e.target.value) } : c))
                                )
                              }
                              className="col-span-2 px-1.5 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={editRiskCriteria.length <= 1}
                              onClick={() =>
                                setEditRiskCriteria((prev) => prev.filter((c) => c.id !== crit.id))
                              }
                              className="col-span-1 text-center text-slate-400 hover:text-rose-600 disabled:opacity-40 cursor-pointer"
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Overriding / Qualitative Factor
                  </label>
                  <input
                    type="text"
                    value={editOverridingFactor}
                    onChange={(e) => setEditOverridingFactor(e.target.value)}
                    placeholder="e.g. Regulatory mandate, fraud alert, or system replacement"
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 placeholder:text-slate-400 dark:placeholder:text-purple-300/45 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                    Risk Notes &amp; Assessment Rationale
                  </label>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={editRiskNotes}
                    onChange={(e) => setEditRiskNotes(e.target.value)}
                    placeholder="Document the rationale for this entity's risk assessment."
                    className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50 placeholder:text-slate-400 dark:placeholder:text-purple-300/45 border border-slate-300/90 dark:border-purple-300/25 rounded-md focus:outline-none focus:border-[#492785]"
                  />
                </div>

                {/* Risk Assessment Supporting Attachments (AU-08) */}
                <div className="border border-slate-200/85 dark:border-purple-300/15 rounded-md p-3 bg-white/60 dark:bg-white/[0.02] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-purple-200">
                      Supporting Attachments ({editAttachments.length})
                    </span>
                    <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white dark:bg-[#24193E] text-[11px] font-semibold text-slate-800 dark:text-purple-100 cursor-pointer">
                      <Paperclip className="w-3 h-3" />
                      <span>Upload file</span>
                      <input
                        type="file"
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          setEditAttachments((prev) => [
                            ...prev,
                            {
                              id: `uatt-${Date.now()}`,
                              name: f.name,
                              size: `${Math.max(1, Math.round(f.size / 1024))} KB`,
                              uploadedAt: formatAuditDate(new Date().toISOString()),
                              uploadedBy: getCurrentAccountEmail(),
                            },
                          ]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={editAttachmentRefInput}
                      onChange={(e) => setEditAttachmentRefInput(e.target.value)}
                      placeholder="Or add document reference..."
                      className="flex-1 px-2.5 py-1.5 text-[11px] rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const ref = editAttachmentRefInput.trim();
                        if (!ref) return;
                        setEditAttachments((prev) => [
                          ...prev,
                          {
                            id: `uatt-${Date.now()}`,
                            name: ref,
                            size: 'Reference',
                            uploadedAt: formatAuditDate(new Date().toISOString()),
                            uploadedBy: getCurrentAccountEmail(),
                          },
                        ]);
                        setEditAttachmentRefInput('');
                      }}
                      className="px-2.5 py-1 rounded border border-slate-300/90 dark:border-purple-300/25 text-[11px] font-semibold text-[#492785] dark:text-purple-300 cursor-pointer"
                    >
                      Attach ref
                    </button>
                  </div>
                  {editAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {editAttachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-500/15 border border-purple-200 dark:border-purple-400/25 text-[11px] text-slate-800 dark:text-purple-100"
                        >
                          <span>{att.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setEditAttachments((prev) => prev.filter((item) => item.id !== att.id))
                            }
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            ✕
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {editModalStep === 2 && (
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Last Audit Date
                    </label>
                    <input
                      type="date"
                      required
                      value={editLastAudit}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        setEditLastAudit(nextDate);
                        if (!editNextDueOverridden) {
                          const nextDueIso = computeNextDueIso(nextDate, editCycleMonths);
                          if (nextDueIso) {
                            setEditNextDue(nextDueIso);
                            setEditNextDueStatus(computeNextDueStatus(nextDueIso));
                          }
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-semibold text-slate-700 dark:text-purple-200">
                        Cycle (Months) *
                      </label>
                      {editCycleOverridden && (
                        <button
                          type="button"
                          onClick={() => {
                            const defaultCycle = getCycleMonths(computedEditLevel, editAuditDivisionId);
                            setEditCycleOverridden(false);
                            setEditCycleMonths(defaultCycle);
                            if (!editNextDueOverridden) {
                              const nextDueIso = computeNextDueIso(editLastAudit, defaultCycle);
                              if (nextDueIso) {
                                setEditNextDue(nextDueIso);
                                setEditNextDueStatus(computeNextDueStatus(nextDueIso));
                              }
                            }
                          }}
                          className="text-[10px] font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={editCycleMonths}
                      onChange={(e) => {
                        const nextCycle = Number(e.target.value);
                        setEditCycleMonths(nextCycle);
                        setEditCycleOverridden(true);
                        if (!editNextDueOverridden) {
                          const nextDueIso = computeNextDueIso(editLastAudit, nextCycle);
                          if (nextDueIso) {
                            setEditNextDue(nextDueIso);
                            setEditNextDueStatus(computeNextDueStatus(nextDueIso));
                          }
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-semibold text-slate-700 dark:text-purple-200">
                        Next Due Date
                      </label>
                      {editNextDueOverridden && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditNextDueOverridden(false);
                            const nextDueIso = computeNextDueIso(editLastAudit, editCycleMonths);
                            if (nextDueIso) {
                              setEditNextDue(nextDueIso);
                              setEditNextDueStatus(computeNextDueStatus(nextDueIso));
                            }
                          }}
                          className="text-[10px] font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <input
                      type="date"
                      value={editNextDue}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditNextDue(val);
                        setEditNextDueOverridden(true);
                        if (val) setEditNextDueStatus(computeNextDueStatus(val));
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Schedule Status
                    </label>
                    <select
                      value={editNextDueStatus}
                      onChange={(e) => setEditNextDueStatus(e.target.value as any)}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      <option value="On track">On track</option>
                      <option value="Due soon">Due soon</option>
                      <option value="Overdue">Overdue</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {editModalStep === 3 && (
              <AuditTrailSection
                summaryItems={[
                  { label: 'Entity Code', value: editingRecord.code || editingRecord.id.toUpperCase() },
                  { label: 'Entity Name', value: editName.trim() || '—' },
                  { label: 'Division / Category', value: editSubtitle || '—' },
                  { label: 'Audit Division', value: editDivisionName },
                  { label: 'Risk Rating & Score', value: `${computedEditLevel} Risk (${editRiskScore})` },
                  {
                    label: 'Schedule & Status',
                    value: `${editLastAudit ? formatDateDisplay(editLastAudit) : '—'} → ${previewEditDueIso ? formatDateDisplay(previewEditDueIso) : 'Pending'} (${editNextDueStatus})`,
                  },
                ]}
                trailItems={[
                  { label: 'Created / Added By', value: editingRecord.addedBy || '—' },
                  { label: 'Previous Modifier', value: editingRecord.modifiedBy || '—' },
                  { label: 'Last Modified Date', value: formatAuditDate(editingRecord.modifiedAt) },
                  { label: 'Updating Account', value: currentActor },
                ]}
                note="Saving updates the audit universe record and records your account as the latest modifier."
              />
            )}
          </SectionedModalForm>
        );
      })()}
    </div>
  );
};

// 3. TIMELINE VIEW (Monthly Calendar of Activities + Annual Gantt toggle)
export const TimelineView: React.FC<{
  engagements: AuditEngagement[];
  auditDivisionRiskScales?: AuditDivisionRiskScale[];
  onOpenEngagement: (eng: AuditEngagement) => void;
}> = ({ engagements, auditDivisionRiskScales = [], onOpenEngagement }) => {
  const todayIso = new Date().toISOString().slice(0, 10);
  const currentYearNum = new Date().getFullYear();
  const currentMonthIdx = new Date().getMonth();

  const [viewMode, setViewMode] = useState<'calendar' | 'gantt'>('calendar');
  const [selectedYear, setSelectedYear] = useState<string>(String(currentYearNum || 2026));
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonthIdx);
  const [selectedDivision, setSelectedDivision] = useState('All');
  const [selectedStatus, setSelectedStatus] = useState('All');
  const [activityFilter, setActivityFilter] = useState<'All' | 'engagements' | 'milestones'>('All');
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);

  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sept',
    'Oct',
    'Nov',
    'Dec',
  ];

  const fullMonths = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  const monthMap: Record<string, number> = {
    Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
    Jul: 6, Aug: 7, Sept: 8, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
  };

  const divisionFilterOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    auditDivisionRiskScales.forEach((s) => map.set(s.id, s.name));
    engagements.forEach((e) => {
      if (e.department && !Array.from(map.values()).includes(e.department)) {
        map.set(`dept:${e.department}`, e.department);
      }
    });
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [auditDivisionRiskScales, engagements]);

  const yearOptions = React.useMemo(() => {
    const yrs = new Set<string>(['2025', '2026', '2027', String(currentYearNum)]);
    engagements.forEach((e) => {
      if (e.year) yrs.add(String(e.year));
    });
    return Array.from(yrs).sort();
  }, [engagements, currentYearNum]);

  const statusOptions = React.useMemo(() => {
    const set = new Set<string>();
    engagements.forEach((e) => {
      if (e.status) set.add(e.status);
    });
    return Array.from(set).sort();
  }, [engagements]);

  const filteredTimelineEngagements = React.useMemo(
    () =>
      engagements.filter((eng) => {
        const matchesYear = eng.year ? String(eng.year) === selectedYear : true;
        const selectedLabel = divisionFilterOptions.find((o) => o.id === selectedDivision)?.label;
        const matchesDivision =
          selectedDivision === 'All' ||
          eng.auditDivisionId === selectedDivision ||
          (selectedDivision.startsWith('dept:') && eng.department === selectedDivision.slice(5)) ||
          (selectedLabel ? eng.department === selectedLabel || eng.category === selectedLabel : false);
        const matchesStatus =
          selectedStatus === 'All' || eng.status.toLowerCase() === selectedStatus.toLowerCase();
        return matchesYear && matchesDivision && matchesStatus;
      }),
    [engagements, selectedYear, divisionFilterOptions, selectedDivision, selectedStatus]
  );

  const addDaysIso = (iso: string, days: number): string => {
    const ms = Date.parse(`${iso}T00:00:00Z`);
    if (Number.isNaN(ms)) return iso;
    return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
  };

  interface CalendarSpanItem {
    id: string;
    ref: string;
    title: string;
    lead: string;
    status: AuditEngagement['status'];
    riskLevel: AuditRiskLevel;
    startIso: string;
    endIso: string;
    engagement: AuditEngagement;
  }

  interface CalendarMilestoneItem {
    id: string;
    dateIso: string;
    label: string;
    owner?: string;
    completed: boolean;
    engagement: AuditEngagement;
  }

  const parsedCalendarData = React.useMemo(() => {
    const fallbackYear = Number(selectedYear) || currentYearNum || 2026;
    const spans: CalendarSpanItem[] = [];
    const milestones: CalendarMilestoneItem[] = [];

    filteredTimelineEngagements.forEach((eng) => {
      const startIso = parseFlexibleDateToIso(eng.startDate, eng.year || fallbackYear);
      const rawEndIso = parseFlexibleDateToIso(eng.endDate, eng.year || fallbackYear);
      const endIso =
        rawEndIso ||
        (startIso ? addDaysIso(startIso, Math.max(1, (eng.durationDays || 20) - 1)) : '');
      if (startIso && endIso) {
        spans.push({
          id: eng.id,
          ref: eng.ref,
          title: eng.title,
          lead: eng.lead || 'Unassigned',
          status: eng.status,
          riskLevel: eng.riskLevel,
          startIso: startIso <= endIso ? startIso : endIso,
          endIso: startIso <= endIso ? endIso : startIso,
          engagement: eng,
        });
      }

      (eng.workflowMilestones || []).forEach((ms) => {
        const msIso = parseFlexibleDateToIso(ms.endDate || ms.startDate, eng.year || fallbackYear);
        if (msIso) {
          milestones.push({
            id: `${eng.id}-ms-${ms.id}`,
            dateIso: msIso,
            label: `${eng.ref}: ${ms.label}`,
            owner: ms.owner,
            completed: Boolean(ms.done),
            engagement: eng,
          });
        }
      });

      (eng.timelineActivities || []).forEach((act) => {
        const actIso = parseFlexibleDateToIso(act.completedDate || act.dueDate, eng.year || fallbackYear);
        if (actIso) {
          milestones.push({
            id: `${eng.id}-act-${act.id}`,
            dateIso: actIso,
            label: `${eng.ref}: ${act.name}`,
            completed: act.status === 'Completed',
            engagement: eng,
          });
        }
      });
    });

    return { spans, milestones };
  }, [filteredTimelineEngagements, selectedYear, currentYearNum]);

  const yearNum = Number(selectedYear) || currentYearNum || 2026;
  const daysInSelectedMonth = new Date(Date.UTC(yearNum, selectedMonth + 1, 0)).getUTCDate();
  const firstWeekdayOfMonth = new Date(Date.UTC(yearNum, selectedMonth, 1)).getUTCDay();
  const totalCalendarCells = Math.ceil((firstWeekdayOfMonth + daysInSelectedMonth) / 7) * 7;

  const calendarCells = React.useMemo(() => {
    const monthPrefix = `${yearNum}-${String(selectedMonth + 1).padStart(2, '0')}`;
    return Array.from({ length: totalCalendarCells }, (_, idx) => {
      const dayNumber = idx - firstWeekdayOfMonth + 1;
      if (dayNumber < 1 || dayNumber > daysInSelectedMonth) {
        return { dayNumber: null as number | null, dateIso: '', spans: [] as CalendarSpanItem[], milestones: [] as CalendarMilestoneItem[] };
      }
      const dateIso = `${monthPrefix}-${String(dayNumber).padStart(2, '0')}`;
      const daySpans =
        activityFilter === 'milestones'
          ? []
          : parsedCalendarData.spans.filter(
              (sp) => sp.startIso <= dateIso && sp.endIso >= dateIso
            );
      const dayMilestones =
        activityFilter === 'engagements'
          ? []
          : parsedCalendarData.milestones.filter((m) => m.dateIso === dateIso);
      return { dayNumber, dateIso, spans: daySpans, milestones: dayMilestones };
    });
  }, [yearNum, selectedMonth, firstWeekdayOfMonth, daysInSelectedMonth, totalCalendarCells, parsedCalendarData, activityFilter]);

  const monthlyActivityCounts = React.useMemo(() => {
    return months.map((_, mIdx) => {
      const monthStart = `${yearNum}-${String(mIdx + 1).padStart(2, '0')}-01`;
      const daysInM = new Date(Date.UTC(yearNum, mIdx + 1, 0)).getUTCDate();
      const monthEnd = `${yearNum}-${String(mIdx + 1).padStart(2, '0')}-${String(daysInM).padStart(2, '0')}`;
      const monthPrefix = monthStart.slice(0, 7);
      const spanCount =
        activityFilter === 'milestones'
          ? 0
          : parsedCalendarData.spans.filter(
              (sp) => sp.startIso <= monthEnd && sp.endIso >= monthStart
            ).length;
      const msCount =
        activityFilter === 'engagements'
          ? 0
          : parsedCalendarData.milestones.filter((m) => m.dateIso.startsWith(monthPrefix)).length;
      return spanCount + msCount;
    });
  }, [yearNum, parsedCalendarData, activityFilter]);

  const handleStepMonth = (delta: number) => {
    const totalMonths = yearNum * 12 + selectedMonth + delta;
    const nextYear = Math.floor(totalMonths / 12);
    const nextMonth = ((totalMonths % 12) + 12) % 12;
    setSelectedYear(String(nextYear));
    setSelectedMonth(nextMonth);
    setSelectedDateIso(`${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-01`);
  };

  const handleJumpToday = () => {
    const now = new Date();
    setSelectedYear(String(now.getFullYear()));
    setSelectedMonth(now.getMonth());
    setSelectedDateIso(now.toISOString().slice(0, 10));
  };

  const selectedDayDetails = React.useMemo(() => {
    const spans =
      activityFilter === 'milestones'
        ? []
        : parsedCalendarData.spans.filter(
            (sp) => sp.startIso <= selectedDateIso && sp.endIso >= selectedDateIso
          );
    const milestones =
      activityFilter === 'engagements'
        ? []
        : parsedCalendarData.milestones.filter((m) => m.dateIso === selectedDateIso);
    return { spans, milestones };
  }, [selectedDateIso, parsedCalendarData, activityFilter]);

  const getEngagementPillClass = (status: AuditEngagement['status']) => {
    if (status === 'Closed') return 'bg-emerald-100/90 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border-emerald-200/80 dark:border-emerald-400/25';
    if (status === 'Reporting') return 'bg-amber-100/90 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 border-amber-200/80 dark:border-amber-400/25';
    if (status === 'In progress') return 'bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-100 border-purple-200/80 dark:border-purple-400/30';
    return 'bg-sky-100/85 dark:bg-sky-500/20 text-sky-900 dark:text-sky-200 border-sky-200/80 dark:border-sky-400/25';
  };

  const ganttRows = filteredTimelineEngagements.map((eng) => {
    let startMonthIdx = 0;
    const isoStart = parseFlexibleDateToIso(eng.startDate, eng.year || yearNum);
    if (isoStart) {
      startMonthIdx = Number(isoStart.slice(5, 7)) - 1;
    } else {
      const parts = eng.startDate ? eng.startDate.split(' ') : [];
      if (parts.length >= 2 && monthMap[parts[1]] !== undefined) {
        startMonthIdx = monthMap[parts[1]];
      }
    }
    const spanMonths = Math.max(0.6, (eng.durationDays || 26) / 30);
    const barColor =
      eng.status === 'Closed'
        ? 'bg-[#1D7A4C]'
        : eng.status === 'Reporting' || eng.status === 'In progress'
        ? 'bg-[#D97724]'
        : 'bg-[#6C737A]';

    return {
      ref: eng.ref,
      title: eng.title,
      lead: eng.lead || '—',
      risk: eng.riskLevel,
      startMonthIdx,
      spanMonths,
      barColor,
      engId: eng.id,
      engagement: eng,
    };
  });

  return (
    <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[19px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
            {viewMode === 'calendar'
              ? `Calendar of activities · ${fullMonths[selectedMonth]} ${selectedYear}`
              : `Audit engagement timeline ${selectedYear}`}
          </h2>
          <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
            {viewMode === 'calendar'
              ? 'Click any calendar date to inspect scheduled engagements, fieldwork spans, and milestone deadlines.'
              : 'Annual 12-month Gantt schedule of active, reporting, and planned engagements.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/70 dark:bg-[#1B1330]/70 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded font-semibold cursor-pointer transition-colors ${
                viewMode === 'calendar'
                  ? 'bg-[#492785] text-white'
                  : 'text-slate-700 dark:text-purple-200 hover:bg-purple-50/70 dark:hover:bg-white/10'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Calendar</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('gantt')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded font-semibold cursor-pointer transition-colors ${
                viewMode === 'gantt'
                  ? 'bg-[#492785] text-white'
                  : 'text-slate-700 dark:text-purple-200 hover:bg-purple-50/70 dark:hover:bg-white/10'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Annual Gantt</span>
            </button>
          </div>

          <select
            aria-label="Filter timeline by audit division"
            value={selectedDivision}
            onChange={(e) => setSelectedDivision(e.target.value)}
            className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
          >
            <option value="All">All audit divisions</option>
            {divisionFilterOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter timeline by status"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
          >
            <option value="All">All statuses</option>
            {statusOptions.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>

          {viewMode === 'calendar' && (
            <select
              aria-label="Filter calendar item type"
              value={activityFilter}
              onChange={(e) => setActivityFilter(e.target.value as 'All' | 'engagements' | 'milestones')}
              className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
            >
              <option value="All">Engagements + Milestones</option>
              <option value="engagements">Engagements only</option>
              <option value="milestones">Milestones only</option>
            </select>
          )}

          <select
            aria-label="Select timeline year"
            value={selectedYear}
            onChange={(e) => {
              setSelectedYear(e.target.value);
              setSelectedDateIso(`${e.target.value}-${String(selectedMonth + 1).padStart(2, '0')}-01`);
            }}
            className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
          >
            {yearOptions.map((yr) => (
              <option key={yr} value={yr}>{yr}</option>
            ))}
          </select>
        </div>
      </div>

      {viewMode === 'calendar' ? (
        <div className="space-y-4">
          {/* Month Controls + 12-Month Activity Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStepMonth(-1)}
                aria-label="Previous month"
                className="p-1.5 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/80 dark:bg-[#1B1330]/80 hover:bg-purple-50 dark:hover:bg-white/10 text-slate-700 dark:text-purple-100 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                aria-label="Select month"
                value={selectedMonth}
                onChange={(e) => {
                  const m = Number(e.target.value);
                  setSelectedMonth(m);
                  setSelectedDateIso(`${yearNum}-${String(m + 1).padStart(2, '0')}-01`);
                }}
                className="px-3 py-1.5 bg-white/80 dark:bg-[#1B1330]/80 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-bold text-slate-900 dark:text-purple-50"
              >
                {fullMonths.map((name, idx) => (
                  <option key={name} value={idx}>{name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleStepMonth(1)}
                aria-label="Next month"
                className="p-1.5 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/80 dark:bg-[#1B1330]/80 hover:bg-purple-50 dark:hover:bg-white/10 text-slate-700 dark:text-purple-100 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleJumpToday}
                className="ml-1 px-2.5 py-1.5 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/80 dark:bg-[#1B1330]/80 hover:bg-purple-50 dark:hover:bg-white/10 text-xs font-semibold text-[#492785] dark:text-purple-200 cursor-pointer"
              >
                Today
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-purple-200/80">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#E4DDF8] border border-purple-300" />
                In progress
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-100 border border-amber-300" />
                Reporting
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-sky-100 border border-sky-300" />
                Planned / Scheduled
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-100 border border-emerald-300" />
                Closed / Done
              </span>
            </div>
          </div>

          {/* Quick Month Selector Strip */}
          <div className="grid grid-cols-6 sm:grid-cols-12 gap-1">
            {months.map((mLabel, mIdx) => {
              const count = monthlyActivityCounts[mIdx] || 0;
              const isSelectedMonth = mIdx === selectedMonth;
              return (
                <button
                  key={mLabel}
                  type="button"
                  onClick={() => {
                    setSelectedMonth(mIdx);
                    setSelectedDateIso(`${yearNum}-${String(mIdx + 1).padStart(2, '0')}-01`);
                  }}
                  className={`px-2 py-1.5 rounded-md border text-[11px] font-semibold tabular-nums transition-colors cursor-pointer flex items-center justify-between gap-1 ${
                    isSelectedMonth
                      ? 'bg-[#492785] text-white border-[#492785]'
                      : 'bg-white/60 dark:bg-white/[0.04] border-slate-200/85 dark:border-purple-300/15 text-slate-700 dark:text-purple-200 hover:bg-purple-50/70 dark:hover:bg-white/10'
                  }`}
                >
                  <span>{mLabel}</span>
                  {count > 0 && (
                    <span
                      className={`px-1 rounded text-[10px] font-mono-tabular ${
                        isSelectedMonth
                          ? 'bg-white/20 text-white'
                          : 'bg-purple-100/80 dark:bg-purple-500/25 text-[#492785] dark:text-purple-200'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Calendar Grid + Day Inspector */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            <div className="xl:col-span-8 border border-slate-200/85 dark:border-purple-300/20 rounded-lg overflow-hidden bg-white/60 dark:bg-[#160F27]/60">
              <div className="grid grid-cols-7 border-b border-slate-200/85 dark:border-purple-300/20 bg-purple-50/55 dark:bg-white/[0.04] text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-purple-300/80 text-center">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d} className="py-2">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y divide-slate-200/75 dark:divide-purple-300/15">
                {calendarCells.map((cell, idx) => {
                  if (!cell.dayNumber) {
                    return (
                      <div
                        key={`empty-${idx}`}
                        className="min-h-[96px] bg-slate-50/45 dark:bg-black/15 p-1.5"
                      />
                    );
                  }
                  const isToday = cell.dateIso === todayIso;
                  const isSelected = cell.dateIso === selectedDateIso;
                  const combinedItems = [
                    ...cell.spans.map((sp) => ({
                      key: `sp-${sp.id}`,
                      label: sp.ref,
                      sub: sp.title,
                      cls: getEngagementPillClass(sp.status),
                      isMilestone: false,
                    })),
                    ...cell.milestones.map((ms) => ({
                      key: `ms-${ms.id}`,
                      label: ms.label,
                      sub: ms.completed ? 'Completed' : 'Due',
                      cls: ms.completed
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 border-emerald-200 dark:border-emerald-400/25'
                        : 'bg-purple-50 dark:bg-purple-500/20 text-[#492785] dark:text-purple-200 border-purple-200 dark:border-purple-400/30',
                      isMilestone: true,
                    })),
                  ];
                  const visibleItems = combinedItems.slice(0, 3);
                  const hiddenCount = combinedItems.length - visibleItems.length;

                  return (
                    <button
                      key={cell.dateIso}
                      type="button"
                      onClick={() => setSelectedDateIso(cell.dateIso)}
                      className={`min-h-[96px] p-1.5 text-left align-top flex flex-col gap-1 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-purple-50/85 dark:bg-purple-500/20 ring-1 ring-inset ring-[#492785]'
                          : 'hover:bg-purple-50/45 dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span
                          className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-mono-tabular font-bold ${
                            isToday
                              ? 'bg-[#492785] text-white'
                              : isSelected
                              ? 'text-[#492785] dark:text-purple-200'
                              : 'text-slate-800 dark:text-purple-100'
                          }`}
                        >
                          {cell.dayNumber}
                        </span>
                        {combinedItems.length > 0 && (
                          <span className="text-[10px] font-mono-tabular font-semibold text-slate-400 dark:text-purple-300/65">
                            {combinedItems.length}
                          </span>
                        )}
                      </div>

                      <div className="space-y-0.5 w-full overflow-hidden">
                        {visibleItems.map((item) => (
                          <div
                            key={item.key}
                            title={`${item.label} — ${item.sub}`}
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-medium truncate ${item.cls}`}
                          >
                            {item.isMilestone ? '◆ ' : ''}
                            {item.label}
                          </div>
                        ))}
                        {hiddenCount > 0 && (
                          <div className="text-[10px] font-semibold text-[#492785] dark:text-purple-300 px-1">
                            +{hiddenCount} more
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Day Inspector */}
            <div className="xl:col-span-4 border border-slate-200/85 dark:border-purple-300/20 rounded-lg bg-white/70 dark:bg-[#1B1330]/75 p-4 space-y-3">
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                  Day schedule
                </div>
                <div className="text-base font-bold text-slate-900 dark:text-purple-50 mt-0.5">
                  {formatDateForDisplay(selectedDateIso)}
                </div>
              </div>

              {selectedDayDetails.spans.length === 0 && selectedDayDetails.milestones.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-purple-300/75 border border-dashed border-slate-200/90 dark:border-purple-300/20 rounded-md px-3">
                  No engagements or milestones scheduled on {formatDateForDisplay(selectedDateIso)}.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                  {selectedDayDetails.milestones.map((ms) => (
                    <div
                      key={ms.id}
                      className="p-3 rounded-md border border-purple-200/80 dark:border-purple-300/20 bg-purple-50/55 dark:bg-purple-500/10 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#492785] dark:text-purple-200">
                          Milestone Due
                        </span>
                        <span
                          className={`text-[10.5px] font-semibold ${
                            ms.completed ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {ms.completed ? 'Completed' : 'Target date'}
                        </span>
                      </div>
                      <div className="font-bold text-slate-900 dark:text-purple-50">{ms.label}</div>
                      {ms.owner && (
                        <div className="text-[11px] text-slate-600 dark:text-purple-200/80">
                          Owner: {ms.owner}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenEngagement(ms.engagement)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#492785] dark:text-purple-200 hover:underline cursor-pointer"
                      >
                        <span>Open in Fieldwork</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  ))}

                  {selectedDayDetails.spans.map((sp) => (
                    <div
                      key={sp.id}
                      className="p-3 rounded-md border border-slate-200/85 dark:border-purple-300/20 bg-white/80 dark:bg-white/[0.04] space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-tabular font-bold text-[#492785] dark:text-purple-200">
                          {sp.ref}
                        </span>
                        <span className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold ${getEngagementPillClass(sp.status)}`}>
                          {sp.status}
                        </span>
                      </div>
                      <div className="font-bold text-slate-900 dark:text-purple-50 leading-snug">
                        {sp.title}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-purple-200/80 tabular-nums">
                        {formatDateForDisplay(sp.startIso)} – {formatDateForDisplay(sp.endIso)} · Lead: {sp.lead}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenEngagement(sp.engagement)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#492785] hover:bg-[#3b1f6b] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <span>Open in Fieldwork</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Month Columns Header */}
          <div className="mt-4 border-b border-slate-200/85 dark:border-purple-300/15 pb-2">
            <div className="grid grid-cols-12 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
              <div className="col-span-4 pr-4">ENGAGEMENT</div>
              <div className="col-span-8 grid grid-cols-12 text-center font-mono-tabular">
                {months.map((m) => (
                  <div key={m}>{m}</div>
                ))}
              </div>
            </div>
          </div>

          {/* Gantt Rows */}
          <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
            {ganttRows.map((row) => {
              const matchedEng = engagements.find((e) => e.id === row.engId) || engagements[0];
              const leftPct = (row.startMonthIdx / 12) * 100;
              const widthPct = (row.spanMonths / 12) * 100;

              return (
                <div
                  key={row.ref}
                  onClick={() => onOpenEngagement(matchedEng)}
                  className="grid grid-cols-12 items-center py-3 hover:bg-purple-50/40 dark:hover:bg-white/[0.04] cursor-pointer transition-colors"
                >
                  <div className="col-span-4 pr-4">
                    <div className="text-[13px] font-bold text-slate-900 dark:text-purple-50 leading-snug">
                      <span className="font-mono-tabular font-semibold">{row.ref}</span>{' '}
                      {row.title}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs text-slate-500 dark:text-purple-300/75">{row.lead} ·</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10.5px] font-bold text-white ${
                          row.risk === 'High'
                            ? 'bg-[#D97724]'
                            : 'bg-[#C99E2C]'
                        }`}
                      >
                        {row.risk}
                      </span>
                    </div>
                  </div>

                  <div className="col-span-8 relative h-6">
                    <div className="absolute inset-0 grid grid-cols-12 pointer-events-none">
                      {months.map((m) => (
                        <div
                          key={m}
                          className="border-l border-slate-200/60 dark:border-purple-300/10 first:border-l-0 h-full"
                        />
                      ))}
                    </div>

                    <div
                      className={`absolute top-1.5 h-3 rounded-sm ${row.barColor}`}
                      style={{
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}

            {ganttRows.length === 0 && (
              <div className="py-12 text-center text-xs text-slate-500 dark:text-purple-300/75">
                No scheduled engagements in timeline. Plan or launch audits from the Annual Plan tab to visualize the timeline schedule.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

const AWAITING_CLOSURE_STATUSES: IssueWorkflowStatus[] = [
  'For auditee head approval',
  'For auditor review',
  'For engagement lead approval',
  'For independent review',
  'For validation',
];

// 4. ISSUES VIEW
export const IssuesView: React.FC<{
  engagements: AuditEngagement[];
  issues: IssueRegisterItem[];
  onUpdateIssue: (issue: IssueRegisterItem) => void;
  activeLifecycleStage: LifecycleStageId;
  onValidateAndCloseFinding: (engagementId: string, findingId: string) => void;
  currentUser?: UserProfile;
  canManageIssues?: boolean;
}> = ({
  activeLifecycleStage,
  engagements,
  onValidateAndCloseFinding,
  issues: initialIssues,
  onUpdateIssue,
  currentUser,
  canManageIssues = true,
}) => {
  const [issues, setIssues] = useState<IssueRegisterItem[]>(initialIssues);
  const [auditeeDirectory, setAuditeeDirectory] = useState<AuditeeUnitRecord[]>(
    normalizeAuditeeDirectory(DEFAULT_AUDITEE_DIRECTORY)
  );

  React.useEffect(() => {
    setIssues(initialIssues);
  }, [initialIssues]);

  React.useEffect(() => {
    fetchMasterData<AuditeeUnitRecord[]>('auditee_directory', DEFAULT_AUDITEE_DIRECTORY).then((dirs) => {
      if (Array.isArray(dirs) && dirs.length > 0) {
        const active = normalizeAuditeeDirectory(dirs).filter((d) => d.isActive !== false);
        if (active.length > 0) setAuditeeDirectory(active);
      }
    });
  }, []);

  const [filterTab, setFilterTab] = useState<string>(
    activeLifecycleStage === 6 ? 'Awaiting closure' : 'Open'
  );
  const [issueSearch, setIssueSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('All');
  const [engFilter, setEngFilter] = useState('All');
  const [selectedIssue, setSelectedIssue] = useState<IssueRegisterItem | null>(null);
  const [issueModalStep, setIssueModalStep] = useState(0);
  const [actionMode, setActionMode] = useState<'progress' | 'closure' | 'extension' | 'reassign' | 'mar'>('progress');
  const [progressInput, setProgressInput] = useState<number>(0);
  const [progressNote, setProgressNote] = useState('');
  const [closureRemarks, setClosureRemarks] = useState('');
  const [closureAttachment, setClosureAttachment] = useState('');
  const [closureBasis, setClosureBasis] = useState('Full implementation verified');
  const [closureJustification, setClosureJustification] = useState('');
  const [closureMitigatingControls, setClosureMitigatingControls] = useState('');
  const [marJustification, setMarJustification] = useState('');
  const [marMitigatingControls, setMarMitigatingControls] = useState('');
  const [extensionDate, setExtensionDate] = useState('');
  const [extensionReason, setExtensionReason] = useState('');
  const [reassignOwnerKey, setReassignOwnerKey] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [issueNotice, setIssueNotice] = useState<string | null>(null);

  const liveSelectedIssue = selectedIssue
    ? issues.find((i) => i.id === selectedIssue.id) ?? selectedIssue
    : null;

  const isClosedStatus = (status: IssueWorkflowStatus) =>
    status === 'Closed' || status === 'Closed (MAR)';

  const openIssues = issues.filter((i) => !isClosedStatus(i.status));
  const overdueIssues = issues.filter((i) => i.isOverdue && !isClosedStatus(i.status));
  const dueSoonIssues = issues.filter((i) => i.isDueSoon && !isClosedStatus(i.status));
  const awaitingClosureIssues = issues.filter(
    (i) => AWAITING_CLOSURE_STATUSES.includes(i.status) || i.status === 'For MAR approval'
  );
  const extensionRequestedIssues = issues.filter(
    (i) => i.status === 'Extension requested' || i.pendingRequest?.status === 'Pending'
  );
  const marPendingIssues = issues.filter(
    (i) => i.status === 'For MAR approval' || i.status === 'Closed (MAR)'
  );
  const closedIssues = issues.filter((i) => isClosedStatus(i.status));

  const departmentBreakdown = React.useMemo(() => {
    const map = new Map<
      string,
      { unit: string; total: number; open: number; overdue: number; dueSoon: number; closed: number }
    >();
    issues.forEach((iss) => {
      const unit = iss.ownerUnit || 'Unassigned';
      const entry = map.get(unit) ?? { unit, total: 0, open: 0, overdue: 0, dueSoon: 0, closed: 0 };
      entry.total += 1;
      if (isClosedStatus(iss.status)) {
        entry.closed += 1;
      } else {
        entry.open += 1;
        if (iss.isOverdue) entry.overdue += 1;
        if (iss.isDueSoon) entry.dueSoon += 1;
      }
      map.set(unit, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.open - a.open || a.unit.localeCompare(b.unit));
  }, [issues]);

  const engagementFilterOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    issues.forEach((iss) => {
      if (iss.auditRef) {
        map.set(iss.auditRef, `${iss.auditRef} · ${iss.auditTitle}`);
      }
    });
    return Array.from(map.entries()).map(([ref, label]) => ({ ref, label }));
  }, [issues]);

  const displayed = issues.filter((iss) => {
    const matchesTab =
      filterTab === 'Open'
        ? !isClosedStatus(iss.status)
        : filterTab === 'Overdue'
        ? iss.isOverdue && !isClosedStatus(iss.status)
        : filterTab === 'Awaiting closure' || filterTab === 'For validation'
        ? AWAITING_CLOSURE_STATUSES.includes(iss.status) || iss.status === 'For MAR approval'
        : filterTab === 'Extension requested'
        ? iss.status === 'Extension requested' || iss.pendingRequest?.status === 'Pending'
        : filterTab === 'MAR'
        ? iss.status === 'For MAR approval' || iss.status === 'Closed (MAR)'
        : filterTab === 'Closed'
        ? isClosedStatus(iss.status)
        : true;
    const matchesDept = deptFilter === 'All' || (iss.ownerUnit || 'Unassigned') === deptFilter;
    const matchesEng = engFilter === 'All' || iss.auditRef === engFilter;
    const q = issueSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      iss.ref.toLowerCase().includes(q) ||
      iss.title.toLowerCase().includes(q) ||
      iss.owner.toLowerCase().includes(q) ||
      iss.ownerUnit.toLowerCase().includes(q) ||
      iss.auditRef.toLowerCase().includes(q);
    return matchesTab && matchesDept && matchesEng && matchesSearch;
  });

  const actorName = currentUser?.name || getCurrentAccountEmail();
  const actorRole = currentUser?.headerSubtitle || currentUser?.roleTitle || 'User';
  const nowLabel = () =>
    new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  const resolveIssueMeta = (iss: IssueRegisterItem) => {
    const eng = engagements.find((e) => e.ref === iss.auditRef || e.id === iss.auditRef);
    const dirMatch = auditeeDirectory.find(
      (d) =>
        d.head.trim().toLowerCase() === iss.owner.trim().toLowerCase() ||
        iss.owner.toLowerCase().includes(d.head.trim().toLowerCase()) ||
        d.unit.trim().toLowerCase() === iss.ownerUnit.trim().toLowerCase()
    );
    return {
      engagement: eng,
      auditeeHead: iss.auditeeHead || dirMatch?.reportsTo || '',
      monitor: iss.monitor || eng?.lead || 'Reviewing auditor',
      approver: iss.approver || eng?.headReviewer || 'Engagement lead',
      escalation: iss.escalation || dirMatch?.reportsTo || eng?.headReviewer || 'Chief Audit Executive',
    };
  };

  const commitIssueUpdate = (updated: IssueRegisterItem, toastText: string) => {
    setIssues((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setSelectedIssue(updated);
    onUpdateIssue(updated);
    setIssueNotice(toastText);
  };

  const linkAndCloseFinding = (iss: IssueRegisterItem) => {
    const engagement = engagements.find(
      (item) => item.ref === iss.auditRef || item.id === iss.auditRef
    );
    const finding = engagement?.findings.find(
      (item) =>
        (iss.linkedFindingId && item.id === iss.linkedFindingId) ||
        item.title.trim().toLowerCase() === iss.title.trim().toLowerCase()
    );
    if (engagement && finding) {
      onValidateAndCloseFinding(engagement.id, finding.id);
    }
  };

  const appendUpdate = (
    iss: IssueRegisterItem,
    kind: IssueUpdateEntry['kind'],
    note: string,
    progressPct?: number
  ): IssueUpdateEntry[] => [
    {
      id: `upd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      at: nowLabel(),
      by: actorName,
      role: actorRole,
      kind,
      note,
      progressPct,
    },
    ...(iss.updates ?? []),
  ];

  const handleStatusUpdate = (iss: IssueRegisterItem) => {
    const note = progressNote.trim();
    if (!note) return;
    const clampedPct = Math.max(0, Math.min(100, Math.round(progressInput)));
    const nextStatus: IssueWorkflowStatus =
      iss.status === 'Open' || iss.status === 'Returned by auditor' || iss.status === 'Rejected by engagement lead'
        ? 'In progress'
        : iss.status;
    const updated: IssueRegisterItem = {
      ...iss,
      progress: clampedPct,
      status: nextStatus,
      updates: appendUpdate(iss, 'progress', note, clampedPct),
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    };
    commitIssueUpdate(updated, `Updated progress to ${clampedPct}% on ${iss.ref}.`);
    setProgressNote('');
  };

  const hasBlockingRequest = (iss: IssueRegisterItem) =>
    iss.pendingRequest?.status === 'Pending' ||
    AWAITING_CLOSURE_STATUSES.includes(iss.status) ||
    iss.status === 'For MAR approval';

  const handleSubmitForClosure = (iss: IssueRegisterItem) => {
    if (hasBlockingRequest(iss)) {
      setIssueNotice('Resolve the active closure, MAR, extension, or reassignment request before submitting another request.');
      return;
    }
    const remarks = closureRemarks.trim();
    if (!remarks) return;
    const { nextStatus, resolvedHead } = computeInitialClosureStepStatus(iss, auditeeDirectory);
    const fullNote = closureAttachment ? `${remarks} (Evidence: ${closureAttachment})` : remarks;
    const updated: IssueRegisterItem = {
      ...iss,
      progress: 100,
      status: nextStatus,
      auditeeHead: resolvedHead || iss.auditeeHead,
      evidenceNote: fullNote,
      basisOfClosure: closureBasis,
      justification: closureJustification.trim() || undefined,
      mitigatingControls: closureMitigatingControls.trim() || undefined,
      updates: appendUpdate(
        iss,
        'closure',
        `Submitted for closure [${closureBasis}]: ${fullNote}${closureJustification.trim() ? ` · Justification: ${closureJustification.trim()}` : ''}`,
        100
      ),
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    };
    commitIssueUpdate(updated, `${iss.ref} submitted to "${nextStatus}".`);
    setClosureRemarks('');
    setClosureAttachment('');
    setClosureJustification('');
    setClosureMitigatingControls('');
  };

  const handleRequestMar = (iss: IssueRegisterItem) => {
    if (hasBlockingRequest(iss)) {
      setIssueNotice('Resolve the active pending request before submitting a Management Acceptance of Risk (MAR) request.');
      return;
    }
    const just = marJustification.trim();
    const controls = marMitigatingControls.trim();
    if (!just || !controls) return;
    const req: IssuePendingRequest = {
      id: `req-${Date.now()}`,
      kind: 'mar',
      requestedBy: actorName,
      requestedAt: nowLabel(),
      reason: just,
      basisOfClosure: 'Management Acceptance of Risk (MAR)',
      justification: just,
      mitigatingControls: controls,
      status: 'Pending',
    };
    const updated: IssueRegisterItem = {
      ...iss,
      status: 'For MAR approval',
      basisOfClosure: 'Management Acceptance of Risk (MAR)',
      justification: just,
      mitigatingControls: controls,
      pendingRequest: req,
      updates: appendUpdate(
        iss,
        'closure',
        `Submitted for MAR approval. Justification: ${just} · Compensating controls: ${controls}`
      ),
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    };
    commitIssueUpdate(updated, `${iss.ref} submitted for Management Acceptance of Risk (MAR) approval.`);
    setMarJustification('');
    setMarMitigatingControls('');
  };

  const handleRequestExtension = (iss: IssueRegisterItem) => {
    if (hasBlockingRequest(iss)) {
      setIssueNotice('Resolve the active pending request before logging a due-date extension.');
      return;
    }
    const reason = extensionReason.trim();
    const currentDueIso = toDateInputValue(iss.currentDue);
    if (!extensionDate || (currentDueIso && extensionDate <= currentDueIso) || !reason) return;
    const formattedExt = formatDateForDisplay(extensionDate);
    const req: IssuePendingRequest = {
      id: `req-${Date.now()}`,
      kind: 'extension',
      requestedBy: actorName,
      requestedAt: nowLabel(),
      reason,
      requestedDate: formattedExt,
      status: 'Pending',
    };
    const updated: IssueRegisterItem = {
      ...iss,
      status: 'Extension requested',
      extensionReason: reason,
      pendingRequest: req,
      updates: appendUpdate(
        iss,
        'extension',
        `Requested due-date extension to ${formattedExt}: ${reason}`
      ),
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    };
    commitIssueUpdate(updated, `Extension request to ${formattedExt} logged for IA approval.`);
    setExtensionReason('');
  };

  const handleRequestReassignment = (iss: IssueRegisterItem) => {
    if (hasBlockingRequest(iss)) {
      setIssueNotice('Resolve the active pending request before requesting owner reassignment.');
      return;
    }
    const reason = reassignReason.trim();
    const targetUnit = auditeeDirectory.find(
      (d) => `${d.head} (${d.unit})` === reassignOwnerKey || d.id === reassignOwnerKey
    );
    if (!targetUnit || !reason) return;
    const req: IssuePendingRequest = {
      id: `req-${Date.now()}`,
      kind: 'reassign',
      requestedBy: actorName,
      requestedAt: nowLabel(),
      reason,
      requestedOwner: targetUnit.head,
      requestedUnit: targetUnit.unit,
      status: 'Pending',
    };
    const updated: IssueRegisterItem = {
      ...iss,
      pendingRequest: req,
      updates: appendUpdate(
        iss,
        'reassign',
        `Requested reassignment to ${targetUnit.head} (${targetUnit.unit}): ${reason}`
      ),
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    };
    commitIssueUpdate(updated, `Reassignment request to ${targetUnit.head} submitted.`);
    setReassignReason('');
  };

  const handleDecidePendingRequest = (iss: IssueRegisterItem, approve: boolean) => {
    const pending = iss.pendingRequest;
    if (!pending) return;
    if (pending.kind === 'extension') {
      const updated: IssueRegisterItem = approve && pending.requestedDate
        ? {
            ...iss,
            currentDue: pending.requestedDate,
            extensionCount: iss.extensionCount + 1,
            isOverdue: false,
            isDueSoon: false,
            daysStatus: `Extended to ${pending.requestedDate}`,
            status: 'In progress',
            pendingRequest: { ...pending, status: 'Approved', decidedBy: actorName, decidedAt: nowLabel() },
            updates: appendUpdate(
              iss,
              'decision',
              `Extension to ${pending.requestedDate} approved by ${actorName}.`
            ),
            modifiedBy: getCurrentAccountEmail(),
            modifiedAt: new Date().toISOString(),
          }
        : {
            ...iss,
            status: iss.isOverdue ? 'Overdue' : 'In progress',
            pendingRequest: { ...pending, status: 'Rejected', decidedBy: actorName, decidedAt: nowLabel() },
            updates: appendUpdate(
              iss,
              'decision',
              `Extension request declined by ${actorName}.`
            ),
            modifiedBy: getCurrentAccountEmail(),
            modifiedAt: new Date().toISOString(),
          };
      commitIssueUpdate(updated, approve ? 'Extension request approved.' : 'Extension request declined.');
      return;
    }

    if (pending.kind === 'mar') {
      const updated: IssueRegisterItem = approve
        ? {
            ...iss,
            progress: 100,
            status: 'Closed (MAR)',
            isOverdue: false,
            isDueSoon: false,
            daysStatus: `Closed (MAR) ${nowLabel()}`,
            closedAt: nowLabel(),
            closedBy: actorName,
            marApprover: actorName,
            pendingRequest: { ...pending, status: 'Approved', decidedBy: actorName, decidedAt: nowLabel() },
            updates: appendUpdate(
              iss,
              'decision',
              `Management Acceptance of Risk (MAR) approved by ${actorName}. Issue closed under MAR.`,
              100
            ),
            modifiedBy: getCurrentAccountEmail(),
            modifiedAt: new Date().toISOString(),
          }
        : {
            ...iss,
            status: iss.isOverdue ? 'Overdue' : 'In progress',
            pendingRequest: { ...pending, status: 'Rejected', decidedBy: actorName, decidedAt: nowLabel() },
            updates: appendUpdate(iss, 'decision', `MAR request declined by ${actorName}.`),
            modifiedBy: getCurrentAccountEmail(),
            modifiedAt: new Date().toISOString(),
          };
      commitIssueUpdate(updated, approve ? `${iss.ref} closed under MAR.` : 'MAR request declined.');
      if (approve) linkAndCloseFinding(updated);
      return;
    }

    const matchedNewUnit = auditeeDirectory.find(
      (d) =>
        d.head.toLowerCase() === (pending.requestedOwner || '').toLowerCase() &&
        d.unit.toLowerCase() === (pending.requestedUnit || '').toLowerCase()
    );
    const updated: IssueRegisterItem = approve && pending.requestedOwner
      ? {
          ...iss,
          owner: pending.requestedOwner,
          ownerUnit: pending.requestedUnit || iss.ownerUnit,
          auditeeHead: matchedNewUnit?.reportsTo || iss.auditeeHead,
          pendingRequest: { ...pending, status: 'Approved', decidedBy: actorName, decidedAt: nowLabel() },
          updates: appendUpdate(
            iss,
            'decision',
            `Reassigned to ${pending.requestedOwner} (${pending.requestedUnit || iss.ownerUnit}) by ${actorName}.`
          ),
          modifiedBy: getCurrentAccountEmail(),
          modifiedAt: new Date().toISOString(),
        }
      : {
          ...iss,
          pendingRequest: { ...pending, status: 'Rejected', decidedBy: actorName, decidedAt: nowLabel() },
          updates: appendUpdate(iss, 'decision', `Reassignment request declined by ${actorName}.`),
          modifiedBy: getCurrentAccountEmail(),
          modifiedAt: new Date().toISOString(),
        };
    commitIssueUpdate(updated, approve ? 'Issue owner reassigned.' : 'Reassignment declined.');
  };

  const handleClosureDecision = (
    iss: IssueRegisterItem,
    nextStatus: IssueWorkflowStatus,
    noteText: string,
    extraFlags?: { contested?: boolean }
  ) => {
    const isClosing = nextStatus === 'Closed' || nextStatus === 'Closed (MAR)';
    const updated: IssueRegisterItem = {
      ...iss,
      status: nextStatus,
      contested: extraFlags?.contested ?? iss.contested,
      isOverdue: isClosing ? false : iss.isOverdue,
      isDueSoon: isClosing ? false : iss.isDueSoon,
      daysStatus: isClosing ? `${nextStatus} ${nowLabel()}` : iss.daysStatus,
      closedAt: isClosing ? nowLabel() : iss.closedAt,
      closedBy: isClosing ? actorName : iss.closedBy,
      marApprover: nextStatus === 'Closed (MAR)' ? actorName : iss.marApprover,
      evidenceNote: isClosing && noteText ? noteText : iss.evidenceNote,
      updates: appendUpdate(iss, 'decision', noteText || `Moved to ${nextStatus}`),
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    };
    commitIssueUpdate(updated, `${iss.ref} moved to "${nextStatus}".`);
    if (isClosing) {
      linkAndCloseFinding(updated);
    }
    setReviewComment('');
  };

  const handleExportIssuesCsv = () => {
    const header = ['Ref', 'Title', 'Engagement', 'Severity', 'Owner', 'Department', 'Progress %', 'Current Due', 'Status', 'Basis of Closure'];
    const rows = displayed.map((i) => [
      i.ref,
      i.title,
      `${i.auditRef} - ${i.auditTitle}`,
      i.severity,
      i.owner,
      i.ownerUnit,
      String(isClosedStatus(i.status) ? 100 : i.progress ?? 0),
      i.currentDue,
      i.status,
      i.basisOfClosure || '',
    ]);
    const escCsv = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const csvContent = [header, ...rows].map((row) => row.map(escCsv).join(',')).join('\n');
    downloadCsv(csvContent, `issues-monitoring-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const handleExportIssuesWord = () => {
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const deptRowsHtml = departmentBreakdown
      .map(
        (d) =>
          `<tr><td>${esc(d.unit)}</td><td>${d.total}</td><td>${d.open}</td><td>${d.overdue}</td><td>${d.dueSoon}</td><td>${d.closed}</td></tr>`
      )
      .join('');
    const issueRowsHtml = displayed
      .map(
        (i) =>
          `<tr><td>${esc(i.ref)}</td><td>${esc(i.title)}</td><td>${esc(i.auditRef)}</td><td>${esc(i.severity)}</td><td>${esc(i.owner)} (${esc(i.ownerUnit)})</td><td>${esc(i.currentDue)}</td><td>${esc(i.status)}</td></tr>`
      )
      .join('');
    const html = `<html><head><meta charset="utf-8"><title>Issues Monitoring Report</title><style>body{font-family:Arial,sans-serif;font-size:11pt;color:#1e293b}h1,h2{color:#492785}table{border-collapse:collapse;width:100%;margin-top:10px;margin-bottom:18px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f3effb}</style></head><body><h1>Issues Register &amp; Monitoring Report</h1><p>Generated on ${esc(nowLabel())} by ${esc(actorName)} | Open: ${openIssues.length} | Overdue: ${overdueIssues.length} | Due in 30 days: ${dueSoonIssues.length} | Closed: ${closedIssues.length}</p><h2>Department Breakdown</h2><table><thead><tr><th>Department / Unit</th><th>Total</th><th>Open</th><th>Overdue</th><th>Due in 30 Days</th><th>Closed</th></tr></thead><tbody>${deptRowsHtml}</tbody></table><h2>Issue Register (${displayed.length})</h2><table><thead><tr><th>Ref</th><th>Issue</th><th>Audit</th><th>Severity</th><th>Owner</th><th>Current Due</th><th>Status</th></tr></thead><tbody>${issueRowsHtml}</tbody></table></body></html>`;
    const blob = new Blob([html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `issues-monitoring-report-${new Date().toISOString().slice(0, 10)}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getStatusBadgeClasses = (status: IssueWorkflowStatus) => {
    if (status === 'Overdue' || status === 'Rejected by engagement lead' || status === 'Returned by auditor') {
      return 'bg-rose-100 text-[#B93829] dark:bg-rose-500/20 dark:text-rose-200';
    }
    if (status === 'Extension requested' || status === 'For MAR approval') {
      return 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200';
    }
    if (AWAITING_CLOSURE_STATUSES.includes(status)) {
      return 'bg-[#DCE8FB] text-[#1D4ED8] dark:bg-sky-500/20 dark:text-sky-200';
    }
    if (status === 'Closed' || status === 'Closed (MAR)') {
      return 'bg-[#DCEFE2] text-[#1E6339] dark:bg-emerald-500/20 dark:text-emerald-200';
    }
    if (status === 'Open') {
      return 'bg-purple-100/55 dark:bg-white/[0.08] text-slate-700 dark:text-purple-200 border border-slate-200/85 dark:border-purple-300/15';
    }
    return 'bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-200';
  };

  return (
    <div className="space-y-4">
      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-5 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
            OPEN ISSUES
          </div>
          <div className="text-[30px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-1">
            {openIssues.length}
          </div>
          <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-2 tabular-nums">
            Across all audits
          </div>
        </div>

        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-5 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
            OVERDUE
          </div>
          <div className="text-[30px] font-bold text-[#B93829] font-mono-tabular leading-tight mt-1">
            {overdueIssues.length}
          </div>
          <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-2 tabular-nums">
            Past current due date
          </div>
        </div>

        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-5 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
            DUE WITHIN 30 DAYS
          </div>
          <div className="text-[30px] font-bold text-[#D97724] font-mono-tabular leading-tight mt-1">
            {dueSoonIssues.length}
          </div>
          <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-2 tabular-nums">
            Upcoming target dates
          </div>
        </div>

        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-5 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
            AWAITING CLOSURE
          </div>
          <div className="text-[30px] font-bold text-[#1D4ED8] dark:text-sky-300 font-mono-tabular leading-tight mt-1">
            {awaitingClosureIssues.length}
          </div>
          <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-2 tabular-nums">
            In 4-step closure validation
          </div>
        </div>
      </div>

      {/* Department Breakdown Matrix (IM-02..04) */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Department issue breakdown
            </h3>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
              Click a department row to filter the Issue Register below ({deptFilter === 'All' ? 'showing all units' : `filtered: ${deptFilter}`}).
            </p>
          </div>
          {deptFilter !== 'All' && (
            <button
              type="button"
              onClick={() => setDeptFilter('All')}
              className="px-2.5 py-1 rounded text-xs font-semibold text-[#492785] dark:text-purple-300 border border-purple-200 dark:border-purple-300/25 hover:bg-purple-50/70 dark:hover:bg-white/10 cursor-pointer"
            >
              Clear department filter
            </button>
          )}
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                <th className="py-2 pr-4">Department / Audit Unit</th>
                <th className="py-2 px-3 text-right">Total</th>
                <th className="py-2 px-3 text-right">Open</th>
                <th className="py-2 px-3 text-right">Overdue</th>
                <th className="py-2 px-3 text-right">Due in 30 Days</th>
                <th className="py-2 pl-3 text-right">Closed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-purple-300/10">
              {departmentBreakdown.map((dept) => {
                const selected = deptFilter === dept.unit;
                return (
                  <tr
                    key={dept.unit}
                    onClick={() => setDeptFilter((prev) => (prev === dept.unit ? 'All' : dept.unit))}
                    className={`cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#E4DDF8]/70 dark:bg-purple-500/20 font-semibold'
                        : 'hover:bg-purple-50/50 dark:hover:bg-white/5'
                    }`}
                  >
                    <td className="py-2 pr-4 text-slate-900 dark:text-purple-50 font-medium">{dept.unit}</td>
                    <td className="py-2 px-3 text-right text-slate-700 dark:text-purple-200 font-mono-tabular">{dept.total}</td>
                    <td className="py-2 px-3 text-right text-slate-900 dark:text-purple-50 font-mono-tabular font-semibold">{dept.open}</td>
                    <td className={`py-2 px-3 text-right font-mono-tabular font-semibold ${dept.overdue > 0 ? 'text-[#B93829]' : 'text-slate-500 dark:text-purple-300/70'}`}>{dept.overdue}</td>
                    <td className={`py-2 px-3 text-right font-mono-tabular ${dept.dueSoon > 0 ? 'text-[#D97724] font-semibold' : 'text-slate-500 dark:text-purple-300/70'}`}>{dept.dueSoon}</td>
                    <td className="py-2 pl-3 text-right text-emerald-700 dark:text-emerald-300 font-mono-tabular">{dept.closed}</td>
                  </tr>
                );
              })}
              {departmentBreakdown.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-slate-500 dark:text-purple-300/75">
                    No department issue statistics available.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Issue Register Card */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[19px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Issue register &amp; monitoring
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
              Track remediation progress, MAR requests, reassignment &amp; extension requests, and 4-step closure sign-off.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportIssuesCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/80 dark:bg-[#1B1330]/80 hover:bg-purple-50/70 dark:hover:bg-white/10 text-xs font-semibold text-slate-800 dark:text-purple-100 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportIssuesWord}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Word (.doc)</span>
            </button>
          </div>
        </div>

        {/* Status Tabs + Search / Audit Unit / Engagement Name Filters (IM-08) */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'Open', label: `Open ${openIssues.length}` },
              { id: 'Overdue', label: `Overdue ${overdueIssues.length}` },
              { id: 'Awaiting closure', label: `Awaiting closure ${awaitingClosureIssues.length}` },
              { id: 'Extension requested', label: `Extensions ${extensionRequestedIssues.length}` },
              { id: 'MAR', label: `MAR ${marPendingIssues.length}` },
              { id: 'Closed', label: `Closed ${closedIssues.length}` },
              { id: 'All', label: `All ${issues.length}` },
            ].map((tab) => {
              const active = filterTab === tab.id || (filterTab === 'For validation' && tab.id === 'Awaiting closure');
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
                    active
                      ? 'bg-[#492785] text-white border-[#492785] font-semibold'
                      : 'bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-slate-700 dark:text-purple-200 border-slate-300/90 dark:border-purple-300/25 hover:bg-purple-50/70 dark:hover:bg-white/10'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={issueSearch}
              onChange={(e) => setIssueSearch(e.target.value)}
              placeholder="Search issue ref, title, owner..."
              className="w-48 px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 placeholder:text-slate-400 focus:outline-none focus:border-[#492785]"
            />
            <select
              aria-label="Filter issues by audit unit"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
            >
              <option value="All">All audit units</option>
              {departmentBreakdown.map((d) => (
                <option key={d.unit} value={d.unit}>{d.unit}</option>
              ))}
            </select>
            <select
              aria-label="Filter issues by engagement"
              value={engFilter}
              onChange={(e) => setEngFilter(e.target.value)}
              className="max-w-[220px] px-2.5 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
            >
              <option value="All">All engagements</option>
              {engagementFilterOptions.map((opt) => (
                <option key={opt.ref} value={opt.ref}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                <th className="py-2.5 pr-4 w-28">REF</th>
                <th className="py-2.5 px-4">ISSUE &amp; AUDIT</th>
                <th className="py-2.5 px-4">SEVERITY</th>
                <th className="py-2.5 px-4">OWNER</th>
                <th className="py-2.5 px-4">PROGRESS</th>
                <th className="py-2.5 px-4">CURRENT DUE</th>
                <th className="py-2.5 px-4">STATUS</th>
                <th className="py-2.5 px-4">MODIFIED</th>
                <th className="py-2.5 pl-4 text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-[13px] tabular-nums">
              {displayed.map((iss, index) => (
                <tr key={iss.id} className="hover:bg-purple-50/40 dark:hover:bg-white/5 transition-colors">
                  <td className="py-3.5 pr-4 align-top font-mono-tabular text-xs font-semibold text-slate-800 dark:text-purple-100 whitespace-nowrap">
                    {normalizeLegacyIdentifier(iss.ref, 'IS', index + 1)}
                  </td>
                  <td className="py-3.5 px-4 align-top">
                    <div className="font-bold text-slate-900 dark:text-purple-50 leading-snug">
                      {iss.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                      <span className="font-mono-tabular">{iss.auditRef}</span> · {iss.auditTitle}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 align-top">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-xs font-bold text-white ${
                        iss.severity === 'Critical'
                          ? 'bg-[#B93829]'
                          : iss.severity === 'High'
                          ? 'bg-[#D97724]'
                          : 'bg-[#C99E2C]'
                      }`}
                    >
                      {iss.severity}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 align-top">
                    <div className="font-medium text-slate-900 dark:text-purple-50">{iss.owner}</div>
                    <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">{iss.ownerUnit}</div>
                  </td>
                  <td className="py-3.5 px-4 align-top whitespace-nowrap">
                    <div className="w-24">
                      <div className="text-xs font-semibold text-slate-800 dark:text-purple-100">
                        {isClosedStatus(iss.status) ? 100 : iss.progress ?? 0}%
                      </div>
                      <div className="w-full h-1.5 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden mt-1">
                        <div
                          className="h-full bg-[#492785] dark:bg-purple-400 rounded-full"
                          style={{ width: `${isClosedStatus(iss.status) ? 100 : iss.progress ?? 0}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 align-top whitespace-nowrap">
                    <div className="font-medium text-slate-900 dark:text-purple-50">{iss.currentDue}</div>
                    <div
                      className={`text-xs mt-0.5 ${
                        iss.isOverdue
                          ? 'text-[#B93829] font-medium'
                          : 'text-slate-500 dark:text-purple-300/75'
                      }`}
                    >
                      {iss.daysStatus}
                      {iss.extensionCount > 0 && ` · ${iss.extensionCount} ext.`}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 align-top">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold whitespace-nowrap ${getStatusBadgeClasses(iss.status)}`}>
                      {iss.status}
                    </span>
                    {iss.pendingRequest?.status === 'Pending' && (
                      <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 mt-1">
                        Pending {iss.pendingRequest.kind === 'mar' ? 'MAR approval' : iss.pendingRequest.kind}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 align-top text-xs text-slate-600 dark:text-purple-200/80 whitespace-nowrap">
                    <div>{iss.modifiedBy || iss.addedBy || '—'}</div>
                    <div className="text-[11px] text-slate-500 dark:text-purple-300/65">{formatAuditDate(iss.modifiedAt)}</div>
                  </td>
                  <td className="py-3.5 pl-4 align-top text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setIssueModalStep(0);
                        setActionMode(
                          AWAITING_CLOSURE_STATUSES.includes(iss.status)
                            ? 'closure'
                            : iss.status === 'For MAR approval'
                            ? 'mar'
                            : 'progress'
                        );
                        setSelectedIssue(iss);
                        setProgressInput(iss.progress ?? 0);
                        setProgressNote('');
                        setExtensionDate(toDateInputValue(iss.currentDue));
                        setExtensionReason('');
                        setClosureRemarks('');
                        setClosureAttachment('');
                        setClosureBasis(iss.basisOfClosure || 'Full implementation verified');
                        setClosureJustification(iss.justification || '');
                        setClosureMitigatingControls(iss.mitigatingControls || '');
                        setMarJustification('');
                        setMarMitigatingControls('');
                        setReassignOwnerKey('');
                        setReassignReason('');
                        setReviewComment('');
                        setIssueNotice(null);
                      }}
                      className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Manage
                    </button>
                  </td>
                </tr>
              ))}

              {displayed.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-xs text-slate-500 dark:text-purple-300/75">
                    {issues.length === 0
                      ? 'No audit issues currently registered. Approved final audit reports release findings into this register.'
                      : 'No issues match the selected filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Manage Issue (Progress, Reassignment, Extension, 4-Step Closure & Contest) */}
      {liveSelectedIssue && (() => {
        const meta = resolveIssueMeta(liveSelectedIssue);
        const currentStepIndex = ISSUE_CLOSURE_STEPS.findIndex((s) => s.key === liveSelectedIssue.status);
        const isClosed = isClosedStatus(liveSelectedIssue.status);
        const requestLocked = hasBlockingRequest(liveSelectedIssue);
        const isReturnedOrRejected =
          liveSelectedIssue.status === 'Returned by auditor' ||
          liveSelectedIssue.status === 'Rejected by engagement lead';

        const issueSections: FormSectionDef[] = [
          {
            id: 'overview',
            label: 'Issue Overview & Closure Stepper',
            description: 'Inspect remediation ownership, escalation contacts, and the 4-step closure workflow.',
          },
          {
            id: 'remediation',
            label: 'Actions & Closure Review',
            description: 'Record progress, request extensions/reassignment/MAR, or complete closure sign-off.',
          },
          {
            id: 'trail',
            label: 'Timeline & Audit Trail',
            description: 'Inspect chronological remediation updates, requests, and closure decisions.',
          },
        ];

        return (
          <SectionedModalForm
            title={liveSelectedIssue.title}
            subtitle={`${liveSelectedIssue.ref} · ${liveSelectedIssue.auditRef} · Status: ${liveSelectedIssue.status}`}
            sections={issueSections}
            currentStep={issueModalStep}
            onStepChange={setIssueModalStep}
            onClose={() => {
              setIssueNotice(null);
              setSelectedIssue(null);
            }}
            cancelLabel="Close"
            maxWidthClass="max-w-2xl"
          >
            {issueNotice && (
              <div className="mb-3 px-3.5 py-2 rounded-md bg-emerald-50/90 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-400/25 text-xs text-emerald-900 dark:text-emerald-200">
                {issueNotice}
              </div>
            )}

            {issueModalStep === 0 && (
              <div className="space-y-4">
                {/* 4-Step Closure Stepper */}
                <div className="p-3.5 rounded-lg border border-slate-200/80 dark:border-purple-300/15 bg-white/70 dark:bg-white/[0.03] space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900 dark:text-purple-50">
                      4-Step Closure Workflow
                    </span>
                    <span className="font-semibold text-[#492785] dark:text-purple-300">
                      {isClosed ? `${liveSelectedIssue.status} ✓` : liveSelectedIssue.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {ISSUE_CLOSURE_STEPS.map((step, idx) => {
                      const done = isClosed || (currentStepIndex >= 0 && idx < currentStepIndex);
                      const active = !isClosed && currentStepIndex === idx;
                      return (
                        <div
                          key={step.key}
                          className={`p-2 rounded-md border text-[11px] ${
                            done
                              ? 'bg-emerald-50/80 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-400/25 text-emerald-900 dark:text-emerald-200'
                              : active
                              ? 'bg-[#E4DDF8]/80 dark:bg-purple-500/25 border-[#492785]/40 text-[#492785] dark:text-purple-100 font-semibold'
                              : 'bg-white/60 dark:bg-white/[0.02] border-slate-200/80 dark:border-purple-300/15 text-slate-500 dark:text-purple-300/70'
                          }`}
                        >
                          <div>{step.label}</div>
                          <div className="text-[10px] mt-0.5 opacity-80">
                            {done ? 'Cleared' : active ? 'Current gate' : 'Pending'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10 border border-slate-200/80 dark:border-purple-300/15 rounded-lg bg-purple-50/40 dark:bg-white/[0.03] text-xs">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-slate-500 dark:text-purple-300/75 font-medium">Remediation Progress</span>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-purple-50">
                      {isClosed ? 100 : liveSelectedIssue.progress ?? 0}%
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-start justify-between gap-4">
                    <span className="text-slate-500 dark:text-purple-300/75 font-medium shrink-0">Action Owner</span>
                    <span className="font-semibold text-slate-900 dark:text-purple-50 text-right">
                      {liveSelectedIssue.owner} ({liveSelectedIssue.ownerUnit})
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-start justify-between gap-4">
                    <span className="text-slate-500 dark:text-purple-300/75 font-medium shrink-0">
                      Auditee Head / Monitor / Lead
                    </span>
                    <span className="text-slate-800 dark:text-purple-100 text-right">
                      {meta.auditeeHead || 'Direct to IA'} · Monitor: {meta.monitor} · Lead: {meta.approver}
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-start justify-between gap-4">
                    <span className="text-slate-500 dark:text-purple-300/75 font-medium shrink-0">Escalation Contact</span>
                    <span className="text-slate-800 dark:text-purple-100 text-right">{meta.escalation}</span>
                  </div>
                  <div className="px-3.5 py-2.5 space-y-1">
                    <span className="block text-slate-500 dark:text-purple-300/75 font-medium">Agreed Action Plan</span>
                    <p className="text-slate-800 dark:text-purple-100 leading-relaxed">
                      {liveSelectedIssue.actionPlanSummary || '—'}
                    </p>
                  </div>
                  {(liveSelectedIssue.basisOfClosure || liveSelectedIssue.justification || liveSelectedIssue.mitigatingControls) && (
                    <div className="px-3.5 py-2.5 space-y-1">
                      <span className="block text-slate-500 dark:text-purple-300/75 font-medium">
                        Basis of Closure / MAR Rationale
                      </span>
                      {liveSelectedIssue.basisOfClosure && (
                        <div className="text-slate-800 dark:text-purple-100">
                          <strong>Basis:</strong> {liveSelectedIssue.basisOfClosure}
                        </div>
                      )}
                      {liveSelectedIssue.justification && (
                        <div className="text-slate-700 dark:text-purple-200">
                          <strong>Justification:</strong> {liveSelectedIssue.justification}
                        </div>
                      )}
                      {liveSelectedIssue.mitigatingControls && (
                        <div className="text-slate-700 dark:text-purple-200">
                          <strong>Mitigating Controls:</strong> {liveSelectedIssue.mitigatingControls}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {issueModalStep === 1 && (
              <div className="space-y-4 text-xs">
                <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10 border border-slate-200/80 dark:border-purple-300/15 rounded-lg bg-white/60 dark:bg-white/[0.03]">
                  <div className="px-3.5 py-2 flex items-center justify-between gap-4">
                    <span className="text-slate-500 dark:text-purple-300/75 font-medium">Original → Current Due</span>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-purple-50">
                      {liveSelectedIssue.originalDue} → {liveSelectedIssue.currentDue} ({liveSelectedIssue.extensionCount} ext.)
                    </span>
                  </div>
                  <div className="px-3.5 py-2 flex items-center justify-between gap-4">
                    <span className="text-slate-500 dark:text-purple-300/75 font-medium">Timeline Standing</span>
                    <span className="font-medium text-slate-800 dark:text-purple-100">{liveSelectedIssue.daysStatus}</span>
                  </div>
                </div>

                {/* Pending Reassignment / Extension / MAR Decision Banner */}
                {liveSelectedIssue.pendingRequest?.status === 'Pending' && (
                  <div className="p-3.5 rounded-lg border border-amber-300/80 dark:border-amber-400/30 bg-amber-50/85 dark:bg-amber-500/10 space-y-2">
                    <div className="font-bold text-amber-950 dark:text-amber-200">
                      Pending{' '}
                      {liveSelectedIssue.pendingRequest.kind === 'extension'
                        ? 'Extension Request'
                        : liveSelectedIssue.pendingRequest.kind === 'mar'
                        ? 'Management Acceptance of Risk (MAR) Request'
                        : 'Reassignment Request'}
                    </div>
                    <div className="text-amber-900 dark:text-amber-100">
                      Requested by <strong>{liveSelectedIssue.pendingRequest.requestedBy}</strong> ({liveSelectedIssue.pendingRequest.requestedAt}):{' '}
                      {liveSelectedIssue.pendingRequest.kind === 'extension'
                        ? `New due date ${liveSelectedIssue.pendingRequest.requestedDate}`
                        : liveSelectedIssue.pendingRequest.kind === 'mar'
                        ? 'Requesting Management Acceptance of Risk closure'
                        : `Transfer to ${liveSelectedIssue.pendingRequest.requestedOwner} (${liveSelectedIssue.pendingRequest.requestedUnit})`}
                    </div>
                    <div className="text-amber-900/90 dark:text-amber-200/90">
                      Reason / Justification: {liveSelectedIssue.pendingRequest.reason}
                    </div>
                    {liveSelectedIssue.pendingRequest.mitigatingControls && (
                      <div className="text-amber-900/90 dark:text-amber-200/90">
                        Mitigating Controls: {liveSelectedIssue.pendingRequest.mitigatingControls}
                      </div>
                    )}
                    {canManageIssues && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleDecidePendingRequest(liveSelectedIssue, true)}
                          className="px-3 py-1.5 rounded bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold cursor-pointer whitespace-nowrap"
                        >
                          {liveSelectedIssue.pendingRequest.kind === 'mar' ? 'Approve MAR → Closed (MAR)' : 'Approve request'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecidePendingRequest(liveSelectedIssue, false)}
                          className="px-3 py-1.5 rounded border border-slate-300 dark:border-purple-300/25 bg-white dark:bg-[#24193E] text-slate-800 dark:text-purple-100 font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Decline request
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {!canManageIssues && !isClosed && (
                  <div className="p-3 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-slate-50/80 dark:bg-white/[0.03] text-xs text-slate-700 dark:text-purple-200">
                    <strong>View-only mode:</strong> Your role does not currently have permission to update remediation or approve issue closure in the Role Permission Matrix.
                  </div>
                )}

                {/* Active Closure Gate Review Box */}
                {canManageIssues && !isClosed && (AWAITING_CLOSURE_STATUSES.includes(liveSelectedIssue.status) || isReturnedOrRejected) && (
                  <div className="p-3.5 rounded-lg border border-[#492785]/35 dark:border-purple-400/30 bg-purple-50/70 dark:bg-purple-500/10 space-y-2.5">
                    <div className="font-bold text-[#492785] dark:text-purple-200">
                      Closure Gate Actions — Current Gate: {liveSelectedIssue.status}
                    </div>
                    {liveSelectedIssue.evidenceNote && (
                      <div className="p-2.5 rounded bg-white/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-purple-300/15 text-slate-700 dark:text-purple-100">
                        <strong>Submitted evidence:</strong> {liveSelectedIssue.evidenceNote}
                      </div>
                    )}
                    <textarea
                      rows={2}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Review remarks, verification notes, or return reason..."
                      className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                    />
                    <div className="flex flex-wrap gap-2">
                      {liveSelectedIssue.status === 'For auditee head approval' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleClosureDecision(
                                liveSelectedIssue,
                                'For auditor review',
                                reviewComment.trim() || `Approved by Auditee Head (${actorName}) and forwarded to Internal Audit.`
                              )
                            }
                            className="px-3 py-1.5 rounded bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Approve → Internal Audit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleClosureDecision(
                                liveSelectedIssue,
                                'In progress',
                                reviewComment.trim() || `Returned to owner by Auditee Head (${actorName}).`
                              )
                            }
                            className="px-3 py-1.5 rounded border border-amber-300 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Return to owner
                          </button>
                        </>
                      )}

                      {(liveSelectedIssue.status === 'For auditor review' || liveSelectedIssue.status === 'For validation') && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleClosureDecision(
                                liveSelectedIssue,
                                'For engagement lead approval',
                                reviewComment.trim() || `Evidence verified by reviewing auditor (${actorName}); endorsed to engagement lead.`
                              )
                            }
                            className="px-3 py-1.5 rounded bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Endorse to engagement lead
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleClosureDecision(
                                liveSelectedIssue,
                                'Returned by auditor',
                                reviewComment.trim() || `Returned to auditee by reviewing auditor (${actorName}).`
                              )
                            }
                            className="px-3 py-1.5 rounded border border-amber-300 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Return to auditee
                          </button>
                        </>
                      )}

                      {liveSelectedIssue.status === 'For engagement lead approval' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleClosureDecision(
                                liveSelectedIssue,
                                'Closed',
                                reviewComment.trim() || liveSelectedIssue.evidenceNote || `Closure approved by Engagement Lead (${actorName}).`
                              )
                            }
                            className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Approve closure
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleClosureDecision(
                                liveSelectedIssue,
                                'Rejected by engagement lead',
                                reviewComment.trim() || `Rejected by engagement lead (${actorName}).`
                              )
                            }
                            className="px-3 py-1.5 rounded border border-rose-300 bg-rose-50 dark:bg-rose-500/15 text-rose-900 dark:text-rose-200 font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleClosureDecision(
                                liveSelectedIssue,
                                'For independent review',
                                reviewComment.trim() || `Referred to Independent Review by Engagement Lead (${actorName}).`
                              )
                            }
                            className="px-3 py-1.5 rounded border border-slate-300 dark:border-purple-300/25 bg-white dark:bg-[#24193E] text-slate-800 dark:text-purple-100 font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Refer to independent review
                          </button>
                        </>
                      )}

                      {liveSelectedIssue.status === 'For independent review' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleClosureDecision(
                                liveSelectedIssue,
                                'Closed',
                                reviewComment.trim() || liveSelectedIssue.evidenceNote || `Closure accepted by Independent Reviewer (${actorName}).`
                              )
                            }
                            className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Accept closure &amp; close
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleClosureDecision(
                                liveSelectedIssue,
                                'In progress',
                                reviewComment.trim() || `Rejection upheld by Independent Reviewer (${actorName}); returned to remediation.`
                              )
                            }
                            className="px-3 py-1.5 rounded border border-rose-300 bg-rose-50 dark:bg-rose-500/15 text-rose-900 dark:text-rose-200 font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Uphold rejection
                          </button>
                        </>
                      )}

                      {isReturnedOrRejected && !liveSelectedIssue.contested && (
                        <button
                          type="button"
                          onClick={() =>
                            handleClosureDecision(
                              liveSelectedIssue,
                              'For independent review',
                              reviewComment.trim() || `Owner contested "${liveSelectedIssue.status}" and escalated to Independent Review.`,
                              { contested: true }
                            )
                          }
                          className="px-3 py-1.5 rounded bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Contest decision → Independent review
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {canManageIssues && !isClosed ? (
                  <div className="p-3.5 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/65 dark:bg-white/[0.03] space-y-3">
                    {requestLocked && (
                      <div className="px-3 py-2 rounded bg-amber-50/90 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/25 text-[11px] text-amber-900 dark:text-amber-200">
                        An active request or closure review is in progress. Only <strong>Status update</strong> remains available until it is resolved.
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'progress', label: 'Status update', disabled: false },
                        { id: 'closure', label: 'Submit for closure', disabled: requestLocked },
                        { id: 'extension', label: 'Request extension', disabled: requestLocked },
                        { id: 'reassign', label: 'Request reassignment', disabled: requestLocked },
                        { id: 'mar', label: 'Request MAR', disabled: requestLocked },
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          disabled={mode.disabled}
                          title={mode.disabled ? 'Complete or resolve the active request before creating another request.' : undefined}
                          onClick={() => setActionMode(mode.id as typeof actionMode)}
                          className={`px-2.5 py-1 rounded-md border font-semibold whitespace-nowrap ${
                            mode.disabled
                              ? 'opacity-45 cursor-not-allowed bg-slate-100 dark:bg-white/[0.02] text-slate-400 border-slate-200 dark:border-purple-300/10'
                              : actionMode === mode.id
                              ? 'bg-[#492785] text-white border-[#492785] cursor-pointer'
                              : 'bg-white/80 dark:bg-white/[0.04] text-slate-700 dark:text-purple-200 border-slate-300/90 dark:border-purple-300/20 cursor-pointer'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>

                    {actionMode === 'progress' && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <label className="font-semibold text-slate-800 dark:text-purple-100">
                            Completion Progress (%)
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={5}
                              value={progressInput}
                              onChange={(e) => setProgressInput(Number(e.target.value))}
                              className="w-36 accent-[#492785]"
                            />
                            <span className="font-mono-tabular font-bold w-10 text-right text-slate-900 dark:text-purple-50">
                              {progressInput}%
                            </span>
                          </div>
                        </div>
                        <textarea
                          rows={2}
                          value={progressNote}
                          onChange={(e) => setProgressNote(e.target.value)}
                          placeholder="Describe remediation milestones completed or blockers..."
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                        />
                        <button
                          type="button"
                          disabled={!progressNote.trim()}
                          onClick={() => handleStatusUpdate(liveSelectedIssue)}
                          className="px-3.5 py-1.5 rounded bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Save status update
                        </button>
                      </div>
                    )}

                    {actionMode === 'closure' && (
                      <div className="space-y-2.5">
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                            Basis of Closure
                          </label>
                          <select
                            value={closureBasis}
                            onChange={(e) => setClosureBasis(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                          >
                            <option value="Full implementation verified">Full implementation verified</option>
                            <option value="Control redesign completed">Control redesign completed</option>
                            <option value="Compensating controls implemented">Compensating controls implemented</option>
                            <option value="Superseded / obsolete process">Superseded / obsolete process</option>
                          </select>
                        </div>
                        <textarea
                          rows={2}
                          value={closureRemarks}
                          onChange={(e) => setClosureRemarks(e.target.value)}
                          placeholder="Summarize implemented control fix and evidence reference..."
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={closureJustification}
                            onChange={(e) => setClosureJustification(e.target.value)}
                            placeholder="Justification (why control gap is resolved)"
                            className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                          />
                          <input
                            type="text"
                            value={closureMitigatingControls}
                            onChange={(e) => setClosureMitigatingControls(e.target.value)}
                            placeholder="Mitigating controls (if applicable)"
                            className="px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-slate-800 dark:text-purple-100 font-semibold cursor-pointer">
                            <span>{closureAttachment ? closureAttachment : 'Attach evidence file'}</span>
                            <input
                              type="file"
                              className="sr-only"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) setClosureAttachment(f.name);
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            disabled={!closureRemarks.trim() || requestLocked}
                            onClick={() => handleSubmitForClosure(liveSelectedIssue)}
                            className="px-3.5 py-1.5 rounded bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Submit for closure sign-off
                          </button>
                        </div>
                      </div>
                    )}

                    {actionMode === 'extension' && (
                      <div className="space-y-2.5">
                        <input
                          type="date"
                          min={toDateInputValue(liveSelectedIssue.currentDue) || undefined}
                          value={extensionDate}
                          onChange={(e) => setExtensionDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                        />
                        <textarea
                          rows={2}
                          value={extensionReason}
                          onChange={(e) => setExtensionReason(e.target.value)}
                          placeholder="Explain why the current target date needs extension..."
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                        />
                        <button
                          type="button"
                          disabled={
                            requestLocked ||
                            !extensionDate ||
                            (Boolean(toDateInputValue(liveSelectedIssue.currentDue)) &&
                              extensionDate <= toDateInputValue(liveSelectedIssue.currentDue)) ||
                            !extensionReason.trim()
                          }
                          onClick={() => handleRequestExtension(liveSelectedIssue)}
                          className="px-3.5 py-1.5 rounded bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Submit extension request
                        </button>
                      </div>
                    )}

                    {actionMode === 'reassign' && (
                      <div className="space-y-2.5">
                        <select
                          value={reassignOwnerKey}
                          onChange={(e) => setReassignOwnerKey(e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                        >
                          <option value="">Select target action owner &amp; unit</option>
                          {auditeeDirectory.map((d) => {
                            const val = `${d.head} (${d.unit})`;
                            return (
                              <option key={d.id || val} value={val}>
                                {d.head} — {d.unit}{d.reportsTo ? ` (Reports to: ${d.reportsTo})` : ''}
                              </option>
                            );
                          })}
                        </select>
                        <textarea
                          rows={2}
                          value={reassignReason}
                          onChange={(e) => setReassignReason(e.target.value)}
                          placeholder="Explain why remediation responsibility belongs to the proposed unit..."
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                        />
                        <button
                          type="button"
                          disabled={requestLocked || !reassignOwnerKey || !reassignReason.trim()}
                          onClick={() => handleRequestReassignment(liveSelectedIssue)}
                          className="px-3.5 py-1.5 rounded bg-[#492785] hover:bg-[#3b1f6b] text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Submit reassignment request
                        </button>
                      </div>
                    )}

                    {actionMode === 'mar' && (
                      <div className="space-y-2.5">
                        <p className="text-[11px] text-slate-600 dark:text-purple-200/80">
                          Management Acceptance of Risk (MAR) closes an issue without full remediation when executive management accepts residual risk with compensating controls.
                        </p>
                        <textarea
                          rows={2}
                          value={marJustification}
                          onChange={(e) => setMarJustification(e.target.value)}
                          placeholder="Business & risk justification for Management Acceptance of Risk..."
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                        />
                        <textarea
                          rows={2}
                          value={marMitigatingControls}
                          onChange={(e) => setMarMitigatingControls(e.target.value)}
                          placeholder="Existing compensating / mitigating controls..."
                          className="w-full px-2.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded bg-white/90 dark:bg-[#24193E]/90 text-slate-900 dark:text-purple-50"
                        />
                        <button
                          type="button"
                          disabled={requestLocked || !marJustification.trim() || !marMitigatingControls.trim()}
                          onClick={() => handleRequestMar(liveSelectedIssue)}
                          className="px-3.5 py-1.5 rounded bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Submit for MAR approval
                        </button>
                      </div>
                    )}
                  </div>
                ) : isClosed ? (
                  <div className="p-3 rounded-lg bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-400/25 text-emerald-900 dark:text-emerald-200">
                    This issue has been {liveSelectedIssue.status === 'Closed (MAR)' ? 'closed under Management Acceptance of Risk (MAR)' : 'validated and closed'}{liveSelectedIssue.closedAt ? ` on ${liveSelectedIssue.closedAt}` : ''}.
                  </div>
                ) : (
                  <div className="p-3 rounded-lg bg-slate-100/80 dark:bg-white/[0.06] border border-slate-200/85 dark:border-purple-300/20 text-slate-600 dark:text-purple-200">
                    View-only access: your role does not have edit permission for issue remediation actions in the Role Permission Matrix.
                  </div>
                )}
              </div>
            )}

            {issueModalStep === 2 && (
              <div className="space-y-4">
                <AuditTrailSection
                  summaryItems={[
                    { label: 'Issue Reference', value: liveSelectedIssue.ref },
                    { label: 'Engagement Reference', value: liveSelectedIssue.auditRef },
                    { label: 'Current Status', value: liveSelectedIssue.status },
                    { label: 'Original → Current Due', value: `${liveSelectedIssue.originalDue} → ${liveSelectedIssue.currentDue}` },
                    { label: 'Extensions Granted', value: `${liveSelectedIssue.extensionCount}` },
                  ]}
                  trailItems={[
                    { label: 'Created / Added By', value: liveSelectedIssue.addedBy || '—' },
                    { label: 'Last Modified By', value: liveSelectedIssue.modifiedBy || '—' },
                    { label: 'Last Modified Date', value: formatAuditDate(liveSelectedIssue.modifiedAt) },
                    { label: 'Basis of Closure', value: liveSelectedIssue.basisOfClosure || 'Pending' },
                    { label: 'Justification / Mitigating Controls', value: [liveSelectedIssue.justification, liveSelectedIssue.mitigatingControls].filter(Boolean).join(' · ') || 'None recorded' },
                    { label: 'Latest Extension Reason', value: liveSelectedIssue.extensionReason || 'None recorded' },
                    { label: 'Closure Validation Note', value: liveSelectedIssue.evidenceNote || 'Pending closure validation' },
                  ]}
                />

                <div className="border border-slate-200/80 dark:border-purple-300/15 rounded-lg p-3.5 bg-white/60 dark:bg-white/[0.02] space-y-2 text-xs">
                  <div className="font-bold text-slate-900 dark:text-purple-50">
                    Remediation &amp; Closure Timeline ({(liveSelectedIssue.updates ?? []).length})
                  </div>
                  {(liveSelectedIssue.updates ?? []).length === 0 ? (
                    <p className="text-slate-500 dark:text-purple-300/75">
                      No remediation or closure updates recorded yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
                      {(liveSelectedIssue.updates ?? []).map((u) => (
                        <div key={u.id} className="py-2">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-purple-300/75">
                            <strong className="text-slate-800 dark:text-purple-100">
                              {u.by} ({u.role}) · {u.kind}
                            </strong>
                            <span>{u.at}</span>
                          </div>
                          <p className="text-slate-700 dark:text-purple-200 mt-0.5 leading-relaxed">
                            {typeof u.progressPct === 'number' ? `[${u.progressPct}%] ` : ''}
                            {u.note}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </SectionedModalForm>
        );
      })()}
    </div>
  );
};

// 5. MASTER DATA, SETUP, AND ACCESS VIEWS
export interface AuditorRecord {
  name: string;
  role: string;
  email: string;
  skills: string;
  isActive?: boolean;
}

export interface AuditeeUnitRecord {
  id?: string;
  unit: string;
  head: string;
  title: string;
  email: string;
  reportsTo?: string;
  isActive?: boolean;
}

export const DEFAULT_ENTITY_TYPES = [
  'Department',
  'Branch',
  'Product / process',
  'IT system',
  'Vendor',
];

export const DEFAULT_AUDIT_CATEGORIES = [
  'Operations',
  'Credit review',
  'IT audit',
  'Information security',
  'Compliance',
  'Financial',
  'Branch audit',
];

const DEFAULT_DEPARTMENTS = [
  'Administrative Services',
  'Branch Banking',
  'Compliance',
  'Credit',
  'Finance',
  'Human Resources',
  'Information Technology',
  'Internal Audit',
  'Operations',
  'Risk Management',
];

const DEFAULT_CONFIGURABLE_LISTS = {
  departments: DEFAULT_DEPARTMENTS,
  audit_types: ['Financial audit', 'Operational audit', 'Compliance audit', 'IT audit', 'Thematic audit'],
  finding_categories: ['Financial reporting', 'Operations', 'Regulatory compliance', 'Information technology', 'Governance', 'Other'],
  finding_severities: ['Critical', 'High', 'Medium', 'Low'],
  report_ratings: ['Excellent', 'Very Satisfactory', 'Satisfactory', 'Needs Improvement', 'Unsatisfactory'],
  signatories: [
    'M. Santos – Chief Audit Executive',
    'Audit-in-charge (from the team)',
    'R. Dizon – Deputy CAE',
    'E. Bautista – Chair, Board Audit Committee',
  ],
  audit_statuses: ['Planned', 'Scheduled', 'In progress', 'Reporting', 'Closed', 'Deferred', 'Cancelled'],
};

type ConfigurableListKey = keyof typeof DEFAULT_CONFIGURABLE_LISTS;
const CONFIGURABLE_LISTS: { key: ConfigurableListKey; label: string; description: string }[] = [
  { key: 'departments', label: 'Departments', description: 'Departments available in auditee and audit-universe forms.' },
  { key: 'audit_types', label: 'Audit types', description: 'Maintain the types of audits available for planning.' },
  { key: 'finding_categories', label: 'Finding categories', description: 'Maintain the categories used to classify audit findings.' },
  { key: 'finding_severities', label: 'Finding severities', description: 'Maintain severity levels used for audit findings.' },
  { key: 'report_ratings', label: 'Report ratings', description: 'Maintain report rating options.' },
  { key: 'signatories', label: 'Signatories', description: 'People or roles available for document sign-off.' },
  { key: 'audit_statuses', label: 'Audit statuses', description: 'Maintain statuses used by audit operations.' },
];

const normalizeAuditeeDirectory = (records: AuditeeUnitRecord[]): AuditeeUnitRecord[] => {
  const seenIds = new Set<string>();
  let seq = 1;
  return records.map((record) => {
    let resolvedId = record.id?.trim() || '';
    if (!resolvedId || seenIds.has(resolvedId)) {
      while (seenIds.has(formatIdentifier('AD', seq).toLowerCase())) {
        seq += 1;
      }
      resolvedId = formatIdentifier('AD', seq).toLowerCase();
      seq += 1;
    }
    seenIds.add(resolvedId);
    return {
      ...record,
      id: resolvedId,
      reportsTo: record.reportsTo ?? '',
      isActive: record.isActive ?? true,
    };
  });
};

const isAuditeeRole = (role: string): boolean =>
  role.toLowerCase().includes('auditee') || normalizeRole(role).endsWith('(auditee)');

const normalizeLegacyRoleLabel = (role: string): string => {
  const trimmed = role.trim().replace(/\s*\(Internal Audit\)\s*$/i, '').trim();
  if (/^auditee(?:$|\s*[·-])/i.test(trimmed)) {
    return trimmed.replace(/^auditee/i, 'Issue Owner (auditee)');
  }
  return trimmed || 'Auditor';
};

const DEFAULT_AUDITORS: AuditorRecord[] = [
  {
    name: 'M. Santos',
    role: 'Chief Audit Executive',
    email: 'm.santos@citysavings.com.ph',
    skills: 'Operations, Credit review, IT audit, Information security, Compliance, Financial, Branch audit',
  },
  {
    name: 'J. Dela Cruz',
    role: 'Audit Division Head',
    email: 'j.delacruz@citysavings.com.ph',
    skills: 'IT audit, Information security',
  },
  {
    name: 'A. Villanueva',
    role: 'Audit Supervisor',
    email: 'a.villanueva@citysavings.com.ph',
    skills: 'Operations, Financial, Branch audit',
  },
  {
    name: 'P. Mendoza',
    role: 'Audit-in-Charge',
    email: 'p.mendoza@citysavings.com.ph',
    skills: 'IT audit, Information security',
  },
  {
    name: 'K. Lim',
    role: 'Assisting Auditor',
    email: 'k.lim@citysavings.com.ph',
    skills: 'Compliance, Branch audit, Operations',
  },
  {
    name: 'D. Ramos',
    role: 'Assisting Auditor',
    email: 'd.ramos@citysavings.com.ph',
    skills: 'Credit review, Financial',
  },
  {
    name: 'B. Tolentino',
    role: 'Assisting Auditor',
    email: 'b.tolentino@citysavings.com.ph',
    skills: 'IT audit, Operations',
  },
  {
    name: 'R. Garcia',
    role: 'Assisting Auditor',
    email: 'r.garcia@citysavings.com.ph',
    skills: 'Operations, Financial, Compliance',
  },
  {
    name: 'L. Fernandez',
    role: 'Assisting Auditor',
    email: 'l.fernandez@citysavings.com.ph',
    skills: 'Branch audit, Compliance, Credit review',
  },
];

const DEFAULT_AUDITEE_DIRECTORY: AuditeeUnitRecord[] = [
  {
    unit: 'Operations · Cash & clearing',
    head: 'R. Bautista',
    title: 'VP, Operations',
    email: 'r.bautista@citysavings.com.ph',
  },
  {
    unit: 'Operations · Billing & collection',
    head: 'R. Bautista',
    title: 'VP, Operations',
    email: 'r.bautista@citysavings.com.ph',
  },
  {
    unit: 'Operations · Records & Collateral',
    head: 'R. Bautista',
    title: 'VP, Operations',
    email: 'r.bautista@citysavings.com.ph',
  },
  {
    unit: 'Loan Release & Disbursement · Card ops',
    head: 'G. Soriano',
    title: 'AVP, Loan Release & Cards',
    email: 'g.soriano@citysavings.com.ph',
  },
  {
    unit: 'IT · Core banking (Temenos T24)',
    head: 'E. Navarro',
    title: 'VP, Chief Information Officer',
    email: 'e.navarro@citysavings.com.ph',
  },
  {
    unit: 'IT · Digital channels',
    head: 'E. Navarro',
    title: 'VP, Chief Information Officer',
    email: 'e.navarro@citysavings.com.ph',
  },
  {
    unit: 'IT · Payment switches',
    head: 'E. Navarro',
    title: 'VP, Chief Information Officer',
    email: 'e.navarro@citysavings.com.ph',
  },
  {
    unit: 'IT · Network & Infrastructure Security',
    head: 'E. Navarro',
    title: 'VP, Chief Information Officer',
    email: 'e.navarro@citysavings.com.ph',
  },
  {
    unit: 'IT & Operations · Mission-Critical Systems',
    head: 'E. Navarro',
    title: 'VP, Chief Information Officer',
    email: 'e.navarro@citysavings.com.ph',
  },
  {
    unit: 'Lending · Salary loans',
    head: 'V. Pascual',
    title: 'VP, Consumer & Teacher Lending',
    email: 'v.pascual@citysavings.com.ph',
  },
  {
    unit: 'Lending · Product governance',
    head: 'V. Pascual',
    title: 'VP, Consumer & Teacher Lending',
    email: 'v.pascual@citysavings.com.ph',
  },
  {
    unit: 'Lending · Key Regional Hub',
    head: 'V. Pascual',
    title: 'VP, Consumer & Teacher Lending',
    email: 'v.pascual@citysavings.com.ph',
  },
  {
    unit: 'Compliance · AML / CFT',
    head: 'C. Dizon',
    title: 'Chief Compliance Officer',
    email: 'c.dizon@citysavings.com.ph',
  },
  {
    unit: 'Legal & Compliance · Accreditation',
    head: 'C. Dizon',
    title: 'Chief Compliance Officer',
    email: 'c.dizon@citysavings.com.ph',
  },
  {
    unit: 'Vendor Management & IT · Compliance',
    head: 'C. Dizon',
    title: 'Chief Compliance Officer',
    email: 'c.dizon@citysavings.com.ph',
  },
  {
    unit: 'Treasury · Liquidity',
    head: 'L. Mercado',
    title: 'VP, Treasurer',
    email: 'l.mercado@citysavings.com.ph',
  },
  {
    unit: 'Finance · General Ledger',
    head: 'L. Mercado',
    title: 'VP, Treasurer',
    email: 'l.mercado@citysavings.com.ph',
  },
  {
    unit: 'Branch Banking · Mindanao Region',
    head: 'G. Soriano',
    title: 'VP, Branch Banking',
    email: 'g.soriano@citysavings.com.ph',
  },
  {
    unit: 'Branch Banking · Visayas Region',
    head: 'G. Soriano',
    title: 'VP, Branch Banking',
    email: 'g.soriano@citysavings.com.ph',
  },
  {
    unit: 'Administrative Services · General services',
    head: 'M. Ocampo',
    title: 'AVP, Administrative Services',
    email: 'm.ocampo@citysavings.com.ph',
  },
];

export const DEFAULT_SETUP_ITEMS = [
  {
    id: 'ob-1',
    group: '1. Organization & branding',
    stepNum: 1,
    title: 'Organization name, unit & report header',
    description:
      'Set the institution name, internal audit department title, address, and confidentiality banner printed on all Word (.docx) memos and reports.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: 'City Savings Bank · Internal Audit Division',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'settings' as MainTabId,
  },
  {
    id: 'ob-2',
    group: '1. Organization & branding',
    stepNum: 2,
    title: 'Planning horizon & active audit year',
    description:
      'Confirm the multi-year planning window (default 2026–2028) and the active plan year shown on the Overview and Annual Plan.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: 'Active plan year: 2026 (3-year horizon)',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'annual-plan' as MainTabId,
  },
  {
    id: 'am-1',
    group: '2. Audit methodology & risk scoring',
    stepNum: 3,
    title: 'Inherent risk matrix (Likelihood × Impact)',
    description:
      'Review the 5×5 scoring thresholds (High ≥ 15, Medium ≥ 8, Low < 8) and risk rating definitions.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: '5×5 matrix · 3 risk tiers configured',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'universe' as MainTabId,
  },
  {
    id: 'am-2',
    group: '2. Audit methodology & risk scoring',
    stepNum: 4,
    title: 'Risk-based audit cycle frequencies',
    description:
      'Set how many months may elapse before an entity becomes due for re-audit based on its inherent risk rating.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: 'High 12m · Medium 24m · Low 36m',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'settings' as MainTabId,
  },
  {
    id: 'am-3',
    group: '2. Audit methodology & risk scoring',
    stepNum: 5,
    title: 'Engagement sizing, hours & capacity defaults',
    description:
      'Configure working days, calendar span, team size, and budgeted hours per engagement size (Small, Medium, Large, Extra-large) plus annual auditor capacity.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: '8 h/day · 220 days/auditor/yr (1,760 h)',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'settings' as MainTabId,
  },
  {
    id: 'md-1',
    group: '3. Master data & directories',
    stepNum: 6,
    title: 'Entity types & Audit Divisions',
    description:
      'Define the classification lists used in the Audit Universe and Annual Plan (e.g., Department, Branch, Product / process, IT system, Vendor; Operations, Credit review, IT audit, etc.).',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: '5 entity types · 7 audit divisions',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'master-data' as MainTabId,
  },
  {
    id: 'md-2',
    group: '3. Master data & directories',
    stepNum: 7,
    title: 'Internal Audit team & specialisations',
    description:
      'Register all internal auditors, their roles, email addresses, and category specialisations so auto-assignment and independent review routing work.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: '9 auditors in directory',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'master-data' as MainTabId,
  },
  {
    id: 'md-3',
    group: '3. Master data & directories',
    stepNum: 8,
    title: 'Auditee directory (departments, units & unit heads)',
    description:
      'Maintain the list of business units, branch regions, and unit heads who receive notifications, inquiries, draft findings, and action-plan assignments.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: '20 auditee units registered',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'master-data' as MainTabId,
  },
  {
    id: 'md-4',
    group: '3. Master data & directories',
    stepNum: 9,
    title: 'Signatories & approval hierarchy',
    description:
      'Confirm who acts as Chief Audit Executive, Audit Division Head, Audit Supervisor, and independent reviewers for audit review and sign-off.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: '1 CAE · 2 Audit Division Heads',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'access' as MainTabId,
  },
  {
    id: 'up-1',
    group: '4. Audit Universe & Annual Plan baseline',
    stepNum: 10,
    title: 'Populate the Audit Universe & last-audited dates',
    description:
      'Import or enter all auditable departments, branches, products/processes, IT systems, and vendors together with their inherent risk scores and last audit dates.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: '160 auditable entities using High, Medium, and Low risk tiers',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'universe' as MainTabId,
  },
  {
    id: 'up-2',
    group: '4. Audit Universe & Annual Plan baseline',
    stepNum: 11,
    title: 'Generate & balance the Annual Audit Plan',
    description:
      'Auto-populate due audits from the Universe, assign leads and reviewers, balance hours across quarters, and export the Audit Committee plan package.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: '20 engagements across plan years',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'annual-plan' as MainTabId,
  },
  {
    id: 'up-3',
    group: '4. Audit Universe & Annual Plan baseline',
    stepNum: 12,
    title: 'Seed historical open issues for follow-up tracking',
    description:
      'Load any prior-year open audit findings, action owners, and target remediation dates so Stage 06 Follow-up & Closure reflects your live backlog.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: '9 issues tracked (9 open)',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'issues' as MainTabId,
  },
  {
    id: 'ac-1',
    group: '5. Access control & go-live',
    stepNum: 13,
    title: 'User accounts & role-based access control',
    description:
      'Verify user accounts, roles (System administrator, CAE, Audit Division Head, Audit Supervisor, reviewers, executives, committee members, and issue owners), and engagement/unit scopes before activating RBAC.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: 'Active accounts · Enforcement: Enforced',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'access' as MainTabId,
  },
  {
    id: 'ac-2',
    group: '5. Access control & go-live',
    stepNum: 14,
    title: 'Remove sample data & take a baseline backup',
    description:
      'Once your real master data and universe are loaded, export a JSON backup from Settings so the baseline configuration can be restored at any time.',
    status: 'Done' as 'Done' | 'In progress' | 'To do',
    summary: 'Backup & restore available in Settings',
    note: '',
    actionLabel: 'Open →',
    targetTab: 'settings' as MainTabId,
  },
];

interface AccessUserRow {
  id: string;
  name: string;
  title: string;
  email: string;
  roles: string[];
  scope: string;
  status: string;
  employeeNumber?: string;
  dateGranted?: string;
  lastModified?: string;
  lastLoginDate?: string;
  failedLoginCount?: number;
  isLocked?: boolean;
  requiresPasswordChange?: boolean;
  passwordLastChanged?: string | null;
  mfaEnabled?: boolean;
  isPrivileged?: boolean;
}

export interface MatrixRow {
  capability: string;
  sysAdmin: string;
  cae: string;
  divHead: string;
  supervising: string;
  inCharge: string;
  assisting: string;
  auditee: string;
  rolePermissions?: Record<string, string>;
  rolePermissionDefaults?: Record<string, string>;
}

const MATRIX_PERMISSION_PRESETS = [
  'Full',
  'Approve & Issue',
  'Approve & Edit',
  'Approve / Return',
  'Approve',
  'Final Sign-Off',
  'Final Review',
  'Issue & Sign',
  'Review & Sign',
  'Propose & Edit',
  'Propose',
  'Lead & Facilitate',
  'Lead & Prepare',
  'Lead',
  'Verify & Close',
  'Verify',
  'Override',
  'Configure',
  'Edit',
  'Review',
  'Review notes',
  'Review draft',
  'Review / Reassign',
  'Compile draft',
  'Recommend',
  'Draft',
  'Draft (assigned)',
  'Perform',
  'Assigned audit tests',
  'Test remediation',
  'Present findings',
  'Record minutes',
  'Peer reviewer only',
  'Submit action plan & target date',
  'Upload remediation evidence',
  'Respond to inquiries',
  'Receive & Acknowledge',
  'Read issued report',
  'View all',
  'View',
  'Close Critical/High',
];

const getMatrixValue = (row: MatrixRow, role: AppRoleDefinition): string => {
  if (row.rolePermissions) {
    const exactKey = Object.keys(row.rolePermissions).find(
      (key) => key.trim().toLowerCase() === role.name.trim().toLowerCase()
    );
    if (exactKey !== undefined) {
      return row.rolePermissions[exactKey];
    }
  }
  const lower = role.name.trim().toLowerCase();
  const capLower = row.capability.toLowerCase();
  if (lower === 'system administrator' || lower === 'admin' || lower.includes('system administrator')) {
    return typeof row.sysAdmin === 'string' ? row.sysAdmin : 'Full';
  }
  if (lower.includes('chief audit executive')) {
    return typeof row.cae === 'string' ? row.cae : '—';
  }
  if (lower.includes('audit division head') || lower.includes('audit manager')) {
    return typeof row.divHead === 'string' ? row.divHead : '—';
  }
  if (lower.includes('independent reviewer')) {
    if (capLower.includes('tier 1')) return 'Approve / Return';
    if (capLower.includes('working papers')) return 'Review';
    if (capLower.includes('annual audit plan') || capLower.includes('audit universe') || capLower.includes('final audit report')) return 'View';
    return typeof row.supervising === 'string' ? row.supervising : '—';
  }
  if (lower.includes('audit supervisor') || lower.includes('supervising auditor')) {
    return typeof row.supervising === 'string' ? row.supervising : '—';
  }
  if (lower.includes('audit committee member')) {
    if (capLower.includes('annual audit plan') || capLower.includes('final audit report') || capLower.includes('follow-up')) {
      return 'View';
    }
    return '—';
  }
  if (lower.includes('executive viewer')) {
    if (capLower.includes('annual audit plan') || capLower.includes('final audit report')) {
      return 'View';
    }
    return '—';
  }
  if (lower.includes('audit-in-charge')) {
    return typeof row.inCharge === 'string' ? row.inCharge : '—';
  }
  if (lower === 'auditor' || lower.includes('assisting auditor')) {
    return typeof row.assisting === 'string' ? row.assisting : '—';
  }
  if (lower === 'auditee' || lower.includes('auditee')) {
    return typeof row.auditee === 'string' ? row.auditee : '—';
  }
  return '—';
};

const getDefaultMatrixPermission = (row: MatrixRow, role: AppRoleDefinition): string => {
  const baseline = DEFAULT_ROLE_PERMISSIONS_MATRIX.find(
    (candidate) => candidate.capability === row.capability
  );
  if (baseline) {
    const baseVal = getMatrixValue(baseline, role);
    if (baseVal && baseVal !== '—') return baseVal;
  }
  return 'View';
};

export const DEFAULT_ROLE_PERMISSIONS_MATRIX: MatrixRow[] = [
  { capability: 'Overview Dashboard', sysAdmin: 'Full', cae: 'Full', divHead: 'View', supervising: 'View', inCharge: 'View', assisting: 'View', auditee: 'View' },
  { capability: 'System Setup, Master Data & Settings', sysAdmin: 'Full', cae: 'Full', divHead: 'View', supervising: 'View', inCharge: '—', assisting: '—', auditee: '—' },
  { capability: 'User Accounts & Role Assignments (Access)', sysAdmin: 'Full', cae: 'View', divHead: '—', supervising: '—', inCharge: '—', assisting: '—', auditee: '—' },
  { capability: 'Audit Universe & Inherent Risk Scoring', sysAdmin: 'Full', cae: 'Full', divHead: 'Edit', supervising: 'Edit', inCharge: 'View', assisting: 'View', auditee: '—' },
  { capability: 'Annual Audit Plan & Budgeted Hours', sysAdmin: 'Full', cae: 'Approve & Edit', divHead: 'Propose & Edit', supervising: 'Propose', inCharge: 'View', assisting: 'View', auditee: '—' },
  { capability: 'Timeline & Calendar of Activities', sysAdmin: 'Full', cae: 'Full', divHead: 'View', supervising: 'View', inCharge: 'View', assisting: 'View', auditee: '—' },
  { capability: 'Stage 02 Notification & Kickoff Memo', sysAdmin: 'Full', cae: 'Issue & Sign', divHead: 'Review & Sign', supervising: 'Review', inCharge: 'Draft', assisting: 'Draft (assigned)', auditee: 'Receive & Acknowledge' },
  { capability: 'Stage 03 Working Papers — Prepare & Submit', sysAdmin: 'Full', cae: 'View all', divHead: 'Review / Reassign', supervising: 'Review / Reassign', inCharge: 'Lead & Prepare', assisting: 'Assigned audit tests', auditee: 'Respond to inquiries' },
  { capability: 'Stage 03 Tier 1 Independent Quality Review', sysAdmin: 'Configure', cae: 'Override', divHead: 'Approve / Return', supervising: 'Approve / Return', inCharge: 'Review notes', assisting: 'Peer reviewer only', auditee: '—' },
  { capability: 'Stage 03 Tier 2 Head of Internal Audit Sign-Off', sysAdmin: 'Configure', cae: 'Final Sign-Off', divHead: 'Sign-Off', supervising: 'Recommend', inCharge: '—', assisting: '—', auditee: '—' },
  { capability: 'Stage 04 Exit Conference & Management Responses', sysAdmin: 'Full', cae: 'Approve', divHead: 'Lead & Facilitate', supervising: 'Facilitate', inCharge: 'Present findings', assisting: 'Record minutes', auditee: 'Submit action plan & target date' },
  { capability: 'Stage 05 Final Audit Report Issuance', sysAdmin: 'Full', cae: 'Approve & Issue', divHead: 'Final Review', supervising: 'Review draft', inCharge: 'Compile draft', assisting: 'Compile draft', auditee: 'Read issued report' },
  { capability: 'My Audits Portal (Auditee Collaboration)', sysAdmin: 'Full', cae: 'View', divHead: 'View', supervising: 'View', inCharge: 'View', assisting: 'View', auditee: 'Respond & Upload' },
  { capability: 'Stage 06 Follow-up, Extensions & Issue Closure', sysAdmin: 'Full', cae: 'Close Critical/High', divHead: 'Verify & Close', supervising: 'Verify', inCharge: 'Test remediation', assisting: 'Test remediation', auditee: 'Upload remediation evidence' },
];

export const MasterDataSetupAccessView: React.FC<{
  tab: 'master-data' | 'setup' | 'access';
  currentUser: UserProfile;
  userProfiles: UserProfile[];
  canSimulateAccess: boolean;
  accessActive?: boolean;
  onToggleAccess?: () => void;
  onSelectTab?: (tab: MainTabId) => void;
  onAddUserProfile?: (user: UserProfile) => void;
  onUpdateUserProfile?: (user: UserProfile) => void;
  onDeleteUserProfile?: (id: string) => void;
  onResetSystemForUAT?: () => Promise<void> | void;
  onRolePermissionMatrixChange?: (rows: MatrixRow[]) => void;
  universe?: UniverseEntity[];
  engagements?: AuditEngagement[];
  issues?: IssueRegisterItem[];
  auditDivisionRiskScales?: AuditDivisionRiskScale[];
  onUpdateUniverseEntity?: (entity: UniverseEntity) => void;
  onEntityTypesChange?: (types: string[]) => void;
  onAuditCategoriesChange?: (categories: string[]) => void;
  passwordChangeRequests?: PasswordChangeRequest[];
  onRefreshPasswordRequests?: () => Promise<void> | void;
}> = ({
  tab,
  currentUser,
  userProfiles,
  canSimulateAccess,
  accessActive,
  onToggleAccess,
  onSelectTab,
  onAddUserProfile,
  onUpdateUserProfile,
  onDeleteUserProfile,
  onResetSystemForUAT,
  onRolePermissionMatrixChange,
  universe = [],
  engagements = [],
  issues = [],
  auditDivisionRiskScales = [],
  onUpdateUniverseEntity,
  onEntityTypesChange,
  onAuditCategoriesChange,
  passwordChangeRequests: externalPasswordRequests,
  onRefreshPasswordRequests,
}) => {
  const isSystemAdmin = isSystemAdminRole(
    currentUser.headerSubtitle || currentUser.roleTitle,
    currentUser.isPrivileged
  );

  // ── Master data state with persistence ─────────────────────────────────────
  const [entityTypes, setEntityTypes] = useState<string[]>(DEFAULT_ENTITY_TYPES);
  const [newEntityType, setNewEntityType] = useState('');
  const [editingEntityType, setEditingEntityType] = useState<string | null>(null);
  const [editingEntityValue, setEditingEntityValue] = useState('');

  const [auditCategories, setAuditCategories] = useState<string[]>(DEFAULT_AUDIT_CATEGORIES);
  const [newAuditCategory, setNewAuditCategory] = useState('');
  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [editingCategoryValue, setEditingCategoryValue] = useState('');

  const [inactiveMasterItems, setInactiveMasterItems] = useState<Record<string, string[]>>({});
  const [docSignatoryRefs, setDocSignatoryRefs] = useState<string[]>([]);
  const [masterDataNotice, setMasterDataNotice] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const [auditorsList, setAuditorsList] = useState<AuditorRecord[]>(
    DEFAULT_AUDITORS.map((a) => ({ ...a, isActive: true }))
  );
  const [auditorSearch, setAuditorSearch] = useState('');
  const [auditeeDirectory, setAuditeeDirectory] = useState<AuditeeUnitRecord[]>(
    normalizeAuditeeDirectory(DEFAULT_AUDITEE_DIRECTORY)
  );
  const [auditeeSearch, setAuditeeSearch] = useState('');

  // 14 Setup steps across 5 groups matching Audit-Management-System (8).png & (12).png
  const [setupItems, setSetupItems] = useState(DEFAULT_SETUP_ITEMS);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');

  // ── Modal State for Auditors ───────────────────────────────────────────────
  const [showAuditorModal, setShowAuditorModal] = useState(false);
  const [auditorModalStep, setAuditorModalStep] = useState(0);
  const [editingAuditorEmail, setEditingAuditorEmail] = useState<string | null>(null);
  const [auditorFormName, setAuditorFormName] = useState('');
  const [auditorFormRole, setAuditorFormRole] = useState('Assisting Auditor');
  const [auditorFormEmail, setAuditorFormEmail] = useState('');
  const [auditorFormSkills, setAuditorFormSkills] = useState('');
  const [auditorFormIsActive, setAuditorFormIsActive] = useState(true);
  const [auditorFormError, setAuditorFormError] = useState<string | null>(null);

  // ── Modal State for Auditee Directory ──────────────────────────────────────
  const [showAuditeeModal, setShowAuditeeModal] = useState(false);
  const [auditeeModalStep, setAuditeeModalStep] = useState(0);
  const [editingAuditeeId, setEditingAuditeeId] = useState<string | null>(null);
  const [editingAuditeeUnit, setEditingAuditeeUnit] = useState<string | null>(null);
  const [auditeeFormUnit, setAuditeeFormUnit] = useState('');
  const [auditeeFormHead, setAuditeeFormHead] = useState('');
  const [auditeeFormTitle, setAuditeeFormTitle] = useState('VP, Operations');
  const [auditeeFormEmail, setAuditeeFormEmail] = useState('');
  const [auditeeFormReportsTo, setAuditeeFormReportsTo] = useState('');
  const [auditeeFormIsActive, setAuditeeFormIsActive] = useState(true);
  const [auditeeFormError, setAuditeeFormError] = useState<string | null>(null);

  const [configurableLists, setConfigurableLists] = useState(DEFAULT_CONFIGURABLE_LISTS);
  const [editingLookupItem, setEditingLookupItem] = useState<{ key: ConfigurableListKey; value: string } | null>(null);
  const [editingLookupValue, setEditingLookupValue] = useState('');
  const [newLookupValues, setNewLookupValues] = useState<Record<ConfigurableListKey, string>>({
    departments: '',
    audit_types: '',
    finding_categories: '',
    finding_severities: '',
    report_ratings: '',
    signatories: '',
    audit_statuses: '',
  });

  // ── Access Users state & sync with DB profiles ─────────────────────────────
  const [accessUsers, setAccessUsers] = useState<AccessUserRow[]>([]);
  const [localPasswordRequests, setLocalPasswordRequests] = useState<PasswordChangeRequest[]>([]);
  const [busyPwRequestId, setBusyPwRequestId] = useState<string | null>(null);
  const passwordRequests = externalPasswordRequests ?? localPasswordRequests;
  const pendingPasswordRequests = passwordRequests.filter((r) => r.status === 'Pending');
  const savedRegistryRef = React.useRef<Record<string, { email?: string; scope?: string }>>({});
  const hasUserProfilesRef = React.useRef(userProfiles.length > 0);
  hasUserProfilesRef.current = userProfiles.length > 0;
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userTypeFilter, setUserTypeFilter] = useState('All types');
  const [userRoleFilter, setUserRoleFilter] = useState('All roles');
  const [userStatusFilter, setUserStatusFilter] = useState('All statuses');
  const [roleDefinitions, setRoleDefinitions] = useState<AppRoleDefinition[]>(DEFAULT_ROLE_DEFINITIONS);
  const [customRolesState, setCustomRolesState] = useState<AppRoleDefinition[]>([]);
  const [newRoleName, setNewRoleName] = useState('');
  const [editingRoleName, setEditingRoleName] = useState<string | null>(null);
  const [editingRoleDraftName, setEditingRoleDraftName] = useState('');

  // ── Edit Access Modal State ────────────────────────────────────────────────
  const [editingAccessUser, setEditingAccessUser] = useState<any | null>(null);
  const [accessEditModalStep, setAccessEditModalStep] = useState(0);
  const [editFormName, setEditFormName] = useState('');
  const [editFormEmail, setEditFormEmail] = useState('');
  const [editFormRole, setEditFormRole] = useState('Auditor');
  const [editFormScope, setEditFormScope] = useState('');
  const [editFormStatus, setEditFormStatus] = useState('Active');
  const [editFormEmpNo, setEditFormEmpNo] = useState('');
  const [editFormMfa, setEditFormMfa] = useState(false);
  const [editFormPrivileged, setEditFormPrivileged] = useState(false);

  // ── Configurable Role Permissions Matrix ───────────────────────────────────
  const [matrixRows, setMatrixRows] = useState<MatrixRow[]>(DEFAULT_ROLE_PERMISSIONS_MATRIX);
  const [isEditingMatrix, setIsEditingMatrix] = useState(false);
  const [matrixRowsBeforeEdit, setMatrixRowsBeforeEdit] = useState<MatrixRow[] | null>(null);
  const [newMatrixCapability, setNewMatrixCapability] = useState('');

  // ── Load persisted master data & setup checklist on mount ───────────────────
  useEffect(() => {
    fetchMasterData<AppRoleDefinition[]>('app_roles', []).then((roles) => {
      if (Array.isArray(roles) && roles.length > 0) {
        const customOnly = roles
          .filter((r) => r.custom && r.name?.trim())
          .map((r) => ({
            ...r,
            name: r.name.trim().toLowerCase() === 'auditee' ? 'Issue Owner (auditee)' : r.name,
          }));
        setCustomRolesState(customOnly);
        if (!hasUserProfilesRef.current) {
          const savedNames = roles
            .filter((r) => !r.custom && r.name?.trim())
            .map((r) => normalizeLegacyRoleLabel(r.name));
          const mergedRoles = mergeWithDefaultRoles(savedNames, customOnly);
          setRoleDefinitions(mergedRoles);
          try {
            localStorage.setItem('ams_master_app_roles', JSON.stringify(mergedRoles));
          } catch {
            // ignore
          }
        }
      }
    });
    fetchMasterData<Record<string, string[]>>('master_inactive_items', {}).then((inactiveMap) => {
      const safeInactive =
        inactiveMap && typeof inactiveMap === 'object' && !Array.isArray(inactiveMap)
          ? inactiveMap
          : {};
      setInactiveMasterItems(safeInactive);

      fetchMasterData('entity_types', DEFAULT_ENTITY_TYPES).then((types) => {
        setEntityTypes(types);
        const hidden = new Set((safeInactive.entity_types || []).map((v) => v.trim().toLowerCase()));
        onEntityTypesChange?.(types.filter((t) => !hidden.has(t.trim().toLowerCase())));
      });
      fetchMasterData('audit_categories', DEFAULT_AUDIT_CATEGORIES).then((cats) => {
        setAuditCategories(cats);
        const hidden = new Set((safeInactive.audit_categories || []).map((v) => v.trim().toLowerCase()));
        onAuditCategoriesChange?.(cats.filter((c) => !hidden.has(c.trim().toLowerCase())));
      });
    });
    fetchMasterData<Array<{ signedBy?: string; notedBy?: string }>>('doc_signatories', []).then((sigs) => {
      if (Array.isArray(sigs)) {
        const refs = sigs
          .flatMap((s) => [s.signedBy || '', s.notedBy || ''])
          .map((s) => s.trim())
          .filter((s) => Boolean(s) && s !== '— None —');
        setDocSignatoryRefs(refs);
      }
    });
    fetchMasterData('auditors', DEFAULT_AUDITORS).then((auds) => {
      if (Array.isArray(auds)) {
        const normalized = auds.map((a) => ({
          ...a,
          role: normalizeLegacyRoleLabel(a.role),
          isActive: a.isActive ?? true,
        }));
        setAuditorsList(normalized);
      }
    });
    fetchMasterData('auditee_directory', DEFAULT_AUDITEE_DIRECTORY).then((dirs) => {
      const normalized = normalizeAuditeeDirectory(dirs);
      setAuditeeDirectory(normalized);
      if (JSON.stringify(normalized) !== JSON.stringify(dirs)) {
        saveMasterData('auditee_directory', normalized);
      }
    });
    CONFIGURABLE_LISTS.forEach(({ key }) => {
      fetchMasterData(key, DEFAULT_CONFIGURABLE_LISTS[key]).then((values) => {
        setConfigurableLists((prev) => ({ ...prev, [key]: values }));
      });
    });
    fetchMasterData('setup_checklist', DEFAULT_SETUP_ITEMS).then(setSetupItems);
    fetchMasterData<AccessUserRow[]>('access_users_registry', []).then((saved) => {
      if (saved && Array.isArray(saved) && saved.length > 0) {
        const normalizedSaved = saved.map((u) => {
          const cleanRoles = Array.isArray(u.roles)
            ? u.roles.map((r: string) => normalizeLegacyRoleLabel(r))
            : ['Assisting Auditor'];
          savedRegistryRef.current[u.id] = { email: u.email, scope: u.scope };
          savedRegistryRef.current[u.name.toLowerCase()] = { email: u.email, scope: u.scope };
          return {
            ...u,
            roles: cleanRoles,
            title: normalizeLegacyRoleLabel(u.title || `${cleanRoles[0]} · Internal Audit`),
          };
        });
        if (!hasUserProfilesRef.current) {
          setAccessUsers(normalizedSaved);
        }
      }
    });
    fetchMasterData('role_permissions_matrix', DEFAULT_ROLE_PERMISSIONS_MATRIX).then((saved) => {
      if (saved && Array.isArray(saved) && saved.length > 0) {
        setMatrixRows(mergeMatrixWithDefaultRows(saved, DEFAULT_ROLE_PERMISSIONS_MATRIX) as MatrixRow[]);
      }
    });
    if (!externalPasswordRequests) {
      void fetchPasswordChangeRequests().then(setLocalPasswordRequests);
    }
  }, []);

  // Sync access users and roleDefinitions whenever userProfiles from Supabase change
  useEffect(() => {
    if (userProfiles && userProfiles.length > 0) {
      const profileRoleNames: string[] = [];
      const seenRoleLower = new Set<string>();

      const dbUsers = userProfiles.map((p) => {
        const regEntry = savedRegistryRef.current[p.id] || savedRegistryRef.current[p.name.toLowerCase()];
        const existing = accessUsers.find(
          (u) => u.id === p.id || u.name.toLowerCase() === p.name.toLowerCase()
        );
        const resolvedEmail =
          p.email ||
          regEntry?.email ||
          existing?.email ||
          `${p.name.toLowerCase().replace(/[^a-z0-9]/g, '.')}@citysavings.com.ph`;

        const resolveRoles = (): string[] => {
          const rawRoleStr = resolveAuditRoleLabel(p.headerSubtitle, p.roleTitle);
          const parts = rawRoleStr
            .split(',')
            .map((part) => normalizeLegacyRoleLabel(part))
            .filter(Boolean);
          return parts.length > 0 ? parts : ['Auditor'];
        };

        const resolvedRoles = resolveRoles();
        resolvedRoles.forEach((roleName) => {
          const lower = roleName.toLowerCase();
          if (!seenRoleLower.has(lower)) {
            seenRoleLower.add(lower);
            profileRoleNames.push(roleName);
          }
        });

        const cleanRoleTitle = normalizeLegacyRoleLabel(p.roleTitle || resolvedRoles[0] || 'Auditor');
        return {
          id: p.id,
          name: p.name,
          title: `${cleanRoleTitle} · ${p.department || 'Internal Audit'}`,
          email: resolvedEmail,
          roles: resolvedRoles,
          scope: regEntry?.scope || (p.department === 'Internal Audit' ? 'Full access' : `${p.department || 'Internal Audit'} operations`),
          status: p.accountStatus === 'Inactive' ? 'Suspended' : (p.accountStatus || 'Active'),
          employeeNumber: p.employeeNumber || 'EMP-DB',
          dateGranted: '2026-01-15',
          lastModified: p.accountModifiedAt ? p.accountModifiedAt.slice(0, 10) : '2026-01-15',
          lastLoginDate: p.lastLoginDate || '—',
          failedLoginCount: p.failedLoginCount || 0,
          isLocked: p.isLocked || false,
          requiresPasswordChange: p.requiresPasswordChange || false,
          passwordLastChanged: p.passwordLastChanged,
          mfaEnabled: p.mfaEnabled || false,
          isPrivileged: p.isPrivileged || false,
        };
      });

      const mergedRoles = mergeWithDefaultRoles(profileRoleNames, customRolesState);
      setRoleDefinitions(mergedRoles);
      try {
        localStorage.setItem('ams_master_app_roles', JSON.stringify(mergedRoles));
      } catch {
        // ignore
      }

      setAccessUsers(dbUsers as any);
      saveMasterData('access_users_registry', dbUsers);
    }
  }, [userProfiles, customRolesState]);

  // ── Access tab local security state ────────────────────────────────────────
  const [masterSubTab, setMasterSubTab] = useState<'classifications' | 'auditors' | 'auditees' | 'lists'>('classifications');
  const [accessSubTab, setAccessSubTab] = useState<'users' | 'roles' | 'security'>('users');
  const [accessNotice, setAccessNotice] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [showAddUserForm, setShowAddUserForm] = useState(false);
  const [addUserModalStep, setAddUserModalStep] = useState(0);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserEmployeeNo, setNewUserEmployeeNo] = useState('');
  const [newUserRole, setNewUserRole] = useState('Auditor');
  const [newUserScope, setNewUserScope] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);
  const [newUserNameError, setNewUserNameError] = useState('');
  const [newUserFormError, setNewUserFormError] = useState('');
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [generatedTempPw, setGeneratedTempPw] = useState('');
  const [showTempPw, setShowTempPw] = useState(false);
  const [loginSimUser, setLoginSimUser] = useState('');
  const [loginSimPw, setLoginSimPw] = useState('');
  const [showLoginSimPw, setShowLoginSimPw] = useState(false);
  const [loginSimError, setLoginSimError] = useState('');
  const [loginSimSuccess, setLoginSimSuccess] = useState('');

  const notifyAccess = (type: 'success' | 'error', msg: string) => {
    setAccessNotice({ type, msg });
    setTimeout(() => setAccessNotice(null), 4500);
  };

  const notifyMasterData = (type: 'success' | 'error', msg: string) => {
    setMasterDataNotice({ type, msg });
    setTimeout(() => setMasterDataNotice(null), 5000);
  };

  const isMasterItemInactive = (
    listKey: string,
    value: string,
    map = inactiveMasterItems
  ): boolean => {
    const list = map[listKey] || [];
    const target = value.trim().toLowerCase();
    return list.some((item) => item.trim().toLowerCase() === target);
  };

  const filterActiveMasterValues = (
    listKey: string,
    values: string[],
    map = inactiveMasterItems
  ): string[] => values.filter((v) => !isMasterItemInactive(listKey, v, map));

  const toggleMasterItemActive = (listKey: string, value: string) => {
    const target = value.trim().toLowerCase();
    const current = inactiveMasterItems[listKey] || [];
    const wasInactive = current.some((item) => item.trim().toLowerCase() === target);
    const nextList = wasInactive
      ? current.filter((item) => item.trim().toLowerCase() !== target)
      : [...current, value.trim()];
    const nextMap = { ...inactiveMasterItems, [listKey]: nextList };
    setInactiveMasterItems(nextMap);
    saveMasterData('master_inactive_items', nextMap);
    if (listKey === 'entity_types') {
      onEntityTypesChange?.(filterActiveMasterValues('entity_types', entityTypes, nextMap));
    } else if (listKey === 'audit_categories') {
      onAuditCategoriesChange?.(filterActiveMasterValues('audit_categories', auditCategories, nextMap));
    }
    notifyMasterData(
      'success',
      wasInactive
        ? `"${value}" has been reactivated and restored to selection lists.`
        : `"${value}" has been deactivated (historical records preserved).`
    );
  };

  const getMasterItemInUseReason = (listKey: string, value: string): string | null => {
    const target = value.trim().toLowerCase();
    if (!target) return null;

    switch (listKey) {
      case 'entity_types': {
        const count = universe.filter((e) => (e.category || '').trim().toLowerCase() === target).length;
        return count > 0 ? `Used by ${count} Audit Universe ${count === 1 ? 'entity' : 'entities'}` : null;
      }
      case 'audit_categories': {
        const uniCount = universe.filter((e) => (e.division || '').trim().toLowerCase() === target).length;
        const engCount = engagements.filter(
          (e) =>
            (e.category || '').trim().toLowerCase() === target ||
            (e.department || '').trim().toLowerCase() === target
        ).length;
        const scaleCount = auditDivisionRiskScales.filter(
          (s) => (s.name || '').trim().toLowerCase() === target
        ).length;
        const audCount = auditorsList.filter((a) =>
          a.skills
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .includes(target)
        ).length;
        const total = uniCount + engCount + scaleCount + audCount;
        return total > 0 ? `Actively referenced in ${total} record(s) (Universe/Plan/Divisions/Auditors)` : null;
      }
      case 'departments': {
        const uniCount = universe.filter((e) => (e.division || '').trim().toLowerCase() === target).length;
        const engCount = engagements.filter((e) => (e.department || '').trim().toLowerCase() === target).length;
        const issCount = issues.filter((i) => (i.ownerUnit || '').trim().toLowerCase() === target).length;
        const dirCount = auditeeDirectory.filter((d) => (d.unit || '').trim().toLowerCase() === target).length;
        const profCount = userProfiles.filter((u) => (u.department || '').trim().toLowerCase() === target).length;
        const total = uniCount + engCount + issCount + dirCount + profCount;
        return total > 0 ? `Actively used by ${total} record(s)` : null;
      }
      case 'audit_types': {
        const count = engagements.filter((e) => (e.category || '').trim().toLowerCase() === target).length;
        return count > 0 ? `Used by ${count} audit ${count === 1 ? 'engagement' : 'engagements'}` : null;
      }
      case 'finding_categories': {
        const count = engagements.reduce(
          (sum, e) =>
            sum + e.findings.filter((f) => (f.category || '').trim().toLowerCase() === target).length,
          0
        );
        return count > 0 ? `Used by ${count} audit ${count === 1 ? 'finding' : 'findings'}` : null;
      }
      case 'finding_severities': {
        const findCount = engagements.reduce(
          (sum, e) =>
            sum + e.findings.filter((f) => (f.severity || '').trim().toLowerCase() === target).length,
          0
        );
        const issCount = issues.filter((i) => (i.severity || '').trim().toLowerCase() === target).length;
        const total = findCount + issCount;
        return total > 0 ? `Used by ${total} finding/issue record(s)` : null;
      }
      case 'report_ratings': {
        const count = engagements.filter((e) => (e.reportRating || '').trim().toLowerCase() === target).length;
        return count > 0 ? `Used by ${count} engagement report(s)` : null;
      }
      case 'signatories': {
        const sigCount = docSignatoryRefs.filter((s) => s.toLowerCase() === target).length;
        const engCount = engagements.filter((e) => {
          const head = (e.headReviewer || '').trim().toLowerCase();
          return Boolean(head) && target.startsWith(head);
        }).length;
        const total = sigCount + engCount;
        return total > 0 ? `Assigned in ${total} document/engagement signatory setting(s)` : null;
      }
      case 'audit_statuses': {
        const count = engagements.filter((e) => (e.status || '').trim().toLowerCase() === target).length;
        return count > 0 ? `Used by ${count} audit ${count === 1 ? 'engagement' : 'engagements'}` : null;
      }
      default:
        return null;
    }
  };

  const getAuditorInUseReason = (aud: AuditorRecord): string | null => {
    const nameTarget = aud.name.trim().toLowerCase();
    const uniCount = universe.filter((e) => (e.defaultLead || '').trim().toLowerCase() === nameTarget).length;
    const engCount = engagements.filter(
      (e) =>
        (e.lead || '').trim().toLowerCase() === nameTarget ||
        (e.headReviewer || '').trim().toLowerCase() === nameTarget ||
        (e.independentReviewer || '').trim().toLowerCase() === nameTarget ||
        e.workingNotes.some((w) => (w.author || '').trim().toLowerCase() === nameTarget)
    ).length;
    const total = uniCount + engCount;
    return total > 0 ? `Assigned to ${total} universe/engagement record(s)` : null;
  };

  const getAuditeeInUseReason = (dir: AuditeeUnitRecord): string | null => {
    const unitTarget = dir.unit.trim().toLowerCase();
    const headTarget = dir.head.trim().toLowerCase();
    const combinedTarget = `${dir.head} (${dir.unit})`.trim().toLowerCase();
    const uniCount = universe.filter((e) => {
      const lead = (e.defaultLead || '').trim().toLowerCase();
      return lead === combinedTarget || lead === unitTarget;
    }).length;
    const engCount = engagements.filter(
      (e) =>
        (e.department || '').trim().toLowerCase() === unitTarget ||
        (e.addresseeName || '').trim().toLowerCase() === headTarget
    ).length;
    const issCount = issues.filter(
      (i) =>
        (i.ownerUnit || '').trim().toLowerCase() === unitTarget ||
        (i.owner || '').trim().toLowerCase() === headTarget
    ).length;
    const total = uniCount + engCount + issCount;
    return total > 0 ? `Referenced by ${total} universe/engagement/issue record(s)` : null;
  };

  // ── Handlers: Entity Types ─────────────────────────────────────────────────
  const handleAddEntityType = () => {
    if (!newEntityType.trim()) return;
    const trimmed = newEntityType.trim();
    if (entityTypes.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      notifyMasterData('error', `Entity type "${trimmed}" already exists.`);
      return;
    }
    const updated = [...entityTypes, trimmed];
    setEntityTypes(updated);
    onEntityTypesChange?.(filterActiveMasterValues('entity_types', updated));
    saveMasterData('entity_types', updated);
    setNewEntityType('');
    notifyMasterData('success', `Entity type "${trimmed}" added.`);
  };

  const handleRemoveEntityType = (et: string) => {
    const reason = getMasterItemInUseReason('entity_types', et);
    if (reason) {
      notifyMasterData('error', `Cannot remove "${et}": ${reason}. Use the deactivate tick button instead.`);
      return;
    }
    const updated = entityTypes.filter((item) => item !== et);
    setEntityTypes(updated);
    onEntityTypesChange?.(filterActiveMasterValues('entity_types', updated));
    saveMasterData('entity_types', updated);
    if (isMasterItemInactive('entity_types', et)) {
      const nextInactive = {
        ...inactiveMasterItems,
        entity_types: (inactiveMasterItems.entity_types || []).filter(
          (i) => i.trim().toLowerCase() !== et.trim().toLowerCase()
        ),
      };
      setInactiveMasterItems(nextInactive);
      saveMasterData('master_inactive_items', nextInactive);
    }
    notifyMasterData('success', `Entity type "${et}" removed.`);
  };

  const handleStartEditEntityType = (et: string) => {
    setEditingEntityType(et);
    setEditingEntityValue(et);
  };

  const handleSaveEditEntityType = (oldVal: string) => {
    const trimmed = editingEntityValue.trim();
    if (!trimmed || trimmed === oldVal) {
      setEditingEntityType(null);
      return;
    }
    if (entityTypes.some((item) => item !== oldVal && item.toLowerCase() === trimmed.toLowerCase())) {
      notifyMasterData('error', `Entity type "${trimmed}" already exists.`);
      return;
    }
    const updated = entityTypes.map((item) => (item === oldVal ? trimmed : item));
    let nextInactive = inactiveMasterItems;
    if (isMasterItemInactive('entity_types', oldVal)) {
      nextInactive = {
        ...inactiveMasterItems,
        entity_types: (inactiveMasterItems.entity_types || []).map((item) =>
          item.trim().toLowerCase() === oldVal.trim().toLowerCase() ? trimmed : item
        ),
      };
      setInactiveMasterItems(nextInactive);
      saveMasterData('master_inactive_items', nextInactive);
    }
    setEntityTypes(updated);
    onEntityTypesChange?.(filterActiveMasterValues('entity_types', updated, nextInactive));
    saveMasterData('entity_types', updated);
    universe
      .filter((entity) => entity.category.trim().toLowerCase() === oldVal.trim().toLowerCase())
      .forEach((entity) => onUpdateUniverseEntity?.({
        ...entity,
        category: trimmed,
        modifiedBy: getCurrentAccountEmail(),
        modifiedAt: new Date().toISOString(),
      }));
    setEditingEntityType(null);
    notifyMasterData('success', `Entity type renamed to "${trimmed}".`);
  };

  // ── Handlers: Audit Division (persisted under audit_categories) ────────────
  const handleAddAuditCategory = () => {
    if (!newAuditCategory.trim()) return;
    const trimmed = newAuditCategory.trim();
    if (auditCategories.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      notifyMasterData('error', `Audit Division "${trimmed}" already exists.`);
      return;
    }
    const updated = [...auditCategories, trimmed];
    setAuditCategories(updated);
    onAuditCategoriesChange?.(filterActiveMasterValues('audit_categories', updated));
    saveMasterData('audit_categories', updated);
    setNewAuditCategory('');
    notifyMasterData('success', `Audit Division "${trimmed}" added.`);
  };

  const handleRemoveAuditCategory = (cat: string) => {
    const reason = getMasterItemInUseReason('audit_categories', cat);
    if (reason) {
      notifyMasterData('error', `Cannot remove "${cat}": ${reason}. Use the deactivate tick button instead.`);
      return;
    }
    const updated = auditCategories.filter((item) => item !== cat);
    setAuditCategories(updated);
    onAuditCategoriesChange?.(filterActiveMasterValues('audit_categories', updated));
    saveMasterData('audit_categories', updated);
    if (isMasterItemInactive('audit_categories', cat)) {
      const nextInactive = {
        ...inactiveMasterItems,
        audit_categories: (inactiveMasterItems.audit_categories || []).filter(
          (i) => i.trim().toLowerCase() !== cat.trim().toLowerCase()
        ),
      };
      setInactiveMasterItems(nextInactive);
      saveMasterData('master_inactive_items', nextInactive);
    }
    notifyMasterData('success', `Audit Division "${cat}" removed.`);
  };

  const handleStartEditCategory = (cat: string) => {
    setEditingCategory(cat);
    setEditingCategoryValue(cat);
  };

  const handleSaveEditCategory = (oldVal: string) => {
    const trimmed = editingCategoryValue.trim();
    if (!trimmed || trimmed === oldVal) {
      setEditingCategory(null);
      return;
    }
    if (auditCategories.some((item) => item !== oldVal && item.toLowerCase() === trimmed.toLowerCase())) {
      notifyMasterData('error', `Audit Division "${trimmed}" already exists.`);
      return;
    }
    const updated = auditCategories.map((item) => (item === oldVal ? trimmed : item));
    let nextInactive = inactiveMasterItems;
    if (isMasterItemInactive('audit_categories', oldVal)) {
      nextInactive = {
        ...inactiveMasterItems,
        audit_categories: (inactiveMasterItems.audit_categories || []).map((item) =>
          item.trim().toLowerCase() === oldVal.trim().toLowerCase() ? trimmed : item
        ),
      };
      setInactiveMasterItems(nextInactive);
      saveMasterData('master_inactive_items', nextInactive);
    }
    setAuditCategories(updated);
    onAuditCategoriesChange?.(filterActiveMasterValues('audit_categories', updated, nextInactive));
    saveMasterData('audit_categories', updated);
    universe
      .filter((entity) => entity.division.trim().toLowerCase() === oldVal.trim().toLowerCase())
      .forEach((entity) => onUpdateUniverseEntity?.({
        ...entity,
        division: trimmed,
        modifiedBy: getCurrentAccountEmail(),
        modifiedAt: new Date().toISOString(),
      }));
    setEditingCategory(null);
    notifyMasterData('success', `Audit Division renamed to "${trimmed}".`);
  };

  // ── Handlers: Edit Access Modal ────────────────────────────────────────────
  const handleOpenEditAccess = (usr: any) => {
    setAccessEditModalStep(0);
    setEditingAccessUser(usr);
    setEditFormName(usr.name);
    setEditFormEmail(usr.email || '');
    const assignedRole = usr.roles[0] || 'Auditor';
    const matchedRole = roleDefinitions.find((role) => role.name.toLowerCase() === assignedRole.toLowerCase());
    setEditFormRole(matchedRole ? matchedRole.name : assignedRole);
    setEditFormScope(usr.scope || 'Assigned engagements');
    setEditFormStatus(usr.status || 'Active');
    setEditFormEmpNo((usr as any).employeeNumber || '');
    setEditFormMfa(Boolean((usr as any).mfaEnabled));
    setEditFormPrivileged(Boolean((usr as any).isPrivileged));
  };

  const handleSaveEditAccess = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccessUser) return;

    const targetId = editingAccessUser.id;
    const accessRole = normalizeRole(editFormRole);
    const canApproveHead = accessRole === 'Chief Audit Executive' || accessRole === 'System administrator';
    const canApproveIndependent = ['Audit Division Head', 'Audit Supervisor', 'Independent Reviewer'].includes(accessRole);
    const canApproveCAE = accessRole === 'Chief Audit Executive';
    const updatedEmail = editFormEmail.trim() || editingAccessUser.email;
    const updatedName = editFormName.trim() || editingAccessUser.name;
    const updatedScope = editFormScope.trim() || editingAccessUser.scope;
    const updatedEmpNo = editFormEmpNo.trim() || editingAccessUser.employeeNumber;
    const department = isAuditeeRole(editFormRole) ? (updatedScope || 'Business Unit') : 'Internal Audit';

    savedRegistryRef.current[targetId] = { email: updatedEmail, scope: updatedScope };
    savedRegistryRef.current[updatedName.toLowerCase()] = { email: updatedEmail, scope: updatedScope };

    setAccessUsers((prev) => {
      const updated = prev.map((item) => {
        if (item.id !== targetId) return item;
        return {
          ...item,
          name: updatedName,
          email: updatedEmail,
          roles: [editFormRole],
          title: `${editFormRole} · ${department}`,
          scope: updatedScope,
          status: editFormStatus,
          employeeNumber: updatedEmpNo,
          mfaEnabled: editFormMfa,
          isPrivileged: editFormPrivileged,
          lastModified: new Date().toISOString().slice(0, 10),
        } as any;
      });
      saveMasterData('access_users_registry', updated);
      return updated;
    });

    if (onUpdateUserProfile) {
      onUpdateUserProfile({
        id: targetId,
        name: updatedName,
        email: updatedEmail,
        roleTitle: `${editFormRole} (${department})`,
        fullLabel: `${updatedName} – ${editFormRole}`,
        headerSubtitle: editFormRole,
        department,
        canApproveHead,
        canApproveIndependent,
        canApproveCAE,
        accountStatus: editFormStatus === 'Active' ? 'Active' : 'Inactive',
        employeeNumber: updatedEmpNo,
        lastLoginDate: (editingAccessUser as any).lastLoginDate !== '—' ? (editingAccessUser as any).lastLoginDate : undefined,
        accountModifiedAt: new Date().toISOString(),
        mfaEnabled: editFormMfa,
        isPrivileged: editFormPrivileged,
      });
    }

    void createOrSyncSystemUser({
      id: targetId,
      username: deriveUsername(updatedEmail, updatedName),
      fullName: updatedName,
      email: updatedEmail,
      role: editFormRole,
      isActive: editFormStatus === 'Active',
    });

    notifyAccess('success', `Access rights and unified account updated for "${updatedName}" (${editFormRole}).`);
    setEditingAccessUser(null);
  };

  // ── Handlers: Role Permissions Matrix ──────────────────────────────────────
  const handleMatrixPermissionToggle = (rowIdx: number, role: AppRoleDefinition, enabled: boolean) => {
    const targetRow = matrixRows[rowIdx];
    const isAdminAccessLock =
      !enabled &&
      normalizeRole(role.name) === 'System administrator' &&
      targetRow?.capability.toLowerCase().includes('user accounts & role assignments');
    if (isAdminAccessLock) {
      notifyAccess(
        'error',
        'System administrator access to User Accounts & Role Assignments cannot be disabled to prevent administrative lockout.'
      );
      return;
    }

    if (!isEditingMatrix) {
      setMatrixRowsBeforeEdit(
        matrixRows.map((row) => ({
          ...row,
          rolePermissions: row.rolePermissions ? { ...row.rolePermissions } : undefined,
          rolePermissionDefaults: row.rolePermissionDefaults ? { ...row.rolePermissionDefaults } : undefined,
        }))
      );
      setIsEditingMatrix(true);
    }

    setMatrixRows((prev) => prev.map((row, index) => {
      if (index !== rowIdx) return row;
      const currentValue = getMatrixValue(row, role);
      const defaults = { ...row.rolePermissionDefaults };
      if (enabled) {
        const restoredValue = defaults[role.name] || getDefaultMatrixPermission(row, role);
        delete defaults[role.name];
        return {
          ...row,
          rolePermissions: { ...row.rolePermissions, [role.name]: restoredValue },
          rolePermissionDefaults: defaults,
        };
      }

      if (currentValue !== '—') defaults[role.name] = currentValue;
      return {
        ...row,
        rolePermissions: { ...row.rolePermissions, [role.name]: '—' },
        rolePermissionDefaults: defaults,
      };
    }));
  };

  const handleMatrixPermissionValueChange = (rowIdx: number, role: AppRoleDefinition, value: string) => {
    setMatrixRows((prev) => prev.map((row, index) => {
      if (index !== rowIdx) return row;
      return {
        ...row,
        rolePermissions: {
          ...row.rolePermissions,
          [role.name]: value,
        },
      };
    }));
  };

  const handleRenameMatrixCapability = (rowIdx: number, nextCapability: string) => {
    setMatrixRows((prev) => prev.map((row, index) =>
      index === rowIdx ? { ...row, capability: nextCapability } : row
    ));
  };

  const handleRemoveMatrixRow = (rowIdx: number) => {
    setMatrixRows((prev) => prev.filter((_, index) => index !== rowIdx));
  };

  const handleSaveMatrix = () => {
    const cleaned = matrixRows
      .map((row) => ({ ...row, capability: row.capability.trim() }))
      .filter((row) => row.capability.length > 0);
    setMatrixRows(cleaned);
    saveMasterData('role_permissions_matrix', cleaned);
    onRolePermissionMatrixChange?.(cleaned);
    setIsEditingMatrix(false);
    setMatrixRowsBeforeEdit(null);
    notifyAccess('success', 'Role permission matrix successfully saved and updated in system configuration.');
  };

  const handleCancelMatrixEdit = () => {
    if (matrixRowsBeforeEdit) setMatrixRows(matrixRowsBeforeEdit);
    setMatrixRowsBeforeEdit(null);
    setIsEditingMatrix(false);
  };

  const persistRoleDefinitions = (updated: AppRoleDefinition[]) => {
    setRoleDefinitions(updated);
    setCustomRolesState(updated.filter((r) => r.custom));
    saveMasterData('app_roles', updated);
    try {
      localStorage.setItem('ams_master_app_roles', JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const handleAddRole = () => {
    const name = newRoleName.trim();
    if (!name || roleDefinitions.some((role) => role.name.toLowerCase() === name.toLowerCase())) {
      notifyAccess('error', 'Enter a unique role name before adding it.');
      return;
    }
    const newDef: AppRoleDefinition = { name, custom: true };
    const updatedRoles = [...roleDefinitions, newDef];
    persistRoleDefinitions(updatedRoles);

    const updatedMatrix = matrixRows.map((row) => ({
      ...row,
      rolePermissions: {
        ...row.rolePermissions,
        [name]: getMatrixValue(row, newDef),
      },
    }));
    setMatrixRows(updatedMatrix);
    saveMasterData('role_permissions_matrix', updatedMatrix);
    onRolePermissionMatrixChange?.(updatedMatrix);

    setNewRoleName('');
    notifyAccess('success', `Role "${name}" added. Configure its access levels directly in the Role Permission Matrix below.`);
  };

  const handleRenameRole = (oldName: string, rawNextName: string) => {
    const nextName = rawNextName.trim();
    if (!nextName || nextName === oldName) {
      setEditingRoleName(null);
      return;
    }
    if (roleDefinitions.some((role) => role.name !== oldName && role.name.toLowerCase() === nextName.toLowerCase())) {
      notifyAccess('error', `A role named "${nextName}" already exists.`);
      return;
    }

    const updatedRoles = roleDefinitions.map((role) =>
      role.name === oldName ? { ...role, name: nextName } : role
    );
    persistRoleDefinitions(updatedRoles);

    const updatedMatrix = matrixRows.map((row) => {
      const nextPerms = { ...row.rolePermissions };
      const existingVal = getMatrixValue(row, roleDefinitions.find((r) => r.name === oldName) ?? { name: oldName });
      delete nextPerms[oldName];
      nextPerms[nextName] = existingVal;
      const nextDefaults = row.rolePermissionDefaults ? { ...row.rolePermissionDefaults } : undefined;
      if (nextDefaults && oldName in nextDefaults) {
        nextDefaults[nextName] = nextDefaults[oldName];
        delete nextDefaults[oldName];
      }
      return {
        ...row,
        rolePermissions: nextPerms,
        ...(nextDefaults ? { rolePermissionDefaults: nextDefaults } : {}),
      };
    });
    setMatrixRows(updatedMatrix);
    saveMasterData('role_permissions_matrix', updatedMatrix);
    onRolePermissionMatrixChange?.(updatedMatrix);

    // Cascade role rename to any users holding the old role name (both user_profiles and system_users)
    const affectedUsers = accessUsers.filter((u) => u.roles.includes(oldName));
    if (affectedUsers.length > 0) {
      const updatedUsers = accessUsers.map((u) =>
        u.roles.includes(oldName)
          ? { ...u, roles: u.roles.map((r) => (r === oldName ? nextName : r)) }
          : u
      );
      setAccessUsers(updatedUsers);
      saveMasterData('access_users_registry', updatedUsers);
      affectedUsers.forEach((usr) => {
        const matchedProfile = userProfiles.find((p) => p.id === usr.id);
        if (matchedProfile && onUpdateUserProfile) {
          onUpdateUserProfile({
            ...matchedProfile,
            headerSubtitle: nextName,
            roleTitle: `${nextName} (${matchedProfile.department || 'Internal Audit'})`,
            fullLabel: `${matchedProfile.name} – ${nextName}`,
          });
        }
        void createOrSyncSystemUser({
          id: usr.id,
          username: deriveUsername(usr.email || '', usr.name),
          fullName: usr.name,
          email: usr.email || '',
          role: nextName,
          isActive: usr.status === 'Active',
        });
      });
    }

    setEditingRoleName(null);
    notifyAccess('success', `Role renamed from "${oldName}" to "${nextName}".`);
  };

  const handleRemoveRole = (role: AppRoleDefinition) => {
    if (roleDefinitions.length <= 1) {
      notifyAccess('error', 'At least one role must remain configured.');
      return;
    }
    const adminRolesLeft = roleDefinitions.filter(
      (item) => item.name !== role.name && isSystemAdminRole(item.name)
    );
    if (isSystemAdminRole(role.name) && adminRolesLeft.length === 0) {
      notifyAccess('error', 'At least one System administrator role must remain.');
      return;
    }
    if (accessUsers.some((user) => user.roles.includes(role.name))) {
      notifyAccess('error', `Reassign users from "${role.name}" before removing this role.`);
      return;
    }
    const updated = roleDefinitions.filter((item) => item.name !== role.name);
    persistRoleDefinitions(updated);
    const updatedMatrix = matrixRows.map((row) => {
      if (!row.rolePermissions || !(role.name in row.rolePermissions)) return row;
      const nextPerms = { ...row.rolePermissions };
      delete nextPerms[role.name];
      return { ...row, rolePermissions: nextPerms };
    });
    setMatrixRows(updatedMatrix);
    saveMasterData('role_permissions_matrix', updatedMatrix);
    onRolePermissionMatrixChange?.(updatedMatrix);
    notifyAccess('success', `Role "${role.name}" removed.`);
  };

  const handleResetRoles = () => {
    const profileRoleNames: string[] = [];
    const seen = new Set<string>();
    userProfiles.forEach((p) => {
      const raw = resolveAuditRoleLabel(p.headerSubtitle, p.roleTitle);
      raw.split(',').map((part) => normalizeLegacyRoleLabel(part)).filter(Boolean).forEach((name) => {
        if (!seen.has(name.toLowerCase())) {
          seen.add(name.toLowerCase());
          profileRoleNames.push(name);
        }
      });
    });
    const next = mergeWithDefaultRoles(profileRoleNames, []);
    setCustomRolesState([]);
    persistRoleDefinitions(next);
    notifyAccess('success', 'Restored all 11 built-in system roles and synced active user profile roles.');
  };

  const handleResetMatrix = () => {
    setMatrixRows(DEFAULT_ROLE_PERMISSIONS_MATRIX);
    saveMasterData('role_permissions_matrix', DEFAULT_ROLE_PERMISSIONS_MATRIX);
    onRolePermissionMatrixChange?.(DEFAULT_ROLE_PERMISSIONS_MATRIX);
    setIsEditingMatrix(false);
    setMatrixRowsBeforeEdit(null);
    notifyAccess('success', 'Role permission matrix reset to baseline standards.');
  };

  const handleAddMatrixRow = () => {
    if (!newMatrixCapability.trim()) return;
    const newRow: MatrixRow = {
      capability: newMatrixCapability.trim(),
      sysAdmin: 'Full',
      cae: 'Approve',
      divHead: 'Review',
      supervising: 'Review',
      inCharge: 'Lead',
      assisting: 'Perform',
      auditee: 'View',
      rolePermissions: Object.fromEntries(
        roleDefinitions.map((role) => [role.name, getMatrixValue({
          capability: newMatrixCapability.trim(),
          sysAdmin: 'Full',
          cae: 'Approve',
          divHead: 'Review',
          supervising: 'Review',
          inCharge: 'Lead',
          assisting: 'Perform',
          auditee: 'View',
        }, role)])
      ),
    };
    const updated = [...matrixRows, newRow];
    setMatrixRows(updated);
    setNewMatrixCapability('');
    notifyAccess('success', `Added new capability "${newMatrixCapability.trim()}" to matrix.`);
  };

  // ── Handlers: Auditors List ────────────────────────────────────────────────
  const handleOpenAddAuditor = () => {
    setAuditorFormError(null);
    setAuditorModalStep(0);
    setEditingAuditorEmail(null);
    setAuditorFormName('');
    setAuditorFormRole('Assisting Auditor');
    setAuditorFormEmail('');
    setAuditorFormSkills('Operations, Financial, Compliance');
    setAuditorFormIsActive(true);
    setShowAuditorModal(true);
  };

  const handleOpenEditAuditor = (aud: AuditorRecord) => {
    setAuditorFormError(null);
    setAuditorModalStep(0);
    setEditingAuditorEmail(aud.email);
    setAuditorFormName(aud.name);
    setAuditorFormRole(aud.role);
    setAuditorFormEmail(aud.email);
    setAuditorFormSkills(aud.skills);
    setAuditorFormIsActive(aud.isActive ?? true);
    setShowAuditorModal(true);
  };

  const validateAuditorStep = (step: number): boolean => {
    if (step === 0) {
      const trimmedName = auditorFormName.trim();
      const trimmedEmail = auditorFormEmail.trim();
      if (!trimmedName || !auditorFormRole.trim() || !trimmedEmail) {
        setAuditorFormError('Auditor Name, Role / Position, and Email Address are required.');
        return false;
      }
      const editingEmailLower = editingAuditorEmail?.trim().toLowerCase() ?? null;
      const duplicateEmail = auditorsList.find(
        (a) =>
          a.email.trim().toLowerCase() === trimmedEmail.toLowerCase() &&
          a.email.trim().toLowerCase() !== editingEmailLower
      );
      if (duplicateEmail) {
        setAuditorFormError(
          `Possible duplicate auditor: email "${trimmedEmail}" is already assigned to ${duplicateEmail.name}.`
        );
        return false;
      }
      const duplicateName = auditorsList.find(
        (a) =>
          a.name.trim().toLowerCase() === trimmedName.toLowerCase() &&
          a.email.trim().toLowerCase() !== editingEmailLower
      );
      if (duplicateName) {
        setAuditorFormError(
          `Possible duplicate auditor: "${trimmedName}" is already registered (${duplicateName.email}).`
        );
        return false;
      }
    }
    setAuditorFormError(null);
    return true;
  };

  const handleSaveAuditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateAuditorStep(0)) {
      setAuditorModalStep(0);
      return;
    }
    setAuditorFormError(null);
    const trimmedName = auditorFormName.trim();
    const trimmedEmail = auditorFormEmail.trim();

    const item: AuditorRecord = {
      name: trimmedName,
      role: auditorFormRole.trim() || 'Assisting Auditor',
      email: trimmedEmail,
      skills: auditorFormSkills.trim() || 'General Audit',
      isActive: auditorFormIsActive,
    };

    let updated: AuditorRecord[];
    if (editingAuditorEmail) {
      updated = auditorsList.map((a) => (a.email === editingAuditorEmail ? item : a));
    } else {
      updated = [...auditorsList, item];
    }
    setAuditorsList(updated);
    saveMasterData('auditors', updated);
    setShowAuditorModal(false);
    notifyMasterData('success', `Auditor "${item.name}" saved.`);
  };

  const handleToggleAuditorStatus = (email: string) => {
    const updated = auditorsList.map((a) =>
      a.email === email ? { ...a, isActive: !(a.isActive ?? true) } : a
    );
    setAuditorsList(updated);
    saveMasterData('auditors', updated);
    const target = updated.find((a) => a.email === email);
    if (target) {
      notifyMasterData(
        'success',
        `Auditor "${target.name}" marked as ${target.isActive === false ? 'Inactive' : 'Active'}.`
      );
    }
  };

  const handleRemoveAuditor = (aud: AuditorRecord) => {
    const reason = getAuditorInUseReason(aud);
    if (reason) {
      notifyMasterData('error', `Cannot remove "${aud.name}": ${reason}. Use the deactivate tick button instead.`);
      return;
    }
    const updated = auditorsList.filter((a) => a.email !== aud.email);
    setAuditorsList(updated);
    saveMasterData('auditors', updated);
    notifyMasterData('success', `Auditor "${aud.name}" removed.`);
  };

  // ── Handlers: Auditee Directory ────────────────────────────────────────────
  const handleOpenAddAuditee = () => {
    setAuditeeFormError(null);
    setAuditeeModalStep(0);
    setEditingAuditeeId(null);
    setEditingAuditeeUnit(null);
    setAuditeeFormUnit('');
    setAuditeeFormHead('');
    setAuditeeFormTitle('VP, Head of Unit');
    setAuditeeFormEmail('');
    setAuditeeFormReportsTo('');
    setAuditeeFormIsActive(true);
    setShowAuditeeModal(true);
  };

  const handleOpenEditAuditee = (dir: AuditeeUnitRecord) => {
    setAuditeeFormError(null);
    setAuditeeModalStep(0);
    setEditingAuditeeId(dir.id ?? null);
    setEditingAuditeeUnit(dir.unit);
    setAuditeeFormUnit(dir.unit);
    setAuditeeFormHead(dir.head);
    setAuditeeFormTitle(dir.title);
    setAuditeeFormEmail(dir.email);
    setAuditeeFormReportsTo(dir.reportsTo ?? '');
    setAuditeeFormIsActive(dir.isActive ?? true);
    setShowAuditeeModal(true);
  };

  const validateAuditeeStep = (step: number): boolean => {
    if (step === 0) {
      const trimmedUnit = auditeeFormUnit.trim();
      const trimmedHead = auditeeFormHead.trim();
      if (!trimmedUnit || !trimmedHead) {
        setAuditeeFormError('Department / Unit Name and Unit Head Full Name are required.');
        return false;
      }
      const duplicateUnit = auditeeDirectory.find(
        (d) =>
          d.id !== editingAuditeeId &&
          d.unit.trim().toLowerCase() === trimmedUnit.toLowerCase()
      );
      if (duplicateUnit) {
        setAuditeeFormError(
          `Possible duplicate record: "${trimmedUnit}" is already registered under ${duplicateUnit.head} (${duplicateUnit.email}).`
        );
        return false;
      }
    }
    setAuditeeFormError(null);
    return true;
  };

  const handleSaveAuditee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateAuditeeStep(0)) {
      setAuditeeModalStep(0);
      return;
    }
    setAuditeeFormError(null);
    const trimmedUnit = auditeeFormUnit.trim();
    const trimmedHead = auditeeFormHead.trim();

    const existing = editingAuditeeId
      ? auditeeDirectory.find((d) => d.id === editingAuditeeId)
      : undefined;
    const item: AuditeeUnitRecord = {
      id:
        existing?.id ||
        formatIdentifier('AD', nextIdentifierSequence(auditeeDirectory.map((d) => ({ id: d.id || '' })), 'AD')).toLowerCase(),
      unit: trimmedUnit,
      head: trimmedHead,
      title: auditeeFormTitle.trim() || 'Unit Head',
      email: auditeeFormEmail.trim() || 'auditee@citysavings.com.ph',
      reportsTo: auditeeFormReportsTo.trim(),
      isActive: auditeeFormIsActive,
    };

    let updated: AuditeeUnitRecord[];
    if (editingAuditeeId) {
      updated = auditeeDirectory.map((d) => (d.id === editingAuditeeId ? item : d));
    } else {
      updated = [...auditeeDirectory, item];
    }
    const normalized = normalizeAuditeeDirectory(updated);
    setAuditeeDirectory(normalized);
    saveMasterData('auditee_directory', normalized);
    let departments = configurableLists.departments;
    if (editingAuditeeUnit && editingAuditeeUnit !== item.unit) {
      departments = departments.filter((department) =>
        department !== editingAuditeeUnit ||
        normalized.some((directoryItem) => directoryItem.unit === editingAuditeeUnit)
      );
    }
    if (!departments.includes(item.unit)) {
      departments = [...departments, item.unit];
    }
    if (departments !== configurableLists.departments) {
      setConfigurableLists((prev) => ({ ...prev, departments }));
      saveMasterData('departments', departments);
    }
    setEditingAuditeeId(null);
    setEditingAuditeeUnit(null);
    setShowAuditeeModal(false);
    notifyMasterData('success', `Auditee unit "${item.unit}" saved.`);
  };

  const handleRemoveAuditee = (dir: AuditeeUnitRecord) => {
    const reason = getAuditeeInUseReason(dir);
    if (reason) {
      notifyMasterData('error', `Cannot remove "${dir.unit}": ${reason}. Use the deactivate tick button instead.`);
      return;
    }
    const updated = auditeeDirectory.filter((d) => d.id !== dir.id);
    setAuditeeDirectory(updated);
    saveMasterData('auditee_directory', updated);
    notifyMasterData('success', `Auditee unit "${dir.unit}" removed.`);
  };

  const handleToggleAuditeeStatus = (id: string) => {
    const updated = auditeeDirectory.map((dir) =>
      dir.id === id ? { ...dir, isActive: !(dir.isActive ?? true) } : dir
    );
    setAuditeeDirectory(updated);
    saveMasterData('auditee_directory', updated);
    const target = updated.find((d) => d.id === id);
    if (target) {
      notifyMasterData(
        'success',
        `"${target.unit}" (${target.head}) marked as ${target.isActive === false ? 'Inactive' : 'Active'}.`
      );
    }
  };

  const handleAddLookupValue = (key: ConfigurableListKey) => {
    const value = newLookupValues[key].trim();
    if (!value) return;
    if (configurableLists[key].some((item) => item.toLowerCase() === value.toLowerCase())) {
      notifyMasterData('error', `"${value}" already exists in this list.`);
      return;
    }
    const updated = [...configurableLists[key], value];
    setConfigurableLists((prev) => ({ ...prev, [key]: updated }));
    saveMasterData(key, updated);
    setNewLookupValues((prev) => ({ ...prev, [key]: '' }));
    notifyMasterData('success', `"${value}" added.`);
  };

  const handleStartEditLookupValue = (key: ConfigurableListKey, value: string) => {
    setEditingLookupItem({ key, value });
    setEditingLookupValue(value);
  };

  const handleSaveEditLookupValue = (key: ConfigurableListKey, oldVal: string) => {
    const trimmed = editingLookupValue.trim();
    if (!trimmed || trimmed === oldVal) {
      setEditingLookupItem(null);
      return;
    }
    if (
      configurableLists[key].some(
        (item) => item !== oldVal && item.toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      notifyMasterData('error', `"${trimmed}" already exists in this list.`);
      return;
    }
    const updated = configurableLists[key].map((item) => (item === oldVal ? trimmed : item));
    setConfigurableLists((prev) => ({ ...prev, [key]: updated }));
    saveMasterData(key, updated);
    if (isMasterItemInactive(key, oldVal)) {
      const nextInactive = {
        ...inactiveMasterItems,
        [key]: (inactiveMasterItems[key] || []).map((item) =>
          item.trim().toLowerCase() === oldVal.trim().toLowerCase() ? trimmed : item
        ),
      };
      setInactiveMasterItems(nextInactive);
      saveMasterData('master_inactive_items', nextInactive);
    }
    setEditingLookupItem(null);
    notifyMasterData('success', `Updated "${oldVal}" to "${trimmed}".`);
  };

  const handleRemoveLookupValue = (key: ConfigurableListKey, value: string) => {
    const reason = getMasterItemInUseReason(key, value);
    if (reason) {
      notifyMasterData('error', `Cannot remove "${value}": ${reason}. Use the deactivate tick button instead.`);
      return;
    }
    const updated = configurableLists[key].filter((item) => item !== value);
    setConfigurableLists((prev) => ({ ...prev, [key]: updated }));
    saveMasterData(key, updated);
    if (isMasterItemInactive(key, value)) {
      const nextInactive = {
        ...inactiveMasterItems,
        [key]: (inactiveMasterItems[key] || []).filter(
          (i) => i.trim().toLowerCase() !== value.trim().toLowerCase()
        ),
      };
      setInactiveMasterItems(nextInactive);
      saveMasterData('master_inactive_items', nextInactive);
    }
    notifyMasterData('success', `"${value}" removed.`);
  };

  // ── Handlers: Setup Checklist ──────────────────────────────────────────────
  const handleCycleStatus = (id: string) => {
    setSetupItems((prev) => {
      const updated = prev.map((item) => {
        if (item.id !== id) return item;
        const nextStatus: 'Done' | 'In progress' | 'To do' =
          item.status === 'Done'
            ? 'To do'
            : item.status === 'To do'
            ? 'In progress'
            : 'Done';
        return { ...item, status: nextStatus };
      });
      saveMasterData('setup_checklist', updated);
      return updated;
    });
  };

  const handleMarkAllDone = () => {
    setSetupItems((prev) => {
      const updated = prev.map((item) => ({ ...item, status: 'Done' as const }));
      saveMasterData('setup_checklist', updated);
      return updated;
    });
  };

  const handleResetChecklist = () => {
    setSetupItems((prev) => {
      const updated = prev.map((item) => ({ ...item, status: 'To do' as const }));
      saveMasterData('setup_checklist', updated);
      return updated;
    });
  };

  const handleSaveNote = (id: string) => {
    setSetupItems((prev) => {
      const updated = prev.map((item) => (item.id === id ? { ...item, note: draftNote.trim() } : item));
      saveMasterData('setup_checklist', updated);
      return updated;
    });
    setEditingNoteId(null);
    setDraftNote('');
  };

  // ── Derived counts for Access Tab ──────────────────────────────────────────
  const activeCount = accessUsers.filter((u) => u.status === 'Active').length;
  const suspendedCount = accessUsers.filter((u) => u.status === 'Suspended').length;
  const lockedCount = accessUsers.filter((u) => (u as any).isLocked).length;
  const iaStaffCount = accessUsers.filter((u) => !u.roles.some(isAuditeeRole)).length;
  const auditeeCount = accessUsers.filter((u) => u.roles.some(isAuditeeRole)).length;
  const privilegedCount = accessUsers.filter(
    (u) => u.roles.includes('System administrator') || u.roles.includes('Chief Audit Executive')
  ).length;

  const matchesAccessUserFilters = (user: (typeof accessUsers)[number]) => {
    if (userSearchQuery.trim()) {
      const query = userSearchQuery.toLowerCase();
      const matches =
        user.name.toLowerCase().includes(query) ||
        user.email.toLowerCase().includes(query) ||
        ((user as any).employeeNumber && (user as any).employeeNumber.toLowerCase().includes(query)) ||
        (user.scope && user.scope.toLowerCase().includes(query)) ||
        user.roles.some((role: string) => role.toLowerCase().includes(query));
      if (!matches) return false;
    }
    if (userTypeFilter !== 'All types') {
      const isAuditee = user.roles.some(isAuditeeRole);
      if ((userTypeFilter === 'Auditee') !== isAuditee) return false;
    }
    if (
      userRoleFilter !== 'All roles' &&
      !user.roles.includes(userRoleFilter)
    ) return false;
    if (userStatusFilter === 'Active' && user.status !== 'Active') return false;
    if (userStatusFilter === 'Suspended' && user.status !== 'Suspended') return false;
    if (userStatusFilter === 'Locked' && !(user as any).isLocked) return false;
    if (userStatusFilter === 'Privileged' && !(user as any).isPrivileged) return false;
    if (userStatusFilter === 'MFA' && !(user as any).mfaEnabled) return false;
    return true;
  };

  const handleExportAccessList = () => {
    const rows: AccessListRow[] = accessUsers.map((u) => ({
      username: u.email.split('@')[0],
      fullName: u.name,
      email: u.email,
      employeeNumber: (u as any).employeeNumber || '—',
      roles: u.roles,
      scope: u.scope,
      accountStatus: u.status,
      dateGranted: (u as any).dateGranted || '2026-01-15',
      lastModified: (u as any).lastModified || '2026-01-15',
      lastLogin: (u as any).lastLoginDate || '—',
    }));
    const csv = exportAccessListCsv(rows);
    downloadCsv(csv, `UAM_AccessList_${new Date().toISOString().slice(0, 10)}.csv`);
    notifyAccess('success', 'LAC-3: User access list exported as CSV for UAM review.');
  };

  const handleSimulateLogin = () => {
    setLoginSimError('');
    setLoginSimSuccess('');
    if (!loginSimUser.trim() || !loginSimPw.trim()) {
      setLoginSimError(genericAuthError());
      return;
    }
    const found = accessUsers.find(
      (u) => u.email.split('@')[0].toLowerCase() === loginSimUser.trim().toLowerCase()
    );
    if (!found) {
      setLoginSimError(genericAuthError());
      return;
    }
    if ((found as any).isLocked) {
      setLoginSimError(
        'Your account has been locked due to multiple failed login attempts. Please contact your system administrator to unlock.'
      );
      return;
    }
    if (loginSimPw !== 'CorrectPw!1') {
      const { newCount, shouldLock } = processFailedLogin((found as any).failedLoginCount || 0);
      setAccessUsers((prev) =>
        prev.map((u) =>
          u.id === found.id
            ? { ...u, failedLoginCount: newCount, isLocked: shouldLock } as any
            : u
        )
      );
      if (shouldLock) {
        setLoginSimError(
          `IA-8/IA-9: Account "${found.name}" has been locked after ${newCount} consecutive failed attempts. Administrator intervention required to unlock. — ${genericAuthError()}`
        );
      } else {
        setLoginSimError(`${genericAuthError()} (Attempt ${newCount} of 3)`);
      }
      return;
    }
    setAccessUsers((prev) =>
      prev.map((u) =>
        u.id === found.id
          ? { ...u, failedLoginCount: 0, isLocked: false, lastLoginDate: new Date().toISOString() } as any
          : u
      )
    );
    setLoginSimSuccess(`IA-1/SM-4: Login successful. Session token issued. Previous sessions revoked. Welcome, ${found.name}.`);
  };

  const handleAdminUnlock = async (userId: string, userName: string) => {
    const reset = unlockAccount();
    const target = accessUsers.find((u) => u.id === userId);
    setAccessUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, ...reset } as any : u))
    );
    await adminUnlockUser(loadSession(), userId, { email: target?.email, fullName: userName });
    notifyAccess('success', `IA-9: Account "${userName}" has been unlocked by the administrator. Failed login counter reset.`);
  };

  const handleGenerateTempPw = async (userId: string) => {
    const tmp = generateTemporaryPassword();
    const target = accessUsers.find((u) => u.id === userId);
    setGeneratedTempPw(tmp);
    setResetTargetId(userId);
    setShowTempPw(false);
    setAccessUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, requiresPasswordChange: true, isLocked: false } as any : u))
    );
    const result = await adminResetPassword(loadSession(), userId, tmp, {
      email: target?.email,
      fullName: target?.name,
      role: target?.roles?.[0] || 'Auditor',
    });
    if (!result.success) {
      notifyAccess('error', result.error ?? 'Could not save temporary password.');
    }
  };

  const validateAddUserStep = (step: number): boolean => {
    setNewUserNameError('');
    setNewUserFormError('');
    if (step === 0) {
      if (!newUserName.trim() || !newUserEmail.trim()) {
        const err = 'Full name and email address are required.';
        setNewUserFormError(err);
        return false;
      }
      const existingUsernames = accessUsers.map((u) => u.email.split('@')[0]);
      const candidateUsername = deriveUsername(newUserEmail, newUserName);
      if (isUsernameTaken(candidateUsername, existingUsernames)) {
        const err = `IA-2: Username "${candidateUsername}" already exists. Each user must have a unique username/ID.`;
        setNewUserNameError(err);
        setNewUserFormError(err);
        return false;
      }
    } else if (step === 1) {
      const newUserAccessRole = normalizeRole(newUserRole);
      if (newUserPassword) {
        const isPrivileged = isSystemAdminRole(newUserRole) || newUserAccessRole === 'System administrator';
        const { valid, violations } = validatePasswordStrength(newUserPassword, isPrivileged);
        if (!valid) {
          const hint = !/[^a-zA-Z0-9]/.test(newUserPassword)
            ? ` (Tip: add a special symbol like "!" or "@" to your password, e.g. ${newUserPassword}!)`
            : '';
          const errMsg = `Password does not meet BSP/BSSC policy: ${violations[0]}${hint}`;
          setNewUserFormError(errMsg);
          return false;
        }
      }
    }
    return true;
  };

  const handleAddUser = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!validateAddUserStep(0)) {
      setAddUserModalStep(0);
      return;
    }
    if (!validateAddUserStep(1)) {
      setAddUserModalStep(1);
      notifyAccess('error', newUserFormError || 'Password does not meet policy requirements.');
      return;
    }
    const candidateUsername = deriveUsername(newUserEmail, newUserName);
    const newUserAccessRole = normalizeRole(newUserRole);
    const issuedPassword = newUserPassword.trim() || generateTemporaryPassword();
    const newAcc = {
      id: `acc-${Date.now()}`,
      name: newUserName.trim(),
      title: `${newUserRole} · Internal Audit`,
      email: newUserEmail.trim().toLowerCase(),
      roles: [newUserRole],
      scope: newUserScope.trim() || 'Assigned engagements',
      status: 'Active',
      employeeNumber: newUserEmployeeNo.trim() || `EMP-${Date.now().toString().slice(-4)}`,
      dateGranted: new Date().toISOString().slice(0, 10),
      lastModified: new Date().toISOString().slice(0, 10),
      lastLoginDate: '—',
      failedLoginCount: 0,
      isLocked: false,
      requiresPasswordChange: true,
      passwordLastChanged: null,
      mfaEnabled: false,
      isPrivileged: isSystemAdminRole(newUserRole) || newUserAccessRole === 'System administrator',
    };
    setAccessUsers((prev) => {
      const updated = [...prev, newAcc as any];
      saveMasterData('access_users_registry', updated);
      return updated;
    });
    const canApproveHead = newUserAccessRole === 'Chief Audit Executive' || newUserAccessRole === 'System administrator';
    const canApproveIndependent = ['Audit Division Head', 'Audit Supervisor', 'Independent Reviewer'].includes(newUserAccessRole);
    const canApproveCAE = newUserAccessRole === 'Chief Audit Executive';

    if (onAddUserProfile) {
      onAddUserProfile({
        id: newAcc.id,
        name: newAcc.name,
        email: newAcc.email,
        roleTitle: `${newUserRole} (Internal Audit)`,
        fullLabel: `${newAcc.name} – ${newUserRole}`,
        headerSubtitle: newUserRole,
        department: 'Internal Audit',
        canApproveHead,
        canApproveIndependent,
        canApproveCAE,
        employeeNumber: newAcc.employeeNumber,
        accountStatus: 'Active',
        failedLoginCount: 0,
        isLocked: false,
        requiresPasswordChange: true,
        mfaEnabled: false,
        isPrivileged: newAcc.isPrivileged,
      });
    }

    await createOrSyncSystemUser({
      id: newAcc.id,
      username: candidateUsername,
      fullName: newAcc.name,
      email: newAcc.email,
      role: newUserRole,
      password: issuedPassword,
    });

    if (!newUserPassword.trim()) {
      setGeneratedTempPw(issuedPassword);
      setResetTargetId(newAcc.id);
      setShowTempPw(false);
    }

    notifyAccess('success', `IA-1/PM-3: User "${newUserName.trim()}" created with role "${newUserRole}". Login enabled with initial password.`);
    setNewUserName(''); setNewUserEmail(''); setNewUserEmployeeNo('');
    setNewUserRole(roleDefinitions[0]?.name || 'Auditor'); setNewUserScope(''); setNewUserPassword('');
    setNewUserFormError('');
    setShowAddUserForm(false);
  };

  const getConnectedRoleDefaults = (roleName: string) => {
    const norm = normalizeRole(roleName);
    const isPriv = isSystemAdminRole(roleName) || norm === 'System administrator';
    const isAuditee = isAuditeeRole(roleName);
    const scope = isPriv || norm === 'Chief Audit Executive'
      ? 'Full access'
      : norm === 'Audit Committee Member' || norm === 'Executive Viewer'
      ? 'Board & executive oversight (read-only)'
      : isAuditee
      ? 'Assigned business unit remediation'
      : 'Assigned engagements';
    return { norm, isPriv, isAuditee, scope };
  };

  const GENERIC_DEFAULT_SCOPES = new Set([
    '',
    'full access',
    'assigned engagements',
    'assigned business unit remediation',
    'board & executive oversight (read-only)',
    'internal audit operations',
    'business unit operations',
  ]);

  const handleUpdateUserRole = (userId: string, newRole: string) => {
    const { norm: accessRole, isPriv, isAuditee, scope: defaultScope } = getConnectedRoleDefaults(newRole);
    const targetUser = accessUsers.find((u) => u.id === userId);
    const currentScope = (targetUser?.scope || '').trim();
    const resolvedScope = GENERIC_DEFAULT_SCOPES.has(currentScope.toLowerCase()) ? defaultScope : currentScope;
    const department = isAuditee
      ? (resolvedScope || 'Business Unit')
      : 'Internal Audit';
    const isPrivileged = isPriv;
    const updatedUsers = accessUsers.map((item) =>
      item.id === userId
        ? {
            ...item,
            roles: [newRole],
            title: `${newRole} · ${department}`,
            scope: resolvedScope,
            isPrivileged,
            lastModified: new Date().toISOString().slice(0, 10),
          }
        : item
    );
    setAccessUsers(updatedUsers);

    if (onUpdateUserProfile && targetUser) {
      const canApproveHead = accessRole === 'Chief Audit Executive' || accessRole === 'System administrator';
      const canApproveIndependent = ['Audit Division Head', 'Audit Supervisor', 'Independent Reviewer'].includes(accessRole);
      const canApproveCAE = accessRole === 'Chief Audit Executive';

      onUpdateUserProfile({
        id: userId,
        name: targetUser.name,
        email: targetUser.email,
        roleTitle: `${newRole} (${department})`,
        fullLabel: `${targetUser.name} – ${newRole}`,
        headerSubtitle: newRole,
        department,
        canApproveHead,
        canApproveIndependent,
        canApproveCAE,
        accountStatus: targetUser.status === 'Active' ? 'Active' : 'Inactive',
        employeeNumber: (targetUser as any).employeeNumber,
        lastLoginDate: (targetUser as any).lastLoginDate !== '—' ? (targetUser as any).lastLoginDate : undefined,
        accountModifiedAt: new Date().toISOString(),
        mfaEnabled: Boolean((targetUser as any).mfaEnabled),
        isPrivileged,
      });

      void createOrSyncSystemUser({
        id: userId,
        username: deriveUsername(targetUser.email || '', targetUser.name),
        fullName: targetUser.name,
        email: targetUser.email || '',
        role: newRole,
        isActive: targetUser.status === 'Active',
      });
    }
    saveMasterData('access_users_registry', updatedUsers);
    notifyAccess('success', `Role for "${targetUser?.name || 'User'}" updated to "${newRole}".`);
  };

  const getUserExpiryState = (u: any) => {
    return getPasswordExpiryState(u.passwordLastChanged || null, u.mfaEnabled || false);
  };


  // ═══════════════════════════════════════════════════════════════════════════
  // TAB: MASTER DATA
  // ═══════════════════════════════════════════════════════════════════════════
  if (tab === 'master-data') {
    const filteredAuditeeDirectory = auditeeDirectory.filter((dir) => {
      if (!auditeeSearch.trim()) return true;
      const q = auditeeSearch.trim().toLowerCase();
      const statusLabel = dir.isActive === false ? 'inactive' : 'active';
      return (
        dir.unit.toLowerCase().includes(q) ||
        dir.head.toLowerCase().includes(q) ||
        dir.title.toLowerCase().includes(q) ||
        dir.email.toLowerCase().includes(q) ||
        (dir.reportsTo || '').toLowerCase().includes(q) ||
        statusLabel.includes(q)
      );
    });

    return (
      <div className="space-y-4">
        {/* Clean Sub-Navigation for Master Data */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-slate-200/85 dark:border-purple-300/15 p-1.5 flex flex-wrap items-center gap-1 shadow-2xs">
          {([
            { id: 'classifications', label: 'Entity Types & Divisions' },
            { id: 'auditors', label: 'Auditors Directory' },
            { id: 'auditees', label: 'Auditee Directory' },
            { id: 'lists', label: 'Dropdown & Status Lists' },
          ] as const).map((item) => {
            const active = masterSubTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMasterSubTab(item.id)}
                className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#492785] text-white shadow-2xs'
                    : 'text-slate-600 dark:text-purple-200/80 hover:text-slate-900 hover:bg-purple-100/60 dark:hover:bg-white/12'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {masterDataNotice && (
          <div
            role="status"
            className={`px-4 py-2.5 rounded-lg border text-xs font-medium flex items-center justify-between ${
              masterDataNotice.type === 'error'
                ? 'bg-rose-50/90 dark:bg-rose-500/15 border-rose-200 text-rose-800 dark:text-rose-200'
                : 'bg-emerald-50/90 dark:bg-emerald-500/15 border-emerald-200 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            <span>{masterDataNotice.msg}</span>
            <button
              type="button"
              onClick={() => setMasterDataNotice(null)}
              className="ml-4 font-semibold opacity-70 hover:opacity-100 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {masterSubTab === 'classifications' && (
        /* Top 2-Column Grid: Entity types & Audit Division */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Left Card: Entity types */}
          <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
            <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Entity types
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
              Used to classify rows in the Audit Universe. Deactivate records in use to preserve history, or remove unused entries.
            </p>

            <div className="mt-4 divide-y divide-slate-200/70 dark:divide-purple-300/10">
              {entityTypes.map((et) => {
                const isEditing = editingEntityType === et;
                const inactive = isMasterItemInactive('entity_types', et);
                const inUseReason = getMasterItemInUseReason('entity_types', et);
                return (
                  <div
                    key={et}
                    className="py-2.5 flex items-center justify-between gap-2 text-[13px] text-slate-900 dark:text-purple-50"
                  >
                    {isEditing ? (
                      <div className="flex-1 flex items-center gap-2">
                        <input
                          type="text"
                          value={editingEntityValue}
                          onChange={(e) => setEditingEntityValue(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleSaveEditEntityType(et)}
                          className="flex-1 px-2.5 py-1 text-xs border border-[#492785] rounded bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-slate-900 dark:text-purple-50 focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEditEntityType(et)}
                          className="px-2.5 py-1 bg-[#492785] text-white rounded text-xs font-semibold hover:bg-[#3b1f6b] cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingEntityType(null)}
                          className="px-2 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 text-slate-600 dark:text-purple-200/80 rounded text-xs font-medium hover:bg-purple-50/70 dark:hover:bg-white/10 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`font-medium truncate ${inactive ? 'text-slate-400 dark:text-purple-300/55 line-through' : 'text-slate-900 dark:text-purple-50'}`}>
                            {et}
                          </span>
                          {inactive && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-100/55 dark:bg-white/[0.08] text-slate-500 dark:text-purple-300/75 text-[10px] font-semibold">
                              Inactive
                            </span>
                          )}
                          {inUseReason && (
                            <span
                              title={inUseReason}
                              className="px-1.5 py-0.5 rounded bg-amber-50/90 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-200 text-[10px] font-semibold"
                            >
                              In use
                            </span>
                          )}
                        </div>
                        <div className="inline-flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            aria-pressed={!inactive}
                            title={inactive ? 'Click to reactivate' : 'Click to deactivate while keeping history'}
                            onClick={() => toggleMasterItemActive('entity_types', et)}
                            className={`px-2 py-1 rounded text-xs font-semibold border cursor-pointer transition-colors ${
                              inactive
                                ? 'bg-purple-100/55 dark:bg-white/[0.08] text-slate-500 dark:text-purple-300/75 border-slate-300/90 dark:border-purple-300/25 hover:bg-slate-200'
                                : 'bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            {inactive ? '○ Inactive' : '✓ Active'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEditEntityType(et)}
                            className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-700 dark:text-purple-200 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-medium cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(inUseReason)}
                            title={inUseReason || `Remove ${et}`}
                            onClick={() => handleRemoveEntityType(et)}
                            className={`px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border rounded text-xs font-medium ${
                              inUseReason
                                ? 'border-slate-200/85 dark:border-purple-300/15 text-slate-400 dark:text-purple-300/55 opacity-50 cursor-not-allowed'
                                : 'hover:bg-rose-50 text-rose-700 dark:text-rose-300 border-rose-200 cursor-pointer'
                            }`}
                          >
                            Remove
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex items-center gap-2">
              <input
                type="text"
                value={newEntityType}
                onChange={(e) => setNewEntityType(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddEntityType()}
                placeholder="New entity type (e.g. Outsourced vendor)"
                className="flex-1 px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 placeholder:text-slate-400 focus:outline-none focus:border-[#492785]"
              />
              <button
                type="button"
                onClick={handleAddEntityType}
                className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer"
              >
                Add
              </button>
            </div>
          </div>

          {/* Right Card: Audit Division */}
          <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
            <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Audit Division
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
              Used on the Annual Plan, Audit Universe, and when matching auditors by division expertise.
            </p>

            <div className="mt-4 divide-y divide-slate-200/70 dark:divide-purple-300/10">
              {auditCategories.map((cat) => {
                const isEditing = editingCategory === cat;
                const inactive = isMasterItemInactive('audit_categories', cat);
                const inUseReason = getMasterItemInUseReason('audit_categories', cat);
                return (
                  <div
                    key={cat}
                    className="py-2.5 flex items-center justify-between gap-2 text-[13px] text-slate-900 dark:text-purple-50"
                  >
                    {isEditing ? (
                      <div className="flex-1 flex items-center gap-2">
                        <input
                          type="text"
                          value={editingCategoryValue}
                          onChange={(e) => setEditingCategoryValue(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleSaveEditCategory(cat)}
                          className="flex-1 px-2.5 py-1 text-xs border border-[#492785] rounded bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-slate-900 dark:text-purple-50 focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEditCategory(cat)}
                          className="px-2.5 py-1 bg-[#492785] text-white rounded text-xs font-semibold hover:bg-[#3b1f6b] cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCategory(null)}
                          className="px-2 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 text-slate-600 dark:text-purple-200/80 rounded text-xs font-medium hover:bg-purple-50/70 dark:hover:bg-white/10 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`font-medium truncate ${inactive ? 'text-slate-400 dark:text-purple-300/55 line-through' : 'text-slate-900 dark:text-purple-50'}`}>
                            {cat}
                          </span>
                          {inactive && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-100/55 dark:bg-white/[0.08] text-slate-500 dark:text-purple-300/75 text-[10px] font-semibold">
                              Inactive
                            </span>
                          )}
                          {inUseReason && (
                            <span
                              title={inUseReason}
                              className="px-1.5 py-0.5 rounded bg-amber-50/90 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-200 text-[10px] font-semibold"
                            >
                              In use
                            </span>
                          )}
                        </div>
                        <div className="inline-flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            aria-pressed={!inactive}
                            title={inactive ? 'Click to reactivate' : 'Click to deactivate while keeping history'}
                            onClick={() => toggleMasterItemActive('audit_categories', cat)}
                            className={`px-2 py-1 rounded text-xs font-semibold border cursor-pointer transition-colors ${
                              inactive
                                ? 'bg-purple-100/55 dark:bg-white/[0.08] text-slate-500 dark:text-purple-300/75 border-slate-300/90 dark:border-purple-300/25 hover:bg-slate-200'
                                : 'bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            {inactive ? '○ Inactive' : '✓ Active'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEditCategory(cat)}
                            className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-700 dark:text-purple-200 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-medium cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(inUseReason)}
                            title={inUseReason || `Remove ${cat}`}
                            onClick={() => handleRemoveAuditCategory(cat)}
                            className={`px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border rounded text-xs font-medium ${
                              inUseReason
                                ? 'border-slate-200/85 dark:border-purple-300/15 text-slate-400 dark:text-purple-300/55 opacity-50 cursor-not-allowed'
                                : 'hover:bg-rose-50 text-rose-700 dark:text-rose-300 border-rose-200 cursor-pointer'
                            }`}
                          >
                            Remove
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex items-center gap-2">
              <input
                type="text"
                value={newAuditCategory}
                onChange={(e) => setNewAuditCategory(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddAuditCategory()}
                placeholder="New audit division (e.g. ESG / sustainability)"
                className="flex-1 px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 placeholder:text-slate-400 focus:outline-none focus:border-[#492785]"
              />
              <button
                type="button"
                onClick={handleAddAuditCategory}
                className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer"
              >
                Add
              </button>
            </div>
          </div>
        </div>
        )}

        {masterSubTab === 'lists' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {CONFIGURABLE_LISTS.map(({ key, label, description }) => (
            <section key={key} className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-5">
              <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50">{label}</h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1 min-h-8">{description}</p>
              <ul className="mt-3 space-y-1.5 max-h-60 overflow-y-auto">
                {configurableLists[key].map((value, idx) => {
                  const isEditing =
                    editingLookupItem?.key === key && editingLookupItem?.value === value;
                  const inactive = isMasterItemInactive(key, value);
                  const inUseReason = getMasterItemInUseReason(key, value);
                  return (
                    <li
                      key={`${value}-${idx}`}
                      className="flex items-center justify-between gap-2 text-xs text-slate-800 dark:text-purple-100 border-b border-slate-200/60 dark:border-purple-300/10 py-1.5"
                    >
                      {isEditing ? (
                        <div className="flex-1 flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editingLookupValue}
                            onChange={(e) => setEditingLookupValue(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSaveEditLookupValue(key, value)}
                            className="flex-1 min-w-0 px-2 py-1 text-xs border border-[#492785] rounded bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-slate-900 dark:text-purple-50 focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditLookupValue(key, value)}
                            className="px-2 py-1 bg-[#492785] text-white rounded text-[11px] font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingLookupItem(null)}
                            className="px-2 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 text-slate-600 dark:text-purple-200/80 rounded text-[11px] font-medium cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className={`truncate ${inactive ? 'text-slate-400 dark:text-purple-300/55 line-through' : 'text-slate-800 dark:text-purple-100'}`}>
                              {value}
                            </span>
                            {inactive && (
                              <span className="px-1 py-0.5 rounded bg-purple-100/55 dark:bg-white/[0.08] text-slate-500 dark:text-purple-300/75 text-[10px] font-semibold shrink-0">
                                Inactive
                              </span>
                            )}
                            {inUseReason && (
                              <span
                                title={inUseReason}
                                className="px-1 py-0.5 rounded bg-amber-50/90 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-200 text-[10px] font-semibold shrink-0"
                              >
                                In use
                              </span>
                            )}
                          </div>
                          <div className="inline-flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-pressed={!inactive}
                              title={inactive ? 'Click to reactivate' : 'Click to deactivate while keeping history'}
                              onClick={() => toggleMasterItemActive(key, value)}
                              className={`px-1.5 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                                inactive
                                  ? 'bg-purple-100/55 dark:bg-white/[0.08] text-slate-500 dark:text-purple-300/75 border-slate-300/90 dark:border-purple-300/25 hover:bg-slate-200'
                                  : 'bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 hover:bg-emerald-100'
                              }`}
                            >
                              {inactive ? '○' : '✓'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEditLookupValue(key, value)}
                              className="px-1.5 py-0.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-700 dark:text-purple-200 border border-slate-300/90 dark:border-purple-300/25 rounded text-[11px] font-medium cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(inUseReason)}
                              title={inUseReason || `Remove ${value} from ${label}`}
                              onClick={() => handleRemoveLookupValue(key, value)}
                              className={`px-1.5 py-0.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border rounded text-[11px] font-medium ${
                                inUseReason
                                  ? 'border-slate-200/85 dark:border-purple-300/15 text-slate-400 dark:text-purple-300/55 opacity-50 cursor-not-allowed'
                                  : 'text-rose-700 dark:text-rose-300 hover:bg-rose-50 border-rose-200 cursor-pointer'
                              }`}
                              aria-label={`Remove ${value} from ${label}`}
                            >
                              Remove
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
                {configurableLists[key].length === 0 && (
                  <li className="text-xs text-slate-500 dark:text-purple-300/75 py-2">No values configured.</li>
                )}
              </ul>
              <form
                className="mt-3 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  handleAddLookupValue(key);
                }}
              >
                <input
                  type="text"
                  value={newLookupValues[key]}
                  onChange={(event) => setNewLookupValues((prev) => ({ ...prev, [key]: event.target.value }))}
                  placeholder={`Add ${label.toLowerCase()} value`}
                  className="min-w-0 flex-1 px-2.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100"
                />
                <button
                  type="submit"
                  className="px-3 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md"
                >
                  Add
                </button>
              </form>
            </section>
          ))}
        </div>
        )}

        {masterSubTab === 'auditors' && (
        <div className="space-y-4">
        {/* Auditors Card */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                Auditors
              </h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Internal Audit staff available as engagement leads, team members, and reviewers.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenAddAuditor}
              className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer"
            >
              + Add auditor
            </button>
          </div>

          {/* Search bar for auditors */}
          <div className="mt-4 flex items-center gap-2">
            <div className="relative flex-1 max-w-md">
              <input
                type="text"
                value={auditorSearch}
                onChange={(e) => setAuditorSearch(e.target.value)}
                placeholder="Search auditors by name, role, email, or specialisations..."
                className="w-full pl-8 pr-8 py-2 bg-white/55 dark:bg-white/[0.04] border border-slate-200/85 dark:border-purple-300/15 rounded-md text-xs text-slate-800 dark:text-purple-100 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#492785]"
              />
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-purple-300/55 text-xs">🔍</span>
              {auditorSearch && (
                <button
                  type="button"
                  onClick={() => setAuditorSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-purple-300/55 hover:text-slate-600 text-xs cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
            {auditorSearch && (
              <span className="text-xs text-slate-500 dark:text-purple-300/75">
                Found {auditorsList.filter((a) => {
                  const q = auditorSearch.toLowerCase();
                  return (
                    a.name.toLowerCase().includes(q) ||
                    a.role.toLowerCase().includes(q) ||
                    a.email.toLowerCase().includes(q) ||
                    a.skills.toLowerCase().includes(q)
                  );
                }).length} auditor(s)
              </span>
            )}
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                  <th className="py-2.5 pr-4">NAME</th>
                  <th className="py-2.5 px-4">ROLE</th>
                  <th className="py-2.5 px-4">EMAIL</th>
                  <th className="py-2.5 px-4">SPECIALISATIONS</th>
                  <th className="py-2.5 px-4">STATUS</th>
                  <th className="py-2.5 pl-4 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
                {auditorsList
                  .filter((aud) => {
                    if (!auditorSearch.trim()) return true;
                    const q = auditorSearch.toLowerCase();
                    return (
                      aud.name.toLowerCase().includes(q) ||
                      aud.role.toLowerCase().includes(q) ||
                      aud.email.toLowerCase().includes(q) ||
                      aud.skills.toLowerCase().includes(q)
                    );
                  })
                  .map((aud, idx) => {
                    const inactive = aud.isActive === false;
                    const inUseReason = getAuditorInUseReason(aud);
                    return (
                      <tr key={`${aud.email}-${idx}`} className={`hover:bg-slate-50/50 transition-colors ${inactive ? 'opacity-65' : ''}`}>
                        <td className="py-3 pr-4 font-bold text-slate-900 dark:text-purple-50">
                          <div className="flex items-center gap-1.5">
                            <span>{aud.name}</span>
                            {inUseReason && (
                              <span
                                title={inUseReason}
                                className="px-1.5 py-0.5 rounded bg-amber-50/90 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-200 text-[10px] font-semibold"
                              >
                                In use
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-purple-200">{aud.role}</td>
                        <td className="py-3 px-4 text-xs font-mono text-slate-600 dark:text-purple-200/80">{aud.email}</td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-purple-200/80">{aud.skills}</td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            inactive ? 'bg-purple-100/55 dark:bg-white/[0.08] text-slate-600 dark:text-purple-200/80' : 'bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          }`}>
                            {inactive ? 'Inactive' : 'Active'}
                          </span>
                        </td>
                        <td className="py-3 pl-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-pressed={!inactive}
                              title={inactive ? 'Click to reactivate' : 'Click to deactivate while keeping history'}
                              onClick={() => handleToggleAuditorStatus(aud.email)}
                              className={`px-2 py-1 rounded text-xs font-semibold border cursor-pointer ${
                                inactive
                                  ? 'bg-purple-100/55 dark:bg-white/[0.08] text-slate-600 dark:text-purple-200/80 border-slate-300/90 dark:border-purple-300/25 hover:bg-slate-200'
                                  : 'bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 hover:bg-emerald-100'
                              }`}
                            >
                              {inactive ? '○ Inactive' : '✓ Active'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEditAuditor(aud)}
                              className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-medium cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(inUseReason)}
                              title={inUseReason || `Remove ${aud.name}`}
                              onClick={() => handleRemoveAuditor(aud)}
                              className={`px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border rounded text-xs font-medium ${
                                inUseReason
                                  ? 'border-slate-200/85 dark:border-purple-300/15 text-slate-400 dark:text-purple-300/55 opacity-50 cursor-not-allowed'
                                  : 'hover:bg-rose-50 text-rose-700 dark:text-rose-300 border-rose-200 cursor-pointer'
                              }`}
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                {auditorsList.filter((aud) => {
                  if (!auditorSearch.trim()) return true;
                  const q = auditorSearch.toLowerCase();
                  return (
                    aud.name.toLowerCase().includes(q) ||
                    aud.role.toLowerCase().includes(q) ||
                    aud.email.toLowerCase().includes(q) ||
                    aud.skills.toLowerCase().includes(q)
                  );
                }).length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-slate-500 dark:text-purple-300/75">
                      {auditorSearch ? 'No auditors match your search query.' : 'No internal auditors registered.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        </div>
        )}

        {masterSubTab === 'auditees' && (
        <div className="space-y-4">
        {/* Auditee Directory Card */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                Auditee directory (units &amp; heads)
              </h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Departments and unit heads who receive notifications, inquiries, findings and action-plan assignments.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenAddAuditee}
              className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer"
            >
              + Add auditee unit
            </button>
          </div>

          {/* Search bar for auditee directory */}
          <div className="mt-4 flex items-center gap-2">
            <div className="relative flex-1 max-w-md">
              <input
                type="text"
                value={auditeeSearch}
                onChange={(e) => setAuditeeSearch(e.target.value)}
                placeholder="Search auditee directory by unit, head, title, email, or status..."
                className="w-full pl-8 pr-8 py-2 bg-white/55 dark:bg-white/[0.04] border border-slate-200/85 dark:border-purple-300/15 rounded-md text-xs text-slate-800 dark:text-purple-100 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#492785]"
              />
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-purple-300/55 text-xs">🔍</span>
              {auditeeSearch && (
                <button
                  type="button"
                  onClick={() => setAuditeeSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-purple-300/55 hover:text-slate-600 text-xs cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
            {auditeeSearch && (
              <span className="text-xs text-slate-500 dark:text-purple-300/75">
                Found {filteredAuditeeDirectory.length} auditee unit(s)
              </span>
            )}
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                  <th className="py-2.5 pr-4">DEPARTMENT / UNIT</th>
                  <th className="py-2.5 px-4">UNIT HEAD</th>
                  <th className="py-2.5 px-4">TITLE</th>
                  <th className="py-2.5 px-4">EMAIL</th>
                  <th className="py-2.5 px-4">REPORTS TO</th>
                  <th className="py-2.5 px-4">STATUS</th>
                  <th className="py-2.5 pl-4 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
                {filteredAuditeeDirectory.map((dir) => {
                  const inactive = dir.isActive === false;
                  const inUseReason = getAuditeeInUseReason(dir);
                  return (
                    <tr key={dir.id || dir.unit} className={`hover:bg-slate-50/50 transition-colors ${inactive ? 'opacity-65' : ''}`}>
                      <td className="py-3 pr-4 font-bold text-slate-900 dark:text-purple-50">
                        <div className="flex items-center gap-1.5">
                          <span>{dir.unit}</span>
                          {inUseReason && (
                            <span
                              title={inUseReason}
                              className="px-1.5 py-0.5 rounded bg-amber-50/90 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-200 text-[10px] font-semibold"
                            >
                              In use
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-800 dark:text-purple-100">{dir.head}</td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-purple-200/80">{dir.title}</td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-600 dark:text-purple-200/80">
                        {dir.email}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-purple-200">{dir.reportsTo || '—'}</td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          inactive ? 'bg-purple-100/55 dark:bg-white/[0.08] text-slate-600 dark:text-purple-200/80' : 'bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        }`}>
                          {inactive ? 'Inactive' : 'Active'}
                        </span>
                      </td>
                      <td className="py-3 pl-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-pressed={!inactive}
                            title={inactive ? 'Click to reactivate' : 'Click to deactivate while keeping history'}
                            onClick={() => dir.id && handleToggleAuditeeStatus(dir.id)}
                            className={`px-2 py-1 rounded text-xs font-semibold border cursor-pointer ${
                              inactive
                                ? 'bg-purple-100/55 dark:bg-white/[0.08] text-slate-600 dark:text-purple-200/80 border-slate-300/90 dark:border-purple-300/25 hover:bg-slate-200'
                                : 'bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            {inactive ? '○ Inactive' : '✓ Active'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditAuditee(dir)}
                            className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-medium cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(inUseReason)}
                            title={inUseReason || `Remove ${dir.unit}`}
                            onClick={() => handleRemoveAuditee(dir)}
                            className={`px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border rounded text-xs font-medium ${
                              inUseReason
                                ? 'border-slate-200/85 dark:border-purple-300/15 text-slate-400 dark:text-purple-300/55 opacity-50 cursor-not-allowed'
                                : 'hover:bg-rose-50 text-rose-700 dark:text-rose-300 border-rose-200 cursor-pointer'
                            }`}
                          >
                            Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredAuditeeDirectory.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs text-slate-500 dark:text-purple-300/75">
                      {auditeeSearch
                        ? 'No auditee units match your search query.'
                        : 'No auditee units registered. Click “+ Add auditee unit” to register auditable departments.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        </div>
        )}

        {/* Modal: Add/Edit Auditor */}
        {showAuditorModal && (() => {
          const auditorSections: FormSectionDef[] = [
            {
              id: 'details',
              label: 'Auditor Details',
              description: 'Enter the auditor full name, internal audit role, and corporate email address.',
            },
            {
              id: 'expertise',
              label: 'Expertise & Status',
              description: 'Specify audit specialisations and active assignment availability.',
            },
            {
              id: 'trail',
              label: 'Record & Trail',
              description: 'Review auditor profile details and master data audit metadata.',
            },
          ];
          const currentActor = getCurrentAccountEmail();

          return (
            <SectionedModalForm
              title={editingAuditorEmail ? 'Edit Auditor' : 'Add Internal Auditor'}
              subtitle="Register an auditor in the pool for automatic lead assignment and review workflows."
              sections={auditorSections}
              currentStep={auditorModalStep}
              onStepChange={(next) => {
                if (next > auditorModalStep && !validateAuditorStep(auditorModalStep)) return;
                setAuditorFormError(null);
                setAuditorModalStep(next);
              }}
              onBeforeNext={(step) => validateAuditorStep(step)}
              onClose={() => {
                setAuditorFormError(null);
                setShowAuditorModal(false);
              }}
              onSubmit={handleSaveAuditor}
              submitLabel={editingAuditorEmail ? 'Update Auditor' : 'Save Auditor'}
              allowQuickSave={Boolean(editingAuditorEmail)}
              maxWidthClass="max-w-lg"
              error={auditorFormError}
            >
              {auditorModalStep === 0 && (
                <div className="space-y-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Auditor Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={auditorFormName}
                      onChange={(e) => {
                        setAuditorFormName(e.target.value);
                        setAuditorFormError(null);
                      }}
                      placeholder="e.g. S. Magsaysay"
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Role / Position *
                    </label>
                    <select
                      required
                      value={auditorFormRole}
                      onChange={(e) => setAuditorFormRole(e.target.value)}
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      {auditorFormRole && !roleDefinitions.some((r) => r.name === auditorFormRole) && (
                        <option value={auditorFormRole}>{auditorFormRole}</option>
                      )}
                      {roleDefinitions.map(({ name }) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                    <p className="text-[10.5px] text-slate-500 dark:text-purple-300/75 mt-1">
                      {getRoleAuthorityInfo(auditorFormRole).description}
                    </p>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={auditorFormEmail}
                      onChange={(e) => {
                        setAuditorFormEmail(e.target.value);
                        setAuditorFormError(null);
                      }}
                      placeholder="s.magsaysay@citysavings.com.ph"
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                </div>
              )}

              {auditorModalStep === 1 && (
                <div className="space-y-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Specialisations &amp; Expertise (Comma-separated)
                    </label>
                    <input
                      type="text"
                      value={auditorFormSkills}
                      onChange={(e) => setAuditorFormSkills(e.target.value)}
                      placeholder="e.g. Operations, Credit review, IT audit, Compliance"
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-purple-200 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={auditorFormIsActive}
                      onChange={(e) => setAuditorFormIsActive(e.target.checked)}
                      className="accent-[#492785]"
                    />
                    Active internal auditor (available for engagement assignments)
                  </label>
                </div>
              )}

              {auditorModalStep === 2 && (
                <AuditTrailSection
                  summaryItems={[
                    { label: 'Auditor Name', value: auditorFormName.trim() || '—' },
                    { label: 'Role / Position', value: auditorFormRole.trim() || '—' },
                    { label: 'Email Address', value: auditorFormEmail.trim() || '—' },
                    { label: 'Specialisations', value: auditorFormSkills.trim() || 'General Audit' },
                    { label: 'Availability Status', value: auditorFormIsActive ? 'Active' : 'Inactive' },
                  ]}
                  trailItems={[
                    { label: 'Record Action', value: editingAuditorEmail ? 'Update Auditor Profile' : 'Create Auditor Profile' },
                    { label: 'Directory', value: 'Master Data · Internal Auditors Pool' },
                    { label: 'Submitted By', value: currentActor },
                    { label: 'Timestamp', value: 'Recorded upon submission' },
                  ]}
                />
              )}
            </SectionedModalForm>
          );
        })()}

        {/* Modal: Add/Edit Auditee Unit */}
        {showAuditeeModal && (() => {
          const auditeeSections: FormSectionDef[] = [
            {
              id: 'unit',
              label: 'Unit & Head',
              description: 'Select the department or business unit and specify its unit head and designation.',
            },
            {
              id: 'contact',
              label: 'Contact & Approver',
              description: 'Set unit contact email, escalation approver for issue closures, and active status.',
            },
            {
              id: 'trail',
              label: 'Record & Trail',
              description: 'Review auditee unit details and master data audit metadata.',
            },
          ];
          const currentActor = getCurrentAccountEmail();

          return (
            <SectionedModalForm
              title={editingAuditeeId ? 'Edit Auditee Directory Unit' : 'Add Auditee Unit & Head'}
              subtitle="Register a department, business unit, and unit head for audit notices and action plans."
              sections={auditeeSections}
              currentStep={auditeeModalStep}
              onStepChange={(next) => {
                if (next > auditeeModalStep && !validateAuditeeStep(auditeeModalStep)) return;
                setAuditeeFormError(null);
                setAuditeeModalStep(next);
              }}
              onBeforeNext={(step) => validateAuditeeStep(step)}
              onClose={() => {
                setAuditeeFormError(null);
                setShowAuditeeModal(false);
              }}
              onSubmit={handleSaveAuditee}
              submitLabel={editingAuditeeId ? 'Update Unit' : 'Save Unit'}
              allowQuickSave={Boolean(editingAuditeeId)}
              maxWidthClass="max-w-lg"
              error={auditeeFormError}
            >
              {auditeeModalStep === 0 && (
                <div className="space-y-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Department / Unit Name *
                    </label>
                    <select
                      required
                      value={auditeeFormUnit}
                      onChange={(e) => {
                        setAuditeeFormUnit(e.target.value);
                        setAuditeeFormError(null);
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      <option value="" disabled>Select a department or unit</option>
                      {[...new Set([...configurableLists.departments, ...auditeeDirectory.map((dir) => dir.unit)])]
                        .sort((a, b) => a.localeCompare(b))
                        .map((department) => (
                          <option key={department} value={department}>{department}</option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Unit Head Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={auditeeFormHead}
                      onChange={(e) => {
                        setAuditeeFormHead(e.target.value);
                        setAuditeeFormError(null);
                      }}
                      placeholder="e.g. M. Ocampo"
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Official Title / Designation
                    </label>
                    <input
                      type="text"
                      value={auditeeFormTitle}
                      onChange={(e) => setAuditeeFormTitle(e.target.value)}
                      placeholder="e.g. VP, Head of Digital Banking"
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                </div>
              )}

              {auditeeModalStep === 1 && (
                <div className="space-y-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      value={auditeeFormEmail}
                      onChange={(e) => setAuditeeFormEmail(e.target.value)}
                      placeholder="m.ocampo@citysavings.com.ph"
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Reports to (issue-closure approver)
                    </label>
                    <select
                      value={auditeeFormReportsTo}
                      onChange={(e) => setAuditeeFormReportsTo(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md bg-white/90 dark:bg-[#24193E]/90 text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      <option value="">Select approver</option>
                      {[...new Set(auditeeDirectory.map((dir) => dir.head).filter(Boolean))]
                        .sort((a, b) => a.localeCompare(b))
                        .map((head) => <option key={head} value={head}>{head}</option>)}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-purple-200 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={auditeeFormIsActive}
                      onChange={(e) => setAuditeeFormIsActive(e.target.checked)}
                      className="accent-[#492785]"
                    />
                    Active auditee unit
                  </label>
                </div>
              )}

              {auditeeModalStep === 2 && (
                <AuditTrailSection
                  summaryItems={[
                    { label: 'Department / Unit', value: auditeeFormUnit || '—' },
                    { label: 'Unit Head', value: auditeeFormHead.trim() || '—' },
                    { label: 'Designation', value: auditeeFormTitle.trim() || 'Unit Head' },
                    { label: 'Email Address', value: auditeeFormEmail.trim() || 'auditee@citysavings.com.ph' },
                    { label: 'Reports To', value: auditeeFormReportsTo || 'None specified' },
                    { label: 'Unit Status', value: auditeeFormIsActive ? 'Active' : 'Inactive' },
                  ]}
                  trailItems={[
                    { label: 'Record ID', value: editingAuditeeId || 'Auto-assigned (AD-XXX) on save' },
                    { label: 'Directory', value: 'Master Data · Auditee Directory' },
                    { label: 'Submitted By', value: currentActor },
                    { label: 'Timestamp', value: 'Recorded upon submission' },
                  ]}
                />
              )}
            </SectionedModalForm>
          );
        })()}
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB: SETUP (Implementation · Configuration cockpit)
  // ═══════════════════════════════════════════════════════════════════════════
  if (tab === 'setup') {
    const groups = [
      '1. Organization & branding',
      '2. Audit methodology & risk scoring',
      '3. Master data & directories',
      '4. Audit Universe & Annual Plan baseline',
      '5. Access control & go-live',
    ];

    const doneCount = setupItems.filter((item) => item.status === 'Done').length;
    const totalCount = setupItems.length;
    const pctDone = Math.round((doneCount / totalCount) * 100);

    return (
      <div className="space-y-4">
        {/* Top Card: IMPLEMENTATION · Configuration cockpit */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="max-w-2xl">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-purple-300/75">
              IMPLEMENTATION · CONFIGURATION COCKPIT
            </div>
            <h2 className="text-[20px] font-bold text-slate-900 dark:text-purple-50 tracking-tight mt-0.5">
              Prepare the workspace for production
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1 leading-relaxed">
              Work through the 14 configuration steps below in order. Each item links directly to the screen that holds the setting and reflects live counts from your workspace.
            </p>
          </div>

          <div className="flex flex-col items-start lg:items-end shrink-0 min-w-[270px]">
            <div className="flex items-baseline gap-2">
              <span className="text-[24px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-none">
                {doneCount} / {totalCount}
              </span>
              <span className="text-xs text-slate-500 dark:text-purple-300/75 font-medium">
                steps complete ({pctDone}%)
              </span>
            </div>

            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mt-2.5">
              <div
                className="h-full bg-[#492785] rounded-full transition-all"
                style={{ width: `${pctDone}%` }}
              />
            </div>

            <div className="flex items-center gap-2 mt-3">
              <button
                type="button"
                onClick={handleMarkAllDone}
                className="px-3 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
              >
                Mark all done
              </button>
              <button
                type="button"
                onClick={handleResetChecklist}
                className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-700 dark:text-purple-200 border border-slate-300/90 dark:border-purple-300/25 text-xs font-semibold rounded-md transition-colors cursor-pointer"
              >
                Reset checklist
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm('This clears audit records and configurable master data from Supabase. Login accounts, user profiles, and role definitions will be kept. Continue?')) return;
                  handleResetChecklist();
                  try {
                    if (!onResetSystemForUAT) throw new Error('The UAT reset action is not available.');
                    await onResetSystemForUAT();
                  } catch (error) {
                    console.error('UAT reset failed:', error);
                    notifyAccess('error', `System reset failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
                  }
                }}
                className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
              >
                Reset System for UAT
              </button>
            </div>
          </div>
        </div>

        {/* 5 Configuration Section Cards */}
        {groups.map((groupName) => {
          const groupItems = setupItems.filter((item) => item.group === groupName);
          const groupDoneCount = groupItems.filter((item) => item.status === 'Done').length;

          return (
            <div
              key={groupName}
              className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200/80 dark:border-purple-300/15 flex items-center justify-between">
                <h3 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                  {groupName}
                </h3>
                <span className="text-xs text-slate-500 dark:text-purple-300/75 font-mono-tabular">
                  {groupDoneCount} of {groupItems.length} done
                </span>
              </div>

              <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
                {groupItems.map((step) => {
                  const isDone = step.status === 'Done';
                  const isInProgress = step.status === 'In progress';

                  return (
                    <div
                      key={step.id}
                      className="px-6 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-purple-50/40 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleCycleStatus(step.id)}
                          title="Click to cycle status (Done / In progress / To do)"
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold cursor-pointer transition-colors ${
                            isDone
                              ? 'bg-[#1B6E44] text-white'
                              : isInProgress
                              ? 'border border-[#D97724] bg-[#FDF5EC] text-[#B8500B] font-mono-tabular'
                              : 'border border-slate-300/90 dark:border-purple-300/25 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-slate-500 dark:text-purple-300/75 font-mono-tabular'
                          }`}
                        >
                          {isDone ? '✓' : step.stepNum}
                        </button>

                        <div className="min-w-0">
                          <div className="text-[13.5px] font-bold text-slate-900 dark:text-purple-50 leading-snug">
                            {step.title}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5 leading-relaxed">
                            {step.description}
                          </p>

                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            {isDone ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#DCEFE2] text-[#1E6339]">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#1E6339]" />
                                Done
                              </span>
                            ) : isInProgress ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FBE7D3] text-[#B8500B]">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#D97724]" />
                                In progress
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-100/55 dark:bg-white/[0.08] text-slate-600 dark:text-purple-200/80 border border-slate-200/85 dark:border-purple-300/15">
                                <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
                                To do
                              </span>
                            )}

                            <span className="text-xs text-slate-700 dark:text-purple-200 font-medium">
                              {step.summary}
                            </span>

                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(step.id);
                                setDraftNote(step.note);
                              }}
                              className="text-xs text-[#492785] dark:text-purple-300 hover:underline font-medium cursor-pointer ml-1"
                            >
                              {step.note ? 'Edit note' : '+ Add note'}
                            </button>
                          </div>

                          {step.note && editingNoteId !== step.id && (
                            <div className="mt-2 px-3 py-1.5 bg-white/55 dark:bg-white/[0.04] border border-slate-200/85 dark:border-purple-300/15 rounded text-xs text-slate-700 dark:text-purple-200">
                              <span className="font-semibold text-slate-900 dark:text-purple-50">Note:</span>{' '}
                              {step.note}
                            </div>
                          )}

                          {editingNoteId === step.id && (
                            <div className="mt-2 flex items-center gap-2">
                              <input
                                type="text"
                                value={draftNote}
                                onChange={(e) => setDraftNote(e.target.value)}
                                placeholder="Add implementation note..."
                                className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded text-xs text-slate-800 dark:text-purple-100 w-64"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveNote(step.id)}
                                className="px-2.5 py-1 bg-[#492785] text-white rounded text-xs font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 text-slate-700 dark:text-purple-200 rounded text-xs font-medium cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (onSelectTab) {
                              onSelectTab(step.targetTab);
                            }
                          }}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {step.actionLabel}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB: ACCESS CONTROL & USER MANAGEMENT
  // ═══════════════════════════════════════════════════════════════════════════
  return (
    <div className="space-y-4">
      {/* Clean Sub-Navigation for Access Control */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-slate-200/85 dark:border-purple-300/15 p-1.5 flex flex-wrap items-center gap-1 shadow-2xs">
        {([
          { id: 'users', label: `Users & Accounts (${accessUsers.length})` },
          { id: 'roles', label: `Roles & Permission Matrix (${roleDefinitions.length})` },
          { id: 'security', label: 'Privileged Register & Session Policy' },
        ] as const).map((item) => {
          const active = accessSubTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setAccessSubTab(item.id)}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#492785] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-purple-200/80 hover:text-slate-900 hover:bg-purple-100/60 dark:hover:bg-white/12'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Global notification banner */}
      {accessNotice && (
        <div className={`px-4 py-2.5 rounded-md flex items-center justify-between text-xs font-medium border ${
          accessNotice.type === 'success'
            ? 'bg-emerald-50/90 dark:bg-emerald-500/15 border-emerald-200 text-emerald-900 dark:text-emerald-100'
            : 'bg-red-50/90 dark:bg-rose-500/15 border-red-200 text-red-900 dark:text-rose-100'
        }`}>
          <span>{accessNotice.msg}</span>
          <button type="button" onClick={() => setAccessNotice(null)} className="ml-4 font-bold cursor-pointer">✕</button>
        </div>
      )}

      {hasDbRoleConstraintNotice() && (
        <div className="px-4 py-3 rounded-md bg-amber-50/90 dark:bg-amber-500/15 border border-amber-200 text-xs text-amber-950 dark:text-amber-100">
          <div className="font-bold">Database migration required to store full role names in system_users</div>
          <p className="mt-0.5 text-amber-900 dark:text-amber-200">
            Your Supabase <code>system_users.role</code> column still enforces <code>check (role in (&apos;admin&apos;,&apos;user&apos;))</code>. Run migration <code>013_system_users_actual_roles.sql</code> in Supabase SQL Editor to store exact role names directly in <code>system_users</code>.
          </p>
        </div>
      )}

      {accessSubTab === 'users' && (
      <>
      {/* ── Admin Password Change Approval Queue ────────────────────────── */}
      {(isSystemAdmin || !accessActive) && pendingPasswordRequests.length > 0 && (
        <div className="bg-white/80 dark:bg-[#1B1330]/80 backdrop-blur-xl rounded-lg border border-amber-300/80 dark:border-amber-400/30 shadow-2xs p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#492785] dark:text-purple-300" />
              <h2 className="text-[15px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                Pending password change requests ({pendingPasswordRequests.length})
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">
              Admin approval required before new password activates
            </span>
          </div>

          <div className="divide-y divide-slate-200/75 dark:divide-purple-300/15">
            {pendingPasswordRequests.map((req) => {
              const busy = busyPwRequestId === req.id;
              return (
                <div
                  key={req.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold text-slate-900 dark:text-purple-50">
                      {req.fullName}{' '}
                      <span className="font-normal text-slate-500 dark:text-purple-300/75">
                        ({req.email || req.username})
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-purple-200/80">
                      Requested {formatAuditDate(req.requestedAt)}
                      {req.reason ? ` · Reason: "${req.reason}"` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusyPwRequestId(req.id);
                        const res = await approvePasswordChangeRequest(loadSession(), req.id);
                        if (res.success) {
                          if (onRefreshPasswordRequests) {
                            await onRefreshPasswordRequests();
                          } else {
                            setLocalPasswordRequests(await fetchPasswordChangeRequests());
                          }
                          notifyAccess('success', `Password change approved and activated for ${req.fullName}.`);
                        } else {
                          notifyAccess('error', res.error || 'Could not approve password change request.');
                        }
                        setBusyPwRequestId(null);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusyPwRequestId(req.id);
                        const res = await rejectPasswordChangeRequest(
                          loadSession(),
                          req.id,
                          'Declined by System Administrator.'
                        );
                        if (res.success) {
                          if (onRefreshPasswordRequests) {
                            await onRefreshPasswordRequests();
                          } else {
                            setLocalPasswordRequests(await fetchPasswordChangeRequests());
                          }
                          notifyAccess('success', `Password change request declined for ${req.fullName}.`);
                        } else {
                          notifyAccess('error', res.error || 'Could not decline password change request.');
                        }
                        setBusyPwRequestId(null);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-rose-300 bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-200 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Top 5 KPI Cards ─────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-4 shadow-2xs">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">ACCESS MODE</div>
          <div className="text-[18px] font-bold text-[#492785] dark:text-purple-300 leading-tight mt-1">
            {accessActive ? 'Enforced' : 'Preview'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1">{currentUser.name}</div>
        </div>
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-4 shadow-2xs">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">REGISTERED USERS</div>
          <div className="text-[28px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-1">{accessUsers.length}</div>
          <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1 tabular-nums">{activeCount} active · {suspendedCount} suspended</div>
        </div>
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-4 shadow-2xs">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">IA STAFF / AUDITEES</div>
          <div className="text-[28px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-1">{iaStaffCount} / {auditeeCount}</div>
          <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1">{privilegedCount} privileged accounts</div>
        </div>
        <div className={`rounded-lg border p-4 shadow-2xs ${lockedCount > 0 ? 'bg-red-50/90 dark:bg-rose-500/15 border-red-200' : 'bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border-white/75 dark:border-purple-300/15'}`}>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">LOCKED ACCOUNTS</div>
          <div className={`text-[28px] font-bold font-mono-tabular leading-tight mt-1 ${lockedCount > 0 ? 'text-red-700 dark:text-rose-300' : 'text-slate-900 dark:text-purple-50'}`}>{lockedCount}</div>
          <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1">Admin unlock required</div>
        </div>
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 p-4 shadow-2xs">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">MFA ENABLED</div>
          <div className="text-[28px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular leading-tight mt-1">
            {accessUsers.filter((u) => (u as any).mfaEnabled).length}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1">Multi-factor security</div>
        </div>
      </div>

      {/* ── User accounts table ──── */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <h2 className="text-[17px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">User accounts &amp; role assignments</h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
              Create user accounts, assign their role, and manage passwords or account status. What each role can do is controlled in the Roles &amp; Permission Matrix tab.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button type="button" onClick={handleExportAccessList}
              className="px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-emerald-50 text-emerald-800 dark:text-emerald-200 border border-emerald-300 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap">
              ↓ Export UAM list (CSV)
            </button>
            <button
              type="button"
              onClick={() => {
                if (accessActive && !isSystemAdmin) {
                  notifyAccess('error', 'LAC-1: User account creation is restricted to System Administrators.');
                  return;
                }
                setNewUserNameError('');
                setNewUserFormError('');
                setAddUserModalStep(0);
                setShowAddUserForm(true);
              }}
              className={`px-3.5 py-2 text-white text-xs font-semibold rounded-md cursor-pointer shrink-0 ${
                accessActive && !isSystemAdmin ? 'bg-slate-400 hover:bg-slate-500' : 'bg-[#492785] hover:bg-[#3b1f6b]'
              }`}
            >
              {accessActive && !isSystemAdmin ? 'Add user account (Admin only)' : 'Add user account'}
            </button>
          </div>
        </div>

        {accessActive && !isSystemAdmin && (
          <div className="mt-3 px-3.5 py-2.5 bg-amber-50/90 dark:bg-amber-500/15 border border-amber-200 rounded-lg text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-bold">🔒 View-Only Mode (LAC-1 / LAC-3):</span>
              <span>
                Signed in as <strong>{currentUser.name}</strong> ({currentUser.headerSubtitle}). User account creation, role editing, and password resets require <strong>System administrator</strong> authority.
              </span>
            </div>
            <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-amber-100 text-amber-800 dark:text-amber-200 border border-amber-300 uppercase">
              Role Authority Enforced
            </span>
          </div>
        )}

        {/* Modal: Add user account (Sectioned) */}
        {showAddUserForm && (() => {
          const addUserSections: FormSectionDef[] = [
            {
              id: 'identity',
              label: 'Account Identity',
              description: 'Enter the user full name, unique corporate email / UPN, and employee number.',
            },
            {
              id: 'credentials',
              label: 'Role & Credentials',
              description: 'Assign the IA-1/IA-2 role, operational scope, and initial or temporary password.',
            },
            {
              id: 'trail',
              label: 'Record & Trail',
              description: 'Confirm account details, initial security posture, and provisioning metadata.',
            },
          ];
          const currentActor = getCurrentAccountEmail();

          return (
            <SectionedModalForm
              title="New User Account"
              subtitle="Provision a system account with role-based access and password policy enforcement (IA-1 / IA-2 / PM-3)."
              sections={addUserSections}
              currentStep={addUserModalStep}
              onStepChange={(next) => {
                if (next > addUserModalStep && !validateAddUserStep(addUserModalStep)) return;
                setNewUserFormError('');
                setAddUserModalStep(next);
              }}
              onBeforeNext={(step) => validateAddUserStep(step)}
              onClose={() => {
                setShowAddUserForm(false);
                setNewUserFormError('');
                setNewUserNameError('');
              }}
              onSubmit={handleAddUser}
              submitLabel="Create account"
              maxWidthClass="max-w-xl"
              error={newUserFormError || null}
            >
              {addUserModalStep === 0 && (
                <div className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Quick Lookup from Directory <span className="text-slate-400 dark:text-purple-300/55 font-normal">(optional — auto-fills name, email, role &amp; scope)</span>
                    </label>
                    <select
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        if (val.startsWith('auditor:')) {
                          const idx = Number(val.replace('auditor:', ''));
                          const aud = auditorsList[idx];
                          if (aud) {
                            setNewUserName(aud.name);
                            setNewUserEmail(aud.email);
                            const matched = roleDefinitions.find((r) => r.name.toLowerCase() === aud.role.toLowerCase());
                            const nextRole = matched?.name || aud.role || 'Auditor';
                            setNewUserRole(nextRole);
                            setNewUserScope(getConnectedRoleDefaults(nextRole).scope);
                            setNewUserFormError('');
                            setNewUserNameError('');
                          }
                        } else if (val.startsWith('auditee:')) {
                          const idx = Number(val.replace('auditee:', ''));
                          const dir = auditeeDirectory[idx];
                          if (dir) {
                            setNewUserName(dir.head);
                            setNewUserEmail(dir.email);
                            setNewUserRole('Issue Owner (auditee)');
                            setNewUserScope(dir.unit);
                            setNewUserFormError('');
                            setNewUserNameError('');
                          }
                        }
                      }}
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    >
                      <option value="">Select from Auditors or Auditee directory (optional)...</option>
                      {auditorsList.filter((a) => a.isActive !== false).map((a, idx) => (
                        <option key={`dir-auditor-${idx}-${a.email}`} value={`auditor:${idx}`}>
                          Auditor: {a.name} — {a.role} ({a.email})
                        </option>
                      ))}
                      {auditeeDirectory.filter((d) => d.isActive !== false).map((d, idx) => (
                        <option key={`dir-auditee-${idx}-${d.unit}`} value={`auditee:${idx}`}>
                          Auditee: {d.head} — {d.unit} ({d.email})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Full name *
                    </label>
                    <input
                      type="text"
                      autoComplete="off"
                      value={newUserName}
                      onChange={(e) => { setNewUserName(e.target.value); setNewUserFormError(''); }}
                      placeholder="e.g. S. Magsaysay"
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Email / UPN * <span className="text-slate-400 dark:text-purple-300/55 font-normal">(becomes username)</span>
                    </label>
                    <input
                      type="email"
                      autoComplete="off"
                      value={newUserEmail}
                      onChange={(e) => { setNewUserEmail(e.target.value); setNewUserNameError(''); setNewUserFormError(''); }}
                      placeholder="s.magsaysay@citysavings.com.ph"
                      className={`w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785] ${newUserNameError ? 'border-rose-400' : 'border-slate-300/90 dark:border-purple-300/25'}`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Employee number
                    </label>
                    <input
                      type="text"
                      autoComplete="off"
                      value={newUserEmployeeNo}
                      onChange={(e) => { setNewUserEmployeeNo(e.target.value); setNewUserFormError(''); }}
                      placeholder="EMP-XXX"
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                </div>
              )}

              {addUserModalStep === 1 && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-purple-200 mb-1">
                        Role
                      </label>
                      <select
                        value={newUserRole}
                        onChange={(e) => {
                          const nextRole = e.target.value;
                          setNewUserRole(nextRole);
                          if (GENERIC_DEFAULT_SCOPES.has(newUserScope.trim().toLowerCase())) {
                            setNewUserScope(getConnectedRoleDefaults(nextRole).scope);
                          }
                          setNewUserFormError('');
                        }}
                        className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                      >
                        {roleDefinitions.map(({ name }) => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-purple-200 mb-1">
                        Scope <span className="text-[10.5px] font-normal text-slate-400">(auto-filled by role)</span>
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        value={newUserScope}
                        onChange={(e) => { setNewUserScope(e.target.value); setNewUserFormError(''); }}
                        placeholder={getConnectedRoleDefaults(newUserRole).scope}
                        className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                      />
                    </div>
                  </div>
                  <div className="px-3 py-2 rounded-md bg-purple-50/75 dark:bg-purple-500/10 border border-purple-200/75 dark:border-purple-300/20 text-[11px] text-slate-700 dark:text-purple-200">
                    <div className="font-semibold text-[#492785] dark:text-purple-300">
                      {getRoleAuthorityInfo(newUserRole).label}
                      {getConnectedRoleDefaults(newUserRole).isPriv ? ' · IA-11 Privileged' : ''}
                    </div>
                    <div className="mt-0.5">{getRoleAuthorityInfo(newUserRole).description}</div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Initial password <span className="text-slate-400 dark:text-purple-300/55 font-normal">(PM-4: leave blank for auto-generated)</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showNewUserPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={newUserPassword}
                        onChange={(e) => { setNewUserPassword(e.target.value); setNewUserFormError(''); }}
                        placeholder="Auto-generated if empty"
                        className={`w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border rounded-md text-xs text-slate-800 dark:text-purple-100 pr-10 focus:outline-none focus:border-[#492785] ${newUserFormError && newUserPassword ? 'border-rose-400' : 'border-slate-300/90 dark:border-purple-300/25'}`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewUserPassword((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-purple-300/55 hover:text-slate-700 cursor-pointer text-[11px]"
                      >
                        {showNewUserPassword ? '🙈' : '👁️'}
                      </button>
                    </div>
                    {!newUserPassword && (
                      <p className="text-[10.5px] text-slate-500 dark:text-purple-300/75 mt-1">
                        If left blank, a compliant 14-character temporary password will be auto-generated.
                      </p>
                    )}
                    {newUserPassword && (() => {
                      const isPriv = isSystemAdminRole(newUserRole) || normalizeRole(newUserRole) === 'System administrator';
                      const score = scorePasswordStrength(newUserPassword);
                      const { valid } = validatePasswordStrength(newUserPassword, isPriv);
                      const hasMinLen = newUserPassword.length >= (isPriv ? 12 : 8);
                      const hasLetter = /[a-zA-Z]/.test(newUserPassword);
                      const hasNumber = /[0-9]/.test(newUserPassword);
                      const hasSpecial = /[^a-zA-Z0-9]/.test(newUserPassword);

                      return (
                        <div className="mt-2 space-y-1">
                          <div className="flex gap-0.5">
                            {[0,1,2,3,4].map((i) => (
                              <div key={i} className={`h-1 flex-1 rounded-full ${i <= score ? PASSWORD_STRENGTH_COLORS[score] : 'bg-slate-200 dark:bg-white/10'}`} />
                            ))}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-purple-300/75">
                            <span>PM-13: Strength — <strong>{PASSWORD_STRENGTH_LABELS[score]}</strong></span>
                            <span className={valid ? 'text-emerald-700 dark:text-emerald-300 font-semibold' : 'text-amber-700 dark:text-amber-300 font-medium'}>
                              {valid ? '✓ Policy met' : 'Policy requirement missing'}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] pt-0.5">
                            <span className={hasMinLen ? 'text-emerald-700 dark:text-emerald-300 font-medium' : 'text-slate-400'}>
                              {hasMinLen ? '✓' : '•'} {isPriv ? '12+ chars' : '8+ chars'}
                            </span>
                            <span className={hasLetter ? 'text-emerald-700 dark:text-emerald-300 font-medium' : 'text-slate-400'}>
                              {hasLetter ? '✓' : '•'} Letters
                            </span>
                            <span className={hasNumber ? 'text-emerald-700 dark:text-emerald-300 font-medium' : 'text-slate-400'}>
                              {hasNumber ? '✓' : '•'} Numbers
                            </span>
                            <span className={hasSpecial ? 'text-emerald-700 dark:text-emerald-300 font-medium' : 'text-rose-600 dark:text-rose-300 font-bold'}>
                              {hasSpecial ? '✓ Special symbol' : '✗ Symbol (!@#$%^&*)'}
                            </span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {addUserModalStep === 2 && (
                <AuditTrailSection
                  summaryItems={[
                    { label: 'Full Name', value: newUserName.trim() || '—' },
                    { label: 'Email / UPN', value: newUserEmail.trim().toLowerCase() || '—' },
                    { label: 'Employee Number', value: newUserEmployeeNo.trim() || 'Auto-generated on save' },
                    { label: 'Assigned Role', value: newUserRole },
                    { label: 'Operational Scope', value: newUserScope.trim() || 'Assigned engagements' },
                    { label: 'Initial Credential', value: newUserPassword.trim() ? 'Custom policy-compliant password' : 'Auto-generated 14-char temporary password' },
                  ]}
                  trailItems={[
                    { label: 'Provisioned By', value: currentActor },
                    { label: 'Initial Account Status', value: 'Active (Password Change Required)' },
                    { label: 'Date Granted', value: new Date().toISOString().slice(0, 10) },
                  ]}
                  note="Submitting creates the user profile, access registry record, and system login credentials."
                />
              )}
            </SectionedModalForm>
          );
        })()}

        {/* Search & Filter Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 p-3 bg-white/55 dark:bg-white/[0.04] border border-slate-200/85 dark:border-purple-300/15 rounded-md">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[280px]">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <input
                type="text"
                value={userSearchQuery}
                onChange={(e) => setUserSearchQuery(e.target.value)}
                placeholder="Search by name, email, employee #, scope..."
                className="w-full pl-8 pr-7 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded text-xs text-slate-800 dark:text-purple-100 placeholder:text-slate-400 focus:outline-none focus:border-[#492785]"
              />
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-purple-300/55 text-xs">🔍</span>
              {userSearchQuery && (
                <button
                  type="button"
                  onClick={() => setUserSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 dark:text-purple-300/55 hover:text-slate-600 text-xs cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">User type:</span>
              <select
                value={userTypeFilter}
                onChange={(e) => setUserTypeFilter(e.target.value)}
                className="px-2 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
              >
                <option value="All types">All types</option>
                <option value="Internal Audit">Internal Audit</option>
                <option value="Auditee">Auditee</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">Role:</span>
              <select
                value={userRoleFilter}
                onChange={(e) => setUserRoleFilter(e.target.value)}
                className="px-2 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
              >
                <option value="All roles">All roles</option>
                {roleDefinitions.map(({ name }) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">Status:</span>
              <select
                value={userStatusFilter}
                onChange={(e) => setUserStatusFilter(e.target.value)}
                className="px-2 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-medium text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
              >
                <option value="All statuses">All statuses</option>
                <option value="Active">Active</option>
                <option value="Suspended">Suspended</option>
                <option value="Locked">Locked</option>
                <option value="Privileged">Privileged</option>
                <option value="MFA">MFA Enabled</option>
              </select>
            </div>

            {(userSearchQuery || userTypeFilter !== 'All types' || userRoleFilter !== 'All roles' || userStatusFilter !== 'All statuses') && (
              <button
                type="button"
                onClick={() => {
                  setUserSearchQuery('');
                  setUserTypeFilter('All types');
                  setUserRoleFilter('All roles');
                  setUserStatusFilter('All statuses');
                }}
                className="text-xs text-[#492785] dark:text-purple-300 hover:underline font-semibold cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-purple-300/75">
            Showing {accessUsers.filter(matchesAccessUserFilters).length} of {accessUsers.length} accounts
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[10px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                <th className="py-2.5 pr-3">ID</th>
                <th className="py-2.5 pr-3">USER / EMP NO.</th>
                <th className="py-2.5 px-3">EMAIL</th>
                <th className="py-2.5 px-3">ROLES</th>
                <th className="py-2.5 px-3">LAST LOGIN</th>
                <th className="py-2.5 px-3">PASSWORD STATUS</th>
                <th className="py-2.5 px-3">STATUS</th>
                <th className="py-2.5 pl-3 text-right">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-[12px]">
              {accessUsers
                .filter(matchesAccessUserFilters)
                .map((usr, index) => {
                const isLocked = (usr as any).isLocked || false;
                const failedCount = (usr as any).failedLoginCount || 0;
                const requiresPwChange = (usr as any).requiresPasswordChange || false;
                const mfaOn = (usr as any).mfaEnabled || false;
                const empNo = (usr as any).employeeNumber || '—';
                const lastLogin = (usr as any).lastLoginDate;
                const lastLoginDisplay = lastLogin && lastLogin !== '—'
                  ? new Date(lastLogin).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })
                  : '—';
                const expiryState = getUserExpiryState(usr);
                return (
                  <tr key={usr.id} className={`transition-colors ${isLocked ? 'bg-red-50/40' : 'hover:bg-purple-50/40 dark:hover:bg-white/[0.06]'}`}>
                    <td className="py-3 pr-3 font-mono-tabular text-[11px] font-semibold text-slate-700 dark:text-purple-200 whitespace-nowrap">
                      {normalizeLegacyIdentifier(usr.id, 'IA', index + 1)}
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-bold text-slate-900 dark:text-purple-50">{usr.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-0.5">{usr.title}</div>
                      <div className="text-[10px] text-slate-400 dark:text-purple-300/55 font-mono-tabular mt-0.5">{empNo}</div>
                      {(usr as any).isPrivileged && (
                        <span className="inline-block mt-0.5 text-[9px] font-bold bg-amber-100 text-amber-800 dark:text-amber-200 border border-amber-300 px-1.5 py-0.5 rounded-full">
                          IA-11 Privileged
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono-tabular text-[11px] text-slate-700 dark:text-purple-200">{usr.email}</td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {usr.roles.map((r) => {
                          const norm = normalizeRole(r);
                          return (
                            <span key={r} className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              norm === 'System administrator' || norm === 'Chief Audit Executive'
                                ? 'bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-300'
                                : norm === 'Audit Division Head'
                                ? 'bg-[#DCE8FB] text-[#1D4ED8]'
                                : norm === 'Audit Supervisor' || norm === 'Independent Reviewer'
                                ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                : norm === 'Audit-in-Charge'
                                ? 'bg-teal-50 text-teal-800 border border-teal-200'
                                : norm === 'Assisting Auditor'
                                ? 'bg-amber-100 text-amber-900 dark:text-amber-200 border border-amber-300'
                                : norm === 'Audit Committee Member' || norm === 'Executive Viewer'
                                ? 'bg-slate-100 text-slate-700 border border-slate-300'
                                : norm.endsWith('(auditee)')
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-purple-100/55 dark:bg-white/[0.08] text-slate-700 dark:text-purple-200'
                            }`}>{r}</span>
                          );
                        })}
                        <select
                          value={
                            roleDefinitions.find((role) => role.name.toLowerCase() === (usr.roles[0] || '').toLowerCase())?.name ??
                            normalizeRole(usr.roles[0])
                          }
                          onChange={(e) => handleUpdateUserRole(usr.id, e.target.value)}
                          className="text-[10px] bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded px-1.5 py-0.5 text-slate-700 dark:text-purple-200 hover:border-[#492785] cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#492785]"
                          title="Change assigned role">
                          {roleDefinitions.map(({ name }) => (
                            <option key={name} value={name}>{name}</option>
                          ))}
                        </select>
                        {mfaOn && <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/90 dark:bg-emerald-500/15 border border-emerald-200 px-1.5 py-0.5 rounded-full">MFA ✓</span>}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[11px] text-slate-600 dark:text-purple-200/80">{lastLoginDisplay}</td>
                    <td className="py-3 px-3">
                      {requiresPwChange && (
                        <span className="inline-block text-[10px] font-semibold bg-orange-100 text-orange-800 dark:text-orange-200 border border-orange-300 px-2 py-0.5 rounded-full">
                          First login: change required
                        </span>
                      )}
                      {!requiresPwChange && expiryState === 'expired' && (
                        <span className="inline-block text-[10px] font-semibold bg-red-100 text-red-800 dark:text-rose-200 border border-red-300 px-2 py-0.5 rounded-full">
                          Password expired
                        </span>
                      )}
                      {!requiresPwChange && expiryState === 'warningSoon' && (
                        <span className="inline-block text-[10px] font-semibold bg-yellow-100 text-yellow-800 border border-yellow-300 px-2 py-0.5 rounded-full">
                          Expires soon (&lt;15 days)
                        </span>
                      )}
                      {!requiresPwChange && expiryState === 'ok' && (
                        <span className="inline-block text-[10px] font-semibold bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-full">
                          OK
                        </span>
                      )}
                      {!requiresPwChange && expiryState === 'notSet' && (
                        <span className="text-[10px] text-slate-400 dark:text-purple-300/55">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {isLocked ? (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-700 dark:text-rose-300 border border-red-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-600" />
                            Locked ({failedCount} attempts)
                          </span>
                        </div>
                      ) : usr.status === 'Suspended' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-purple-100/55 dark:bg-white/[0.08] text-slate-600 dark:text-purple-200/80 border border-slate-300/90 dark:border-purple-300/25">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          Suspended
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#DCEFE2] text-[#1E6339]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#1E6339]" />
                          {usr.status}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                        {isLocked && (
                          <button type="button" onClick={() => handleAdminUnlock(usr.id, usr.name)}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-700 rounded text-[10px] font-bold cursor-pointer">
                            Unlock account
                          </button>
                        )}
                        <button type="button"
                          onClick={() => handleOpenEditAccess(usr)}
                          className="px-2 py-1 bg-[#492785] hover:bg-[#3b1f6b] text-white rounded text-[10px] font-semibold cursor-pointer whitespace-nowrap">
                          {accessActive && !isSystemAdmin ? 'View access' : 'Profile'}
                        </button>
                        {(!accessActive || isSystemAdmin) && (
                          <>
                            <button type="button"
                              onClick={() => handleGenerateTempPw(usr.id)}
                              className="px-2 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 border border-slate-300/90 dark:border-purple-300/25 rounded text-[10px] font-medium cursor-pointer">
                              Reset PW
                            </button>
                            <button type="button"
                              onClick={() => {
                                const nextStatus = usr.status === 'Active' ? 'Suspended' : 'Active';
                                setAccessUsers((prev) => {
                                  const updated = prev.map((item) => {
                                    if (item.id !== usr.id) return item;
                                    const roleName = usr.roles[0];
                                    const normR = normalizeRole(roleName);
                                    if (onUpdateUserProfile) {
                                      onUpdateUserProfile({
                                        id: usr.id,
                                        name: usr.name,
                                        email: usr.email,
                                        roleTitle: usr.title,
                                        fullLabel: `${usr.name} – ${roleName}`,
                                        headerSubtitle: roleName,
                                        department: 'Internal Audit',
                                        canApproveHead: normR === 'Chief Audit Executive' || normR === 'System administrator',
                                        canApproveIndependent: normR === 'Audit Division Head' || normR === 'Audit Supervisor' || normR === 'Independent Reviewer',
                                        canApproveCAE: normR === 'Chief Audit Executive',
                                        accountStatus: nextStatus === 'Active' ? 'Active' : 'Inactive',
                                      });
                                    }
                                    return { ...item, status: nextStatus } as any;
                                  });
                                  saveMasterData('access_users_registry', updated);
                                  return updated;
                                });
                                void adminToggleActive(loadSession(), usr.id, nextStatus === 'Active', {
                                  email: usr.email,
                                  fullName: usr.name,
                                });
                              }}
                              className="px-2 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 border border-slate-300/90 dark:border-purple-300/25 rounded text-[10px] font-medium cursor-pointer">
                              {usr.status === 'Active' ? 'Suspend' : 'Activate'}
                            </button>
                            <button type="button"
                              onClick={() => {
                                setAccessUsers((prev) => {
                                  const updated = prev.filter((item) => item.id !== usr.id);
                                  saveMasterData('access_users_registry', updated);
                                  return updated;
                                });
                                if (onDeleteUserProfile) {
                                  onDeleteUserProfile(usr.id);
                                }
                              }}
                              className="px-2 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-rose-50 text-rose-700 dark:text-rose-300 border border-rose-200 rounded text-[10px] font-medium cursor-pointer">
                              Remove
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {accessUsers.filter(matchesAccessUserFilters).length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-500 dark:text-purple-300/75">
                    No user accounts match the selected filters or search query.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Modal: Edit Access Rights & Account Settings */}
        {editingAccessUser && (() => {
          const isReadOnly = accessActive && !isSystemAdmin;
          const accessSections: FormSectionDef[] = [
            {
              id: 'identity',
              label: 'Account Identity',
              description: 'Review or update user full name, employee number, and corporate UPN email.',
            },
            {
              id: 'security',
              label: 'Role & Security',
              description: 'Configure Internal Audit role authority, operational scope, MFA enforcement, and account status.',
            },
            {
              id: 'trail',
              label: 'Account Trail',
              description: 'Inspect account grant date, last login activity, and modification history.',
            },
          ];
          const currentActor = getCurrentAccountEmail();

          return (
            <SectionedModalForm
              title="Edit Access Rights & User Profile"
              subtitle="Configure role assignments, operational scope, MFA requirement, and account status."
              sections={accessSections}
              currentStep={accessEditModalStep}
              onStepChange={setAccessEditModalStep}
              onClose={() => setEditingAccessUser(null)}
              onSubmit={isReadOnly ? undefined : handleSaveEditAccess}
              submitLabel="Save Changes"
              cancelLabel={isReadOnly ? 'Close' : 'Cancel'}
              allowQuickSave={!isReadOnly}
              maxWidthClass="max-w-lg"
            >
              {isReadOnly && (
                <div className="p-2.5 bg-amber-50/90 dark:bg-amber-500/15 border border-amber-200 rounded text-amber-900 dark:text-amber-200 text-xs font-medium">
                  🔒 View-Only Mode (LAC-1): You are inspecting this user&apos;s access configuration. Modifying roles, credentials, or scopes requires System Administrator authority.
                </div>
              )}

              {accessEditModalStep === 0 && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        disabled={isReadOnly}
                        value={editFormName}
                        onChange={(e) => setEditFormName(e.target.value)}
                        className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785] disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                        Employee Number
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={editFormEmpNo}
                        onChange={(e) => setEditFormEmpNo(e.target.value)}
                        className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785] disabled:opacity-60"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Email Address / Corporate UPN *
                    </label>
                    <input
                      type="email"
                      required
                      disabled={isReadOnly}
                      value={editFormEmail}
                      onChange={(e) => setEditFormEmail(e.target.value)}
                      placeholder="e.g. christian.macahilig@citysavings.com.ph"
                      className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785] disabled:opacity-60"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1">
                      Official corporate email address (e.g. @citysavings.com.ph or @citysaving.com.ph).
                    </p>
                  </div>
                </div>
              )}

              {accessEditModalStep === 1 && (
                <div className="space-y-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                      Internal Audit Role *
                    </label>
                    <select
                      disabled={isReadOnly}
                      value={editFormRole}
                      onChange={(e) => {
                        const nextRole = e.target.value;
                        const defaults = getConnectedRoleDefaults(nextRole);
                        setEditFormRole(nextRole);
                        setEditFormPrivileged(defaults.isPriv);
                        if (GENERIC_DEFAULT_SCOPES.has(editFormScope.trim().toLowerCase())) {
                          setEditFormScope(defaults.scope);
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs text-slate-800 dark:text-purple-100 bg-white/90 dark:bg-[#24193E]/90 focus:outline-none focus:border-[#492785] disabled:opacity-60"
                    >
                      {editFormRole && !roleDefinitions.some((r) => r.name === editFormRole) && (
                        <option value={editFormRole}>{editFormRole}</option>
                      )}
                      {roleDefinitions.map(({ name }) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1">
                      {getRoleAuthorityInfo(editFormRole).description}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                        Operational Scope
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={editFormScope}
                        onChange={(e) => setEditFormScope(e.target.value)}
                        placeholder="e.g. Assigned engagements, Full access, IT operations"
                        className="w-full px-3 py-2 bg-white/90 dark:bg-[#24193E]/90 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785] disabled:opacity-60"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                        Account Status
                      </label>
                      <select
                        disabled={isReadOnly}
                        value={editFormStatus}
                        onChange={(e) => setEditFormStatus(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs text-slate-800 dark:text-purple-100 bg-white/90 dark:bg-[#24193E]/90 focus:outline-none focus:border-[#492785] disabled:opacity-60"
                      >
                        <option value="Active">Active (Permitted to log in)</option>
                        <option value="Suspended">Suspended (Access temporarily revoked)</option>
                      </select>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200/80 dark:border-purple-300/15 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isReadOnly}
                        checked={editFormMfa}
                        onChange={(e) => setEditFormMfa(e.target.checked)}
                        className="rounded accent-[#492785]"
                      />
                      <span className="font-semibold text-slate-800 dark:text-purple-100 text-xs">
                        Enforce Multi-Factor Authentication (MFA / 2FA)
                      </span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isReadOnly}
                        checked={editFormPrivileged}
                        onChange={(e) => setEditFormPrivileged(e.target.checked)}
                        className="rounded accent-[#492785]"
                      />
                      <span className="font-semibold text-slate-800 dark:text-purple-100 text-xs">
                        IA-11 Privileged Account (Registers in OCISO Assessment Ledger)
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {accessEditModalStep === 2 && (
                <AuditTrailSection
                  summaryItems={[
                    { label: 'Account ID', value: editingAccessUser.id || '—' },
                    { label: 'Full Name', value: editFormName.trim() || '—' },
                    { label: 'Assigned Role', value: editFormRole },
                    { label: 'Operational Scope', value: editFormScope.trim() || '—' },
                    { label: 'Account Status', value: editFormStatus },
                    {
                      label: 'Security Controls',
                      value: `${editFormMfa ? 'MFA Enforced' : 'MFA Optional'} · ${editFormPrivileged ? 'IA-11 Privileged' : 'Standard'}`,
                    },
                  ]}
                  trailItems={[
                    { label: 'Date Granted', value: (editingAccessUser as any).dateGranted || '—' },
                    { label: 'Last Login', value: (editingAccessUser as any).lastLoginDate || '—' },
                    { label: 'Previous Last Modified', value: (editingAccessUser as any).lastModified || '—' },
                    { label: 'Updating Account', value: currentActor },
                  ]}
                />
              )}
            </SectionedModalForm>
          );
        })()}

        {/* PM-10: Password reset token modal */}
        {resetTargetId && (
          <div className="mt-4 p-4 bg-amber-50/90 dark:bg-amber-500/15 border border-amber-200 rounded-lg">
            <div className="text-xs font-bold text-amber-900 dark:text-amber-200 mb-1">
              PM-4/PM-10: Temporary password generated — single-use, expires in 15–30 min
            </div>
            <p className="text-xs text-amber-800 dark:text-amber-200 mb-2">
              User will be required to change this password on first login (PM-3). Send via secure channel only — do not transmit in cleartext email.
            </p>
            <div className="flex items-center gap-2">
              <code className={`px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-amber-300 rounded text-sm font-mono font-bold text-amber-900 dark:text-amber-200 tracking-widest ${showTempPw ? '' : 'blur-sm select-none'}`}>
                {generatedTempPw}
              </code>
              <button type="button" onClick={() => setShowTempPw((p) => !p)}
                className="text-xs text-amber-700 hover:underline cursor-pointer font-medium">
                {showTempPw ? 'Hide' : 'Reveal'}
              </button>
              <button type="button" onClick={() => { setResetTargetId(null); setGeneratedTempPw(''); setShowTempPw(false); }}
                className="ml-auto text-xs text-amber-700 hover:underline cursor-pointer font-medium">
                Dismiss
              </button>
            </div>
          </div>
        )}
      </div>
      </>
      )}

      {accessSubTab === 'security' && (
      <div className="space-y-4">
      {/* ── RBAC & Maker-Checker Overview ──────────────────────────────── */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="max-w-3xl">
          <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
            Segregation of duties &amp; access enforcement
          </h2>
          <p className="text-xs text-slate-600 dark:text-purple-200/80 mt-1 leading-relaxed">
            When <strong>Enforced</strong>, users only see modules and actions permitted for their role, and Maker ≠ Checker rules prevent a preparer from approving their own working notes.
          </p>
        </div>
        {canSimulateAccess && (
          <button type="button" onClick={onToggleAccess}
            className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0">
            {accessActive ? 'Disable restrictions (Setup)' : 'Enforce access control'}
          </button>
        )}
      </div>

      {/* ── Privileged Account Register ──────────────────────────── */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-5">
        <div className="flex items-center gap-2 mb-1">
          <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50">Privileged account register</h2>
          <span className="text-[10px] font-bold bg-amber-100 text-amber-800 dark:text-amber-200 border border-amber-300 px-2 py-0.5 rounded-full">IA-11</span>
        </div>
        <p className="text-xs text-slate-500 dark:text-purple-300/75 mb-4">
          All Admin and privileged accounts at application, database, and OS layers must be declared and handed over to OCISO as a supporting artifact during assessment.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[10px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                <th className="py-2 pr-4">ACCOUNT</th>
                <th className="py-2 px-4">EMPLOYEE NO.</th>
                <th className="py-2 px-4">LAYER</th>
                <th className="py-2 px-4">MFA</th>
                <th className="py-2 px-4">PW MAX AGE</th>
                <th className="py-2 pl-4">STATUS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-purple-300/10">
              {accessUsers
                .filter((u) => u.roles.includes('System administrator') || u.roles.includes('Chief Audit Executive'))
                .map((u) => (
                  <tr key={u.id} className="hover:bg-amber-50/30">
                    <td className="py-2.5 pr-4">
                      <div className="font-bold text-slate-900 dark:text-purple-50">{u.name}</div>
                      <div className="text-[10px] text-slate-500 dark:text-purple-300/75">{u.email}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-slate-600 dark:text-purple-200/80">{(u as any).employeeNumber || '—'}</td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-purple-200/80">Application</td>
                    <td className="py-2.5 px-4">
                      {(u as any).mfaEnabled
                        ? <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/90 dark:bg-emerald-500/15 border border-emerald-200 px-1.5 py-0.5 rounded-full">Enabled ✓</span>
                        : <span className="text-[10px] font-bold text-red-700 dark:text-rose-300 bg-red-50/90 dark:bg-rose-500/15 border border-red-200 px-1.5 py-0.5 rounded-full">⚠ Not set</span>
                      }
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-purple-200/80">
                      {(u as any).mfaEnabled ? '365 days (PM-7 with MFA)' : '180 days (PM-7 no MFA)'}
                    </td>
                    <td className="py-2.5 pl-4">
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                        u.status === 'Active' ? 'bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-purple-100/55 dark:bg-white/[0.08] text-slate-600 dark:text-purple-200/80'
                      }`}>{u.status}</span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── SM-1/SM-4: Session Management Info ──────────────────────────── */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-5">
        <div className="flex items-center gap-2 mb-2">
          <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50">Session management policy</h2>
          <span className="text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full">SM-1 · SM-2 · SM-4</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-3 bg-white/55 dark:bg-white/[0.04] border border-slate-200/85 dark:border-purple-300/15 rounded-lg">
            <div className="text-[10px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">IDLE TIMEOUT (SM-1)</div>
            <div className="text-[22px] font-bold text-[#492785] dark:text-purple-300 mt-1">15 min</div>
            <p className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1">Configurable in Settings → Security Policy. Session invalidated server-side on timeout.</p>
          </div>
          <div className="p-3 bg-white/55 dark:bg-white/[0.04] border border-slate-200/85 dark:border-purple-300/15 rounded-lg">
            <div className="text-[10px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">ABSOLUTE TIMEOUT (SM-2)</div>
            <div className="text-[22px] font-bold text-[#492785] dark:text-purple-300 mt-1">8 hours</div>
            <p className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1">Force re-login after 8 h of continuous activity regardless of idle state.</p>
          </div>
          <div className="p-3 bg-white/55 dark:bg-white/[0.04] border border-slate-200/85 dark:border-purple-300/15 rounded-lg">
            <div className="text-[10px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">CONCURRENT LOGINS (SM-4)</div>
            <div className="text-[22px] font-bold text-[#492785] dark:text-purple-300 mt-1">Disallowed</div>
            <p className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1">New login revokes all existing session tokens. One active session per user at all times.</p>
          </div>
        </div>
        <div className="mt-3 px-3 py-2 bg-blue-50 border border-blue-200 rounded text-[11px] text-blue-800">
          <strong>SM-3 (optional):</strong> A countdown dialog appears 2 minutes before idle timeout: &ldquo;Your session will expire in 2 minutes. Click to stay logged in.&rdquo;
          Session cookies issued with <code>Secure</code>, <code>HttpOnly</code>, and <code>SameSite=Strict</code> attributes.
          Session ID regenerated after each successful login (session fixation prevention).
        </div>
      </div>

      {/* ── Login Lockout Policy Tester ──────────────────── */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-5">
        <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 mb-1">Test login lockout policy</h2>
        <p className="text-xs text-slate-500 dark:text-purple-300/75 mb-4">
          Optional verification tool for account lockout after 3 failed attempts. Use <code className="bg-purple-100/55 dark:bg-white/[0.08] px-1 rounded">CorrectPw!1</code> to simulate a valid sign-in.
        </p>
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="block text-xs text-slate-600 dark:text-purple-200/80 mb-1">Username (email prefix)</label>
            <input type="text" autoComplete="off" value={loginSimUser}
              onChange={(e) => setLoginSimUser(e.target.value)}
              placeholder="e.g. m.santos"
              className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 w-44" />
          </div>
          <div>
            <label className="block text-xs text-slate-600 dark:text-purple-200/80 mb-1">Password</label>
            <div className="relative">
              <input type={showLoginSimPw ? 'text' : 'password'} autoComplete="new-password" value={loginSimPw}
                onChange={(e) => setLoginSimPw(e.target.value)}
                placeholder="Enter password"
                className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 w-44 pr-10" />
              <button type="button" onClick={() => setShowLoginSimPw((p) => !p)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-purple-300/55 hover:text-slate-700 cursor-pointer text-[11px]">
                {showLoginSimPw ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          <button type="button" onClick={handleSimulateLogin}
            className="px-4 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer">
            Test login
          </button>
          <button type="button" onClick={() => { setLoginSimUser(''); setLoginSimPw(''); setLoginSimError(''); setLoginSimSuccess(''); }}
            className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 text-xs text-slate-700 dark:text-purple-200 font-medium rounded-md cursor-pointer">
            Clear
          </button>
        </div>
        {loginSimError && (
          <div className="mt-3 px-3.5 py-2.5 bg-red-50/90 dark:bg-rose-500/15 border border-red-200 rounded-md text-xs text-red-800 dark:text-rose-200 font-medium">
            {loginSimError}
          </div>
        )}
        {loginSimSuccess && (
          <div className="mt-3 px-3.5 py-2.5 bg-emerald-50/90 dark:bg-emerald-500/15 border border-emerald-200 rounded-md text-xs text-emerald-800 dark:text-emerald-200 font-medium">
            {loginSimSuccess}
          </div>
        )}
      </div>
      </div>
      )}

      {accessSubTab === 'roles' && (
      <div className="space-y-4">
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50">Role definitions</h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
              Roles synced directly from user profiles and custom definitions. Add, rename, or remove roles—access levels are governed directly by the Role Permission Matrix below.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetRoles}
            className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-700 dark:text-purple-200 border border-slate-300/90 dark:border-purple-300/25 text-xs font-medium rounded-md cursor-pointer"
          >
            Sync from user profiles
          </button>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="flex-1 min-w-[240px] text-xs font-medium text-slate-700 dark:text-purple-200">
            Role name
            <input
              value={newRoleName}
              onChange={(event) => setNewRoleName(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && handleAddRole()}
              placeholder="e.g. IT Auditor or Regional Audit Lead"
              className="mt-1 w-full px-3 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs"
            />
          </label>
          <button
            type="button"
            onClick={handleAddRole}
            className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer"
          >
            Add role
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {roleDefinitions.map((role) => {
            const isEditingRole = editingRoleName === role.name;
            const assignedCount = accessUsers.filter((u) =>
              u.roles.some((r) => r.toLowerCase() === role.name.toLowerCase())
            ).length;
            return (
              <span key={role.name} className="inline-flex items-center gap-2 px-3 py-1 bg-white/55 dark:bg-white/[0.04] border border-slate-200/85 dark:border-purple-300/15 rounded-md text-[11px] text-slate-700 dark:text-purple-200">
                {isEditingRole ? (
                  <>
                    <input
                      type="text"
                      value={editingRoleDraftName}
                      onChange={(e) => setEditingRoleDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleRenameRole(role.name, editingRoleDraftName);
                        if (e.key === 'Escape') setEditingRoleName(null);
                      }}
                      className="w-40 px-1.5 py-0.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-[#492785] rounded text-[11px] text-slate-900 dark:text-purple-50 focus:outline-none"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => handleRenameRole(role.name, editingRoleDraftName)}
                      className="text-[10px] font-bold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingRoleName(null)}
                      className="text-[10px] text-slate-500 dark:text-purple-300/75 hover:text-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRoleName(role.name);
                        setEditingRoleDraftName(role.name);
                      }}
                      title="Click to rename role"
                      className="font-semibold text-slate-800 dark:text-purple-100 hover:text-[#492785] cursor-pointer"
                    >
                      {role.name}
                    </button>
                    <span className="text-[10px] text-slate-400 dark:text-purple-300/55 tabular-nums">
                      · {assignedCount} {assignedCount === 1 ? 'user' : 'users'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveRole(role)}
                      aria-label={`Remove ${role.name}`}
                      title={`Remove ${role.name}`}
                      className="text-slate-400 dark:text-purple-300/55 hover:text-red-700 font-bold cursor-pointer"
                    >
                      ×
                    </button>
                  </>
                )}
              </span>
            );
          })}
        </div>
      </div>

      {/* ── Role permission matrix (Configurable) ───────────────────────── */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-5">
        <datalist id="matrix-permission-presets">
          {MATRIX_PERMISSION_PRESETS.map((preset) => (
            <option key={preset} value={preset} />
          ))}
        </datalist>

        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-bold text-slate-900 dark:text-purple-50">Role permission matrix</h2>
              {isEditingMatrix ? (
                <span className="text-[10px] font-bold bg-amber-100 text-amber-800 dark:text-amber-200 px-2 py-0.5 rounded-full">
                  Editing Mode
                </span>
              ) : (
                <div className="flex items-center gap-2 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                  {['Configured', 'Active'].map((status) => (
                    <label key={status} className="inline-flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked
                        readOnly
                        aria-label={status}
                        className="h-3.5 w-3.5 accent-emerald-700"
                      />
                      {status}
                    </label>
                  ))}
                </div>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
              Click any checkbox directly to toggle role access, then save your changes. Edit permission levels or add custom capabilities anytime.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isEditingMatrix ? (
              <button
                type="button"
                onClick={() => {
                  setMatrixRowsBeforeEdit(matrixRows.map((row) => ({
                    ...row,
                    rolePermissions: row.rolePermissions ? { ...row.rolePermissions } : undefined,
                    rolePermissionDefaults: row.rolePermissionDefaults ? { ...row.rolePermissionDefaults } : undefined,
                  })));
                  setIsEditingMatrix(true);
                }}
                className="px-3.5 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer transition-colors"
              >
                Edit permission levels
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleSaveMatrix}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-md cursor-pointer transition-colors"
                >
                  ✓ Save matrix
                </button>
                <button
                  type="button"
                  onClick={handleResetMatrix}
                  className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-700 dark:text-purple-200 border border-slate-300/90 dark:border-purple-300/25 text-xs font-medium rounded-md cursor-pointer transition-colors"
                >
                  Reset defaults
                </button>
                <button
                  type="button"
                  onClick={handleCancelMatrixEdit}
                  className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-700 dark:text-purple-200 border border-slate-300/90 dark:border-purple-300/25 text-xs font-medium rounded-md cursor-pointer transition-colors"
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>

        {isEditingMatrix && (
          <div className="mb-3 px-3.5 py-2.5 rounded-md border border-amber-300/80 dark:border-amber-400/30 bg-amber-50/85 dark:bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-100">
            <span>
              <strong>Unsaved matrix changes:</strong> Review updated role permissions below and click <strong>Save matrix</strong> to apply across the system.
            </span>
            <button
              type="button"
              onClick={handleSaveMatrix}
              className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
            >
              ✓ Save matrix
            </button>
          </div>
        )}

        {isEditingMatrix && (
          <div className="mb-4 p-3 bg-purple-50/60 dark:bg-purple-500/10 border border-purple-200 rounded-md flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#492785] dark:text-purple-300">Add custom capability:</span>
            <input
              type="text"
              value={newMatrixCapability}
              onChange={(e) => setNewMatrixCapability(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddMatrixRow()}
              placeholder="e.g. Stage 07 Continuous Monitoring & Analytics"
              className="flex-1 min-w-[240px] px-2.5 py-1 text-xs bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded focus:outline-none focus:border-[#492785]"
            />
            <button
              type="button"
              onClick={handleAddMatrixRow}
              className="px-3 py-1 bg-[#492785] text-white text-xs font-semibold rounded cursor-pointer"
            >
              + Add Row
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[10px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                <th className="py-2.5 pr-3 min-w-[220px]">CAPABILITY / LIFECYCLE STAGE</th>
                {roleDefinitions.map((role) => (
                  <th key={role.name} className="py-2.5 px-2 min-w-[140px]">
                    <div>{role.name}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
              {matrixRows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-purple-50/40 dark:hover:bg-white/[0.06]">
                  <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-purple-50 text-[11.5px]">
                    {isEditingMatrix ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={row.capability}
                          onChange={(event) => handleRenameMatrixCapability(rIdx, event.target.value)}
                          aria-label={`Capability name row ${rIdx + 1}`}
                          className="flex-1 min-w-[180px] px-2 py-1 text-[11.5px] font-semibold bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded focus:outline-none focus:border-[#492785]"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveMatrixRow(rIdx)}
                          title="Remove capability row"
                          aria-label={`Remove ${row.capability}`}
                          className="px-1.5 py-0.5 text-slate-400 dark:text-purple-300/55 hover:text-red-700 font-bold cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ) : (
                      row.capability
                    )}
                  </td>
                  {roleDefinitions.map((role) => {
                    const value = getMatrixValue(row, role);
                    const enabled = value.trim() !== '' && value.trim() !== '—';
                    const canToggleMatrix = !accessActive || isSystemAdmin;
                    return (
                      <td key={role.name} className="py-2.5 px-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={enabled}
                            disabled={!canToggleMatrix}
                            onChange={(event) => handleMatrixPermissionToggle(rIdx, role, event.target.checked)}
                            aria-label={`${row.capability} permission for ${role.name}`}
                            className="h-4 w-4 accent-[#492785] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0"
                          />
                          {enabled && (
                            isEditingMatrix ? (
                              <input
                                type="text"
                                list="matrix-permission-presets"
                                value={value}
                                onChange={(event) =>
                                  handleMatrixPermissionValueChange(rIdx, role, event.target.value)
                                }
                                aria-label={`Permission level for ${role.name} on ${row.capability}`}
                                className="w-28 px-1.5 py-0.5 text-[11px] font-medium bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded text-slate-800 dark:text-purple-100 focus:outline-none focus:border-[#492785]"
                              />
                            ) : (
                              <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-medium ${
                                value === 'Full' ? 'bg-purple-100 text-purple-900' :
                                  value.includes('Approve') || value.includes('Sign') ? 'bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-300 font-semibold' :
                                    'text-slate-700 dark:text-purple-200'
                              }`}>
                                {value}
                              </span>
                            )
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      </div>
      )}
    </div>
  );
};
