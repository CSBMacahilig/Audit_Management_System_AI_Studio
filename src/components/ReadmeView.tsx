import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Building2,
  CalendarClock,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Layers,
  Search,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import {
  LIFECYCLE_STAGES,
  LifecycleStageId,
  MainTabId,
  UserProfile,
} from '../data/auditData';

export type ReadmeSectionId =
  | 'overview'
  | 'annual-plan'
  | 'lifecycle'
  | 'job-cards';

interface ReadmeViewProps {
  currentUser: UserProfile;
  initialSection?: ReadmeSectionId;
  onSelectTab: (tab: MainTabId) => void;
  onSelectLifecycleStage: (stageId: LifecycleStageId) => void;
}

interface RoleJobCard {
  id: string;
  roleGroup: string;
  rolesIncluded: string[];
  primaryFocus: string;
  modules: { label: string; tab: MainTabId }[];
  steps: {
    step: string;
    detail: string;
    where: string;
  }[];
}

const SECTION_TABS: { id: ReadmeSectionId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'System Overview & Concepts', icon: BookOpen },
  { id: 'annual-plan', label: 'Annual Plan Workflow', icon: CalendarRange },
  { id: 'lifecycle', label: '7-Stage Audit Lifecycle', icon: Layers },
  { id: 'job-cards', label: 'Role Job Cards', icon: Users },
];

const UNIVERSE_VS_PLAN_ROWS = [
  {
    dimension: 'Core Purpose',
    universe: 'Master inventory of everything the bank could audit.',
    plan: 'Selected engagements Internal Audit commits to execute for a specific year.',
  },
  {
    dimension: 'Time Horizon',
    universe: 'Permanent, rolling registry updated whenever units, systems, or processes change.',
    plan: 'Annual (e.g., 2026) with quarterly schedules, budgeted hours, and named audit teams.',
  },
  {
    dimension: 'Risk & Prioritization',
    universe: 'Stores inherent risk (Likelihood x Impact) and audit cycle months (12 / 24 / 36 mos).',
    plan: 'Prioritizes High-risk and Overdue entities based on bank strategy and manday capacity.',
  },
  {
    dimension: 'Governance & Approval',
    universe: 'Maintained continuously by CAE, Audit Division Heads, and Audit Supervisors.',
    plan: 'Reviewed and formally approved by the Board Audit Committee (AuditCom).',
  },
  {
    dimension: 'Concrete Bank Examples',
    universe: 'Treasury Operations (High, 12m), Core Banking IT (High, 12m), Branch Cash & Vault (Medium, 24m), Admin Facilities (Low, 36m).',
    plan: 'AE-2026-001 Treasury Liquidity Audit (Q1, 200 hrs) and AE-2026-002 Core Banking Access Review (Q2, 240 hrs).',
  },
];

const METHODOLOGY_STEPS = [
  {
    number: '01',
    title: 'Audit Universe',
    module: 'Audit universe',
    tab: 'universe' as MainTabId,
    description:
      'Maintain the complete register of auditable processes, IT systems, and branches. Update entries whenever processes, applications, units, or bank strategies change.',
  },
  {
    number: '02',
    title: 'Audit Prioritization',
    module: 'Audit universe',
    tab: 'universe' as MainTabId,
    description:
      'Score Likelihood (1-5) and Impact (1-5) per Audit Division risk scale, apply cycle rules, and incorporate bank strategic priorities and management concerns.',
  },
  {
    number: '03',
    title: 'Resources Allocation',
    module: 'Annual plan',
    tab: 'annual-plan' as MainTabId,
    description:
      'Draft high-risk and overdue entities into the Annual Plan, compute budgeted mandays/hours, and assign Engagement Leads and Reviewers.',
  },
  {
    number: '04',
    title: 'AuditCom Approval',
    module: 'Annual plan',
    tab: 'annual-plan' as MainTabId,
    description:
      'Submit the Annual Audit Plan for Board Audit Committee review. Approvals and comments remain permanently logged in the Review & Approval Record.',
  },
  {
    number: '05',
    title: 'Audit Plan Changes',
    module: 'Annual plan',
    tab: 'annual-plan' as MainTabId,
    description:
      'When emerging risks or deferrals arise mid-year, log a formal Plan Change request with rationale for Audit Committee review and approval.',
  },
];

const ANNUAL_PLAN_STEPS = [
  {
    step: 'Step 1',
    title: 'Build Scope for the Plan Year',
    owner: 'CAE, Audit Division Head, Audit Supervisor',
    actions: [
      'Select the target Plan Year (e.g., 2026 or 2027).',
      'Click "Draft from universe" to pick overdue, never-audited, or due-soon entities from the Audit Universe (or click "Plan audit" directly on an Audit Universe row).',
      'For each engagement, verify the Audit Universe Entity, Audit Division, Likelihood/Impact score, budgeted hours, objectives, scope, and criteria.',
    ],
    output: 'Draft Annual Audit Plan with risk-scored engagements.',
  },
  {
    step: 'Step 2',
    title: 'Assign Audit Team & Schedule',
    owner: 'Audit Division Head, Audit Supervisor',
    actions: [
      'Use "Auto-assign auditors" to balance teams by skills and annual utilization bars (with Undo/Reshuffle support), or pick Leads/Reviewers directly from dropdowns.',
      'Ensure every engagement has an Engagement Lead, Head Reviewer, Independent Reviewer (if required), Notification Addressee, and planned Start/End dates.',
      'Check the Timeline module to avoid overlapping schedules across the same audit team.',
    ],
    output: 'Resource-balanced plan with complete team assignments and mandays.',
  },
  {
    step: 'Step 3',
    title: 'Submit & Obtain AuditCom Approval',
    owner: 'CAE (Submit) -> Audit Committee Member (Approve / Return)',
    actions: [
      'Click "Submit for approval" when scoping and team assignments are ready. Status moves from Draft to Submitted for approval.',
      'Audit Committee Members review the plan in the Review & Approval Record, enter optional comments, and click "Approve annual plan" or "Return for changes".',
      'Once Approved, the approval decision, actor, timestamp, and history stay permanently visible in the Review & Approval Record.',
    ],
    output: 'Approved Annual Plan (Ref: BAC-RES-YYYY-01) locked against accidental edits.',
  },
  {
    step: 'Step 4',
    title: 'Pre-Fieldwork Readiness Gate & Launch',
    owner: 'Audit-in-Charge / Auditor (Execute) · CAE & Head (Sign NL/TA)',
    actions: [
      'Open the Engagement Cockpit (4 tabs) to complete all 9 readiness checks, record team independence declarations, and issue Pre-fieldwork Docs (NL, TA, TL, DRL).',
      'Sending the DRL seeds PBC requests into the Auditee "My audits" portal; once NL is Sent and TA is Signed, click "Start fieldwork" to move to In progress.',
      'If a mid-year addition, deferral, or reschedule arises, use "Request plan change" on the Annual Plan or "Reschedule" inside the Engagement Cockpit.',
    ],
    output: 'Controlled transition from planning into live Stage 02 Fieldwork.',
  },
];

const ROLE_JOB_CARDS: RoleJobCard[] = [
  {
    id: 'leadership',
    roleGroup: 'Audit Leadership',
    rolesIncluded: ['Chief Audit Executive', 'Audit Division Head'],
    primaryFocus: 'Govern the Audit Universe, finalize the Annual Plan, clear Tier 2 reviews, and issue final audit reports.',
    modules: [
      { label: 'Audit universe', tab: 'universe' },
      { label: 'Annual plan', tab: 'annual-plan' },
      { label: 'Fieldwork', tab: 'fieldwork' },
    ],
    steps: [
      { step: '1. Calibrate Audit Universe', detail: 'Review inherent risk scores (Likelihood x Impact), live due states (Overdue/Due/Never), and trigger "Plan audit" directly.', where: 'Audit universe' },
      { step: '2. Scope, Balance & Submit Annual Plan', detail: 'Draft candidates from Universe, auto-assign auditors with utilization bars, and submit the plan to the Audit Committee.', where: 'Annual plan' },
      { step: '3. Approve Reports & Release Issues', detail: 'Verify included findings carry Cleared workpapers, approve final reports as CAE to auto-issue Annex A findings into Issues, and schedule next-cycle audits.', where: 'Fieldwork -> Report' },
      { step: '4. Govern 4-Step Issue Closure', detail: 'Oversee 4-step closure validation (Auditee Head -> Auditor -> Engagement Lead -> Independent Review) and resolve extension/reassignment requests.', where: 'Issues' },
    ],
  },
  {
    id: 'auditors',
    roleGroup: 'Audit Delivery Team',
    rolesIncluded: ['Audit Supervisor', 'Audit-in-Charge', 'Assisting Auditor'],
    primaryFocus: 'Pass pre-fieldwork readiness checks, collect PBC evidence, test controls, document versioned working papers, and draft findings.',
    modules: [
      { label: 'Annual plan', tab: 'annual-plan' },
      { label: 'Timeline', tab: 'timeline' },
      { label: 'Fieldwork', tab: 'fieldwork' },
    ],
    steps: [
      { step: '1. Pass 9 Readiness Checks & Send NL/TA/DRL', detail: 'Open Engagement Cockpit, sign independence, send Notification Letter & DRL (seeding PBC requests), sign TA Memo, and click "Start fieldwork".', where: 'Fieldwork -> Cockpit' },
      { step: '2. Collect PBC Evidence & Test Controls', detail: 'Track auditee uploads in Fieldwork -> Auditee, create Working Notes (WP-###) with version snapshots, and share selected notes to My Audits.', where: 'Fieldwork -> Working notes / Auditee' },
      { step: '3. Multi-Tier Review & Resubmit', detail: 'Submit working notes to Head Review -> Independent Review while enforcing Maker-Checker SoD; revise and version returned notes.', where: 'Fieldwork -> Review' },
      { step: '4. Log Findings & Compile Report', detail: 'Escalate exceptions to 5-C Findings, select included Annex A findings (or state exclusion reasons), and submit report to Lead & CAE.', where: 'Fieldwork -> Findings & Report' },
    ],
  },
  {
    id: 'reviewer-committee',
    roleGroup: 'Independent Review & Committee',
    rolesIncluded: ['Independent Reviewer', 'Audit Committee Member', 'Executive Viewer'],
    primaryFocus: 'Perform objective quality review of working papers, resolve contested issue rejections, and govern Annual Plan approvals.',
    modules: [
      { label: 'Overview', tab: 'overview' },
      { label: 'Annual plan', tab: 'annual-plan' },
      { label: 'Fieldwork', tab: 'fieldwork' },
      { label: 'Issues', tab: 'issues' },
    ],
    steps: [
      { step: '1. Review Annual Audit Plan', detail: 'Inspect proposed coverage, risk ratings, and manday allocation; approve or return the plan with comments.', where: 'Annual plan -> Review record' },
      { step: '2. Clear Independent Review Workpapers', detail: 'Evaluate working paper quality in Fieldwork -> Review ("My queue"), clear satisfactory notes or return to head.', where: 'Fieldwork -> Review' },
      { step: '3. Adjudicate Contested Issue Closures', detail: 'Review referred/contested issue closures in Step 4 (Independent review) to accept closure or uphold rejection.', where: 'Issues -> Manage issue' },
    ],
  },
  {
    id: 'auditee',
    roleGroup: 'Auditee & Issue Owners',
    rolesIncluded: ['Group Head (auditee)', 'Department Head (auditee)', 'Issue Owner (auditee)'],
    primaryFocus: 'Respond to PBC document requests and shared notes in My Audits, submit action plans, upload remediation evidence, and track issue closure.',
    modules: [
      { label: 'My audits', tab: 'my-audits' },
      { label: 'Issues', tab: 'issues' },
    ],
    steps: [
      { step: '1. Upload PBC Evidence & Reply to Notes', detail: 'Open My Audits to view assigned audits, submit requested DRL/PBC files, and reply on shared working notes.', where: 'My audits' },
      { step: '2. Submit Action Plans & Status Updates', detail: 'Update issue remediation progress (0-100%) in Issues, or request justified due-date extensions or owner reassignments.', where: 'Issues -> Manage issue' },
      { step: '3. Submit Closure Evidence & Contest if Needed', detail: 'Submit remediation evidence for 4-step validation (Auditee Head -> Auditor -> Engagement Lead). A rejected closure can be contested once to Independent Review.', where: 'Issues -> Manage issue' },
    ],
  },
  {
    id: 'admin',
    roleGroup: 'System Administration',
    rolesIncluded: ['System administrator'],
    primaryFocus: 'Configure divisions, risk scales, master data directories, user accounts, and RBAC permission matrices.',
    modules: [
      { label: 'Setup', tab: 'setup' },
      { label: 'Master data', tab: 'master-data' },
      { label: 'Settings', tab: 'settings' },
      { label: 'Access', tab: 'access' },
    ],
    steps: [
      { step: '1. Complete Onboarding Checklist', detail: 'Verify Audit Divisions, Master Data lists, Universe entities, and Access controls in order.', where: 'Setup' },
      { step: '2. Maintain Directories & Dropdown Lists', detail: 'Keep Auditors, Auditee Contacts, Audit Types, and Statuses up to date so dropdown lookups stay accurate.', where: 'Master data' },
      { step: '3. Configure Risk Scales & Sizing', detail: 'Set division-level risk thresholds and fieldwork week allocations.', where: 'Settings' },
      { step: '4. Manage Users & Permission Matrix', detail: 'Assign system roles, enforce Access Control mode, and audit user role capabilities.', where: 'Access' },
    ],
  },
];

export const ReadmeView: React.FC<ReadmeViewProps> = ({
  currentUser,
  initialSection = 'overview',
  onSelectTab,
  onSelectLifecycleStage,
}) => {
  const [activeSection, setActiveSection] = useState<ReadmeSectionId>(initialSection);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedJobCardId, setSelectedJobCardId] = useState<string>('all');

  const query = searchQuery.trim().toLowerCase();

  const filteredJobCards = useMemo(() => {
    return ROLE_JOB_CARDS.filter((card) => {
      const matchesRole = selectedJobCardId === 'all' || card.id === selectedJobCardId;
      if (!matchesRole) return false;
      if (!query) return true;
      const haystack = [
        card.roleGroup,
        card.primaryFocus,
        ...card.rolesIncluded,
        ...card.steps.map((s) => `${s.step} ${s.detail} ${s.where}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [selectedJobCardId, query]);

  const filteredLifecycleStages = useMemo(() => {
    if (!query) return LIFECYCLE_STAGES;
    return LIFECYCLE_STAGES.filter((stage) =>
      `${stage.code} ${stage.title} ${stage.subtitle} ${stage.description}`.toLowerCase().includes(query)
    );
  }, [query]);

  const filteredAnnualSteps = useMemo(() => {
    if (!query) return ANNUAL_PLAN_STEPS;
    return ANNUAL_PLAN_STEPS.filter((item) =>
      `${item.step} ${item.title} ${item.owner} ${item.actions.join(' ')} ${item.output}`
        .toLowerCase()
        .includes(query)
    );
  }, [query]);

  return (
    <div className="space-y-5">
      {/* Header & Navigation Bar */}
      <section className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[19px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Internal Audit System Guide &amp; Workflow Reference
            </h2>
            <p className="text-xs text-slate-600 dark:text-purple-200/80 mt-1">
              Signed in as <strong className="text-slate-900 dark:text-purple-50">{currentUser.name}</strong> ·{' '}
              <span>{currentUser.headerSubtitle || currentUser.roleTitle}</span> ·{' '}
              <span>Applies across Planning, Fieldwork, Reporting, and Issue Closure</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onSelectTab('annual-plan')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <CalendarRange className="w-3.5 h-3.5" />
              <span>Open Annual Plan</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('universe')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/80 dark:bg-white/10 hover:bg-purple-50/80 dark:hover:bg-white/15 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Building2 className="w-3.5 h-3.5 text-[#492785] dark:text-purple-300" />
              <span>Open Audit Universe</span>
            </button>
          </div>
        </div>

        {/* Section Switcher & Search */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200/80 dark:border-purple-300/15">
          <div className="flex flex-wrap items-center gap-1.5">
            {SECTION_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSection(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#492785] text-white border-[#492785]'
                      : 'bg-white/80 dark:bg-white/[0.05] text-slate-700 dark:text-purple-200 border-slate-300/85 dark:border-purple-300/20 hover:bg-purple-50/70 dark:hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative min-w-[240px] flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-purple-300/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search guide steps, roles, terms..."
              className="w-full pl-8 pr-3 py-1.5 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 placeholder:text-slate-400 focus:outline-none focus:border-[#492785]"
            />
          </div>
        </div>
      </section>

      {/* SECTION 1: SYSTEM OVERVIEW, UNIVERSE VS ANNUAL PLAN, METHODOLOGY */}
      {activeSection === 'overview' && (
        <div className="space-y-5">
          {/* Quick Module Map */}
          <section className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-purple-300/15">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">
                  How the modules connect end to end
                </h3>
                <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                  Each workspace tab handles a distinct stage of the Internal Audit methodology. Click any module to jump straight in.
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                {
                  title: '1. Audit universe',
                  tab: 'universe' as MainTabId,
                  icon: Building2,
                  summary: 'Register every auditable unit, process, or IT system, score inherent risk, and track next re-audit due dates.',
                },
                {
                  title: '2. Annual plan',
                  tab: 'annual-plan' as MainTabId,
                  icon: CalendarRange,
                  summary: 'Select engagements for the year, allocate budgeted hours and teams, and secure Audit Committee approval.',
                },
                {
                  title: '3. Timeline',
                  tab: 'timeline' as MainTabId,
                  icon: CalendarClock,
                  summary: 'Visualize engagement start/end dates and quarterly capacity across the year to avoid team bottlenecks.',
                },
                {
                  title: '4. Fieldwork',
                  tab: 'fieldwork' as MainTabId,
                  icon: ClipboardCheck,
                  summary: 'Pass 9 readiness checks (NL/TA/DRL), execute versioned working notes, run SoD review, and issue final CAE reports.',
                },
                {
                  title: '5. My audits (Auditee portal)',
                  tab: 'my-audits' as MainTabId,
                  icon: Users,
                  summary: 'Dedicated auditee workspace to upload PBC evidence, track open document requests, and reply to shared working notes.',
                },
                {
                  title: '6. Issues & 4-Step Closure',
                  tab: 'issues' as MainTabId,
                  icon: AlertCircle,
                  summary: 'Track progress (0-100%), due-date/reassignment approvals, and 4-step closure validation (Auditee Head -> Auditor -> Lead -> Independent).',
                },
                {
                  title: '7. Master data, Settings & Access',
                  tab: 'setup' as MainTabId,
                  icon: SlidersHorizontal,
                  summary: 'Maintain dropdown directories, division risk scales, onboarding setup checklists, and role permissions.',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => onSelectTab(item.tab)}
                    className="text-left p-4 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] hover:border-[#492785]/60 dark:hover:border-purple-400/50 transition-colors cursor-pointer group flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-purple-50 group-hover:text-[#492785] dark:group-hover:text-purple-300">
                          <Icon className="w-4 h-4 text-[#492785] dark:text-purple-300 shrink-0" />
                          <span>{item.title}</span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#492785] dark:group-hover:text-purple-300 transition-transform group-hover:translate-x-0.5" />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-purple-200/80 mt-2 leading-relaxed">
                        {item.summary}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 5-Step Risk Assessment Process */}
          <section className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-purple-300/15">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">
                  5-Step Risk Assessment &amp; Planning Methodology
                </h3>
                <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                  How the Risk Assessment Cycle flows from Universe updates through Audit Committee approval and mid-year plan changes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('annual-plan')}
                className="text-xs font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
              >
                See detailed Annual Plan steps →
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {METHODOLOGY_STEPS.map((step) => (
                <div
                  key={step.number}
                  className="p-4 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular font-bold text-[#492785] dark:text-purple-300">
                      <span>STEP {step.number}</span>
                      <span className="text-slate-500 dark:text-purple-300/70 font-sans font-medium">{step.module}</span>
                    </div>
                    <h4 className="text-[13px] font-bold text-slate-900 dark:text-purple-50 mt-1.5">
                      {step.title}
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-purple-200/80 mt-1.5 leading-relaxed">
                      {step.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectTab(step.tab)}
                    className="text-left text-[11px] font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
                  >
                    Open {step.module} →
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Audit Universe vs Annual Plan Comparison */}
          <section className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
            <div className="pb-3 border-b border-slate-200/80 dark:border-purple-300/15">
              <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">
                Audit Universe vs. Annual Audit Plan
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Quick comparison so teams never confuse the master auditable registry with the committed yearly work plan.
              </p>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                    <th className="py-2.5 pr-4 w-44">Dimension</th>
                    <th className="py-2.5 px-4">Audit Universe (Master Inventory)</th>
                    <th className="py-2.5 pl-4">Annual Audit Plan (Committed Schedule)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
                  {UNIVERSE_VS_PLAN_ROWS.map((row) => (
                    <tr key={row.dimension}>
                      <td className="py-3 pr-4 align-top font-semibold text-slate-900 dark:text-purple-50">
                        {row.dimension}
                      </td>
                      <td className="py-3 px-4 align-top text-slate-700 dark:text-purple-200/90 leading-relaxed">
                        {row.universe}
                      </td>
                      <td className="py-3 pl-4 align-top text-slate-700 dark:text-purple-200/90 leading-relaxed">
                        {row.plan}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 2: ANNUAL PLAN WORKFLOW */}
      {activeSection === 'annual-plan' && (
        <section className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-purple-300/15">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">
                Annual Audit Plan — Step-by-Step Workflow
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Follow these four stages in order for each audit year. The same four stages appear as an interactive guide bar inside the Annual Plan module.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab('annual-plan')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer"
            >
              <span>Go to Annual Plan</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-3">
            {filteredAnnualSteps.map((item) => (
              <div
                key={item.step}
                className="p-4 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] grid grid-cols-1 lg:grid-cols-12 gap-4"
              >
                <div className="lg:col-span-4 space-y-1">
                  <div className="text-[11px] font-mono-tabular font-bold uppercase tracking-wider text-[#492785] dark:text-purple-300">
                    {item.step}
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-purple-50">
                    {item.title}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-purple-300/75">
                    Responsible: <strong className="text-slate-700 dark:text-purple-200">{item.owner}</strong>
                  </p>
                </div>

                <div className="lg:col-span-5 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                    What to do in the app
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-700 dark:text-purple-200/90">
                    {item.actions.map((act) => (
                      <li key={act} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#492785] dark:text-purple-300 shrink-0 mt-0.5" />
                        <span>{act}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="lg:col-span-3 flex flex-col justify-between p-3 rounded-md bg-purple-50/55 dark:bg-purple-500/10 border border-purple-200/60 dark:border-purple-300/15">
                  <div>
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                      Stage Output
                    </div>
                    <p className="text-xs font-medium text-slate-800 dark:text-purple-100 mt-1 leading-relaxed">
                      {item.output}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Plan Status Definitions */}
          <div className="pt-3 border-t border-slate-200/80 dark:border-purple-300/15">
            <h4 className="text-xs font-bold text-slate-900 dark:text-purple-50 mb-2.5">
              Annual Plan Status Reference
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {[
                {
                  status: 'Draft',
                  rule: 'Editable — add engagements from Universe, update leads, divisions, and budgeted hours.',
                },
                {
                  status: 'Submitted for approval',
                  rule: 'Locked for editing while awaiting Audit Committee review. Approvers can Approve or Return for changes.',
                },
                {
                  status: 'Changes requested',
                  rule: 'Unlocked for updates based on Committee or CAE comments before re-submission.',
                },
                {
                  status: 'Approved',
                  rule: 'Baselines the Annual Plan and keeps the full approval record visible. Use "Request plan change" for mid-year amendments.',
                },
              ].map((st) => (
                <div
                  key={st.status}
                  className="p-3 rounded-md border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03]"
                >
                  <div className="font-bold text-slate-900 dark:text-purple-50">{st.status}</div>
                  <p className="text-[11px] text-slate-600 dark:text-purple-200/80 mt-1 leading-relaxed">
                    {st.rule}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* SECTION 3: 7-STAGE AUDIT LIFECYCLE */}
      {activeSection === 'lifecycle' && (
        <section className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-4">
          <div className="pb-3 border-b border-slate-200/80 dark:border-purple-300/15">
            <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">
              7-Stage End-to-End Audit Lifecycle
            </h3>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
              Every engagement progresses from Stage 01 (Planning) through Stage 07 (Re-audit Cycle). Select any stage to jump directly to its workspace.
            </p>
          </div>

          <div className="divide-y divide-slate-200/75 dark:divide-purple-300/10 border border-slate-200/85 dark:border-purple-300/15 rounded-lg bg-white/60 dark:bg-white/[0.02]">
            {filteredLifecycleStages.map((stage) => (
              <div
                key={stage.id}
                className="p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 max-w-3xl">
                  <div className="w-9 h-9 rounded-md bg-purple-100/80 dark:bg-purple-500/20 text-[#492785] dark:text-purple-200 font-mono-tabular font-bold text-xs flex items-center justify-center shrink-0">
                    {stage.code}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-purple-50">
                        {stage.title}
                      </h4>
                      <span className="text-[11px] text-slate-500 dark:text-purple-300/75">
                        · {stage.subtitle}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-purple-200/85 mt-1 leading-relaxed">
                      {stage.description}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectLifecycleStage(stage.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/85 dark:bg-white/10 hover:bg-purple-50 dark:hover:bg-white/15 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-semibold text-[#492785] dark:text-purple-200 cursor-pointer whitespace-nowrap"
                >
                  <span>Open Stage {stage.code}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* SECTION 4: ROLE JOB CARDS */}
      {activeSection === 'job-cards' && (
        <section className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-purple-300/15">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">
                Role-Based Step-by-Step Job Cards
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Filter by role group to see day-to-day operational checklists and exact screen locations.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedJobCardId('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                  selectedJobCardId === 'all'
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-purple-500 dark:border-purple-500'
                    : 'bg-white/80 dark:bg-white/[0.05] text-slate-700 dark:text-purple-200 border-slate-300/85 dark:border-purple-300/20'
                }`}
              >
                All roles
              </button>
              {ROLE_JOB_CARDS.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setSelectedJobCardId(card.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                    selectedJobCardId === card.id
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-purple-500 dark:border-purple-500'
                      : 'bg-white/80 dark:bg-white/[0.05] text-slate-700 dark:text-purple-200 border-slate-300/85 dark:border-purple-300/20'
                  }`}
                >
                  {card.roleGroup}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredJobCards.map((card) => (
              <div
                key={card.id}
                className="p-4 rounded-lg border border-slate-200/85 dark:border-purple-300/15 bg-white/60 dark:bg-white/[0.03] flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-purple-50">
                      {card.roleGroup}
                    </div>
                    <div className="text-[11px] text-[#492785] dark:text-purple-300 font-medium mt-0.5">
                      Roles: {card.rolesIncluded.join(' · ')}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-purple-200/80 mt-1.5 leading-relaxed">
                      {card.primaryFocus}
                    </p>
                  </div>

                  <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10 border-t border-slate-200/80 dark:border-purple-300/15">
                    {card.steps.map((s) => (
                      <div key={s.step} className="py-2.5 text-xs">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-purple-50">{s.step}</span>
                          <span className="text-[11px] text-slate-500 dark:text-purple-300/75">{s.where}</span>
                        </div>
                        <p className="text-slate-600 dark:text-purple-200/85 mt-0.5 leading-relaxed">
                          {s.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-purple-300/10">
                  {card.modules.map((mod) => (
                    <button
                      key={mod.tab}
                      type="button"
                      onClick={() => onSelectTab(mod.tab)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/85 dark:bg-white/10 hover:bg-purple-50 dark:hover:bg-white/15 border border-slate-300/85 dark:border-purple-300/20 text-[11px] font-semibold text-[#492785] dark:text-purple-200 cursor-pointer"
                    >
                      <span>Open {mod.label}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {filteredJobCards.length === 0 && (
              <div className="lg:col-span-2 py-8 text-center text-xs text-slate-500 dark:text-purple-300/75">
                No role job cards match &ldquo;{searchQuery}&rdquo;. Try clearing your search filter.
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
