export type LifecycleStageId = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type MainTabId =
  | 'overview'
  | 'universe'
  | 'annual-plan'
  | 'timeline'
  | 'fieldwork'
  | 'my-audits'
  | 'issues'
  | 'readme'
  | 'master-data'
  | 'settings'
  | 'setup'
  | 'access'
  | 'profile';

export type EngagementSubTabId =
  | 'dashboard'
  | 'working-notes'
  | 'findings'
  | 'review'
  | 'auditee'
  | 'files'
  | 'report'
  | 'audit-trail';

export interface LifecycleStage {
  id: LifecycleStageId;
  code: string;
  title: string;
  subtitle: string;
  primaryTab: MainTabId;
  engagementSubTab?: EngagementSubTabId;
  description: string;
}

export const LIFECYCLE_STAGES: LifecycleStage[] = [
  {
    id: 1,
    code: '01',
    title: 'Planning & scheduling',
    subtitle: 'Universe, risk, annual plan',
    primaryTab: 'annual-plan',
    description: 'Risk assessment across the audit universe, annual plan budgeting, and timeline scheduling.',
  },
  {
    id: 2,
    code: '02',
    title: 'Fieldwork',
    subtitle: 'Notes, findings, review, files',
    primaryTab: 'fieldwork',
    engagementSubTab: 'working-notes',
    description: 'Walkthroughs, control testing, working note documentation, and supervisory reviews.',
  },
  {
    id: 3,
    code: '03',
    title: 'Findings & report',
    subtitle: 'Report, annex, approvals',
    primaryTab: 'fieldwork',
    engagementSubTab: 'report',
    description: 'Drafting audit observations, severity grading, exit conference, and CAE report approval.',
  },
  {
    id: 4,
    code: '04',
    title: 'Action plans',
    subtitle: 'Owners, updates, requests',
    primaryTab: 'fieldwork',
    engagementSubTab: 'auditee',
    description: 'Management responses, remediation action owners, target dates, and auditee commitments.',
  },
  {
    id: 5,
    code: '05',
    title: 'Issue monitoring',
    subtitle: 'Register, extensions, overdue',
    primaryTab: 'issues',
    description: 'Continuous tracking of open audit issues, extension requests, and overdue escalations.',
  },
  {
    id: 6,
    code: '06',
    title: 'Closure',
    subtitle: 'Evidence and validation',
    primaryTab: 'issues',
    description: 'Verification of management remediation evidence and formal closure sign-off by Internal Audit.',
  },
  {
    id: 7,
    code: '07',
    title: 'Re-audit cycle',
    subtitle: 'Next-cycle scheduling',
    primaryTab: 'universe',
    description: 'Post-closure risk recalibration and automatic next-cycle due date computation.',
  },
];

export interface UserProfile {
  id: string;
  name: string;
  email?: string;
  roleTitle: string;
  fullLabel: string;
  headerSubtitle: string;
  department: string;
  canApproveHead: boolean;
  canApproveIndependent: boolean;
  canApproveCAE: boolean;
  // ── BSSC V3 Security Fields ──────────────────────────────────────────────
  /** AL-4.3 / IA-1 */ employeeNumber?: string;
  /** AL-4.4        */ lastLoginDate?: string;        // ISO 8601
  /** AL-4.5        */ accountModifiedAt?: string;    // ISO 8601
  /** AL-4.7 / IA-1 */ accountStatus?: 'Active' | 'Inactive' | 'Deactivated';
  /** IA-8          */ failedLoginCount?: number;
  /** IA-9          */ isLocked?: boolean;
  /** PM-3          */ requiresPasswordChange?: boolean; // forced on first login
  /** PM-6          */ passwordLastChanged?: string;  // ISO 8601
  /** PM-5          */ passwordHistory?: string[];    // last 6 hashed passwords (simulated)
  /** IA-4          */ mfaEnabled?: boolean;
  /** IA-11         */ isPrivileged?: boolean;        // admin/root accounts for OCISO register
  /** Profile avatar */ avatarUrl?: string;
  /** Assigned scope */ scope?: string;
  /** Contact phone  */ phone?: string;
  /** Profile notes  */ bio?: string;
}

export const USERS: UserProfile[] = [
  {
    id: 'm-santos',
    name: 'M. Santos',
    email: 'm.santos@citysavings.com.ph',
    roleTitle: 'Chief Audit Executive (Internal Audit)',
    fullLabel: 'M. Santos – Chief Audit Executive (Internal Audit)',
    headerSubtitle: 'System administrator, Chief Audit Executive',
    department: 'Internal Audit',
    canApproveHead: true,
    canApproveIndependent: true,
    canApproveCAE: true,
    employeeNumber: 'EMP-001',
    lastLoginDate: '2026-11-06T07:00:00Z',
    accountModifiedAt: '2026-01-15T08:00:00Z',
    accountStatus: 'Active',
    failedLoginCount: 0,
    isLocked: false,
    requiresPasswordChange: false,
    passwordLastChanged: '2026-08-01T00:00:00Z',
    passwordHistory: [],
    mfaEnabled: true,
    isPrivileged: true,
  },
  {
    id: 'c-macahilig',
    name: 'Christian John Macahilig',
    email: 'christian.macahilig@citysavings.com.ph',
    roleTitle: 'Chief Audit Executive (Internal Audit)',
    fullLabel: 'Christian John Macahilig – Chief Audit Executive (Internal Audit)',
    headerSubtitle: 'System administrator, Chief Audit Executive',
    department: 'Internal Audit',
    canApproveHead: true,
    canApproveIndependent: true,
    canApproveCAE: true,
    employeeNumber: 'CSB-00001',
    lastLoginDate: '2026-11-10T02:19:06Z',
    accountModifiedAt: '2026-01-15T08:00:00Z',
    accountStatus: 'Active',
    failedLoginCount: 0,
    isLocked: false,
    requiresPasswordChange: false,
    passwordLastChanged: '2026-09-01T00:00:00Z',
    passwordHistory: [],
    mfaEnabled: true,
    isPrivileged: true,
  },
  {
    id: 'r-dizon',
    name: 'R. Dizon',
    email: 'r.dizon@citysavings.com.ph',
    roleTitle: 'Audit Division Head (Internal Audit)',
    fullLabel: 'R. Dizon – Audit Division Head (Internal Audit)',
    headerSubtitle: 'Audit Division Head',
    department: 'Internal Audit',
    canApproveHead: true,
    canApproveIndependent: true,
    canApproveCAE: false,
    employeeNumber: 'EMP-002',
    lastLoginDate: '2026-11-05T09:30:00Z',
    accountModifiedAt: '2026-01-15T08:00:00Z',
    accountStatus: 'Active',
    failedLoginCount: 0,
    isLocked: false,
    requiresPasswordChange: false,
    passwordLastChanged: '2026-07-20T00:00:00Z',
    passwordHistory: [],
    mfaEnabled: true,
    isPrivileged: true,
  },
  {
    id: 'a-villanueva',
    name: 'A. Villanueva',
    email: 'a.villanueva@citysavings.com.ph',
    roleTitle: 'Audit Supervisor (Internal Audit)',
    fullLabel: 'A. Villanueva – Audit Supervisor (Internal Audit)',
    headerSubtitle: 'Audit Supervisor',
    department: 'Internal Audit',
    canApproveHead: false,
    canApproveIndependent: true,
    canApproveCAE: false,
    employeeNumber: 'EMP-003',
    lastLoginDate: '2026-11-06T08:15:00Z',
    accountModifiedAt: '2026-01-15T08:00:00Z',
    accountStatus: 'Active',
    failedLoginCount: 0,
    isLocked: false,
    requiresPasswordChange: false,
    passwordLastChanged: '2026-09-10T00:00:00Z',
    passwordHistory: [],
    mfaEnabled: true,
    isPrivileged: false,
  },
  {
    id: 'p-mendoza',
    name: 'P. Mendoza',
    email: 'p.mendoza@citysavings.com.ph',
    roleTitle: 'Audit-in-Charge (Information Security)',
    fullLabel: 'P. Mendoza – Audit-in-Charge (Information Security)',
    headerSubtitle: 'Audit-in-Charge',
    department: 'Internal Audit',
    canApproveHead: false,
    canApproveIndependent: false,
    canApproveCAE: false,
    employeeNumber: 'EMP-004',
    lastLoginDate: '2026-11-04T14:00:00Z',
    accountModifiedAt: '2026-01-15T08:00:00Z',
    accountStatus: 'Active',
    failedLoginCount: 0,
    isLocked: false,
    requiresPasswordChange: false,
    passwordLastChanged: '2026-06-15T00:00:00Z',
    passwordHistory: [],
    mfaEnabled: true,
    isPrivileged: false,
  },
  {
    id: 'k-lim',
    name: 'K. Lim',
    email: 'k.lim@citysavings.com.ph',
    roleTitle: 'Assisting Auditor (Internal Audit)',
    fullLabel: 'K. Lim – Assisting Auditor (Internal Audit)',
    headerSubtitle: 'Assisting Auditor',
    department: 'Internal Audit',
    canApproveHead: false,
    canApproveIndependent: false,
    canApproveCAE: false,
    employeeNumber: 'EMP-005',
    lastLoginDate: '2026-11-05T11:45:00Z',
    accountModifiedAt: '2026-01-15T08:00:00Z',
    accountStatus: 'Active',
    failedLoginCount: 0,
    isLocked: false,
    requiresPasswordChange: false,
    passwordLastChanged: '2026-09-01T00:00:00Z',
    passwordHistory: [],
    mfaEnabled: false,
    isPrivileged: false,
  },
  {
    id: 'e-navarro',
    name: 'E. Navarro',
    email: 'e.navarro@citysavings.com.ph',
    roleTitle: 'VP, Head of IT & CISO (IT & Information Security)',
    fullLabel: 'E. Navarro – VP, Head of IT & CISO (IT & Information Security)',
    headerSubtitle: 'Issue Owner (auditee)',
    department: 'IT & Information Security',
    canApproveHead: false,
    canApproveIndependent: false,
    canApproveCAE: false,
    employeeNumber: 'EMP-006',
    lastLoginDate: '2026-10-30T10:00:00Z',
    accountModifiedAt: '2026-01-15T08:00:00Z',
    accountStatus: 'Active',
    failedLoginCount: 0,
    isLocked: false,
    requiresPasswordChange: false,
    passwordLastChanged: '2026-05-01T00:00:00Z',
    passwordHistory: [],
    mfaEnabled: false,
    isPrivileged: false,
  },
  {
    id: 'g-soriano',
    name: 'G. Soriano',
    email: 'g.soriano@citysavings.com.ph',
    roleTitle: 'AVP, Loan Operations (Loan Release & Disbursement)',
    fullLabel: 'G. Soriano – AVP, Loan Operations (Loan Release & Disbursement)',
    headerSubtitle: 'Issue Owner (auditee)',
    department: 'Loan Release & Disbursement',
    canApproveHead: false,
    canApproveIndependent: false,
    canApproveCAE: false,
    employeeNumber: 'EMP-007',
    lastLoginDate: '2026-10-28T09:00:00Z',
    accountModifiedAt: '2026-01-15T08:00:00Z',
    accountStatus: 'Active',
    failedLoginCount: 0,
    isLocked: false,
    requiresPasswordChange: false,
    passwordLastChanged: '2026-04-15T00:00:00Z',
    passwordHistory: [],
    mfaEnabled: false,
    isPrivileged: false,
  },
];

export type RiskLevel = 'Critical' | 'High' | 'Medium' | 'Low';
export type AuditRiskLevel = 'High' | 'Medium' | 'Low';
export type AuditStatus = string;

export interface AuditDivisionRiskScale {
  id: string;
  name: string;
  minScore?: number;
  maxScore?: number;
  highMinScore: number;
  mediumMinScore: number;
  highCycleMonths: number;
  mediumCycleMonths: number;
  lowCycleMonths: number;
  highFieldworkWeeks: number;
  mediumFieldworkWeeks: number;
  lowFieldworkWeeks: number;
  addedBy?: string;
  modifiedBy?: string;
  modifiedAt?: string;
}

export interface AuditorDivisionAssignment {
  auditorEmail: string;
  auditorName: string;
  divisionIds: string[];
  limitAccessToDivisions: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export type WorkingNoteStatus =
  | 'Draft'
  | 'For head review'
  | 'Returned'
  | 'Returned by head'
  | 'For independent review'
  | 'Returned by reviewer'
  | 'Cleared';

export interface WorkingNoteVersion {
  version: number;
  at: string;
  by: string;
  action: string;
  procedure: string;
  conclusion: string;
  observations?: string;
  status: string;
  hasException?: boolean;
}

export interface WorkingNoteComment {
  id: string;
  at: string;
  by: string;
  role: string;
  text: string;
  visibility?: 'Internal' | 'Shared with auditee';
  parentId?: string;
  editedAt?: string;
  reactions?: Record<string, string[]>;
}

export interface WorkingNoteAttachment {
  id: string;
  ref: string;
  fileId?: string;
  name: string;
  size?: string;
  uploadedAt: string;
  uploadedBy: string;
}

export interface WorkingNoteTemplate {
  id: string;
  name: string;
  controlArea: string;
  testObjective?: string;
  scope?: string;
  sampling?: string;
  dataSource?: string;
  policyReference?: string;
  testingProcedure: string;
  observations?: string;
  conclusion?: string;
  createdBy?: string;
  updatedAt?: string;
}

export interface WorkingNote {
  id: string;
  ref: string;
  title: string;
  controlArea: string;
  author: string;
  status: WorkingNoteStatus;
  hasException: boolean;
  updatedAt: string;
  testObjective?: string;
  scope?: string;
  sampling?: string;
  dataSource?: string;
  policyReference?: string;
  auditeeComments?: string;
  testingProcedure: string;
  observations?: string;
  conclusion: string;
  reviewerComments?: string;
  shared?: boolean;
  sharedAt?: string;
  sharedBy?: string;
  versions?: WorkingNoteVersion[];
  comments?: WorkingNoteComment[];
  attachments?: WorkingNoteAttachment[];
  addedBy?: string;
  modifiedBy?: string;
  modifiedAt?: string;
}

export interface FindingActionPlan {
  id: string;
  description: string;
  issueOwnerAccountable: string;
  actionOwnerResponsible: string;
  startDate?: string;
  targetDate: string;
  status: 'Open' | 'In progress' | 'Completed';
}

export interface AuditFinding {
  id: string;
  ref: string;
  title: string;
  severity: string;
  category?: string;
  condition: string;
  criteria: string;
  cause: string;
  effect: string;
  recommendation: string;
  owner: string;
  targetDate: string;
  status: 'Open' | 'Action plan submitted' | 'In remediation' | 'Validated & Closed';
  linkedNoteRef: string;
  isRecurring?: boolean;
  priorFindingRef?: string;
  actionPlan?: string;
  actionPlans?: FindingActionPlan[];
  addedBy?: string;
  modifiedBy?: string;
  modifiedAt?: string;
}

export interface TimelineActivity {
  id: string;
  name: string;
  roleResponsible: string;
  dueDate: string;
  completedDate?: string;
  status: 'Completed' | 'Past due' | 'Pending';
  stageId: LifecycleStageId;
}

export interface EngagementMilestone {
  id: string;
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  owner: string;
  stageId: LifecycleStageId;
  done: boolean;
  doneAt?: string;
}

export type EngagementTeamRole =
  | 'Engagement supervisor'
  | 'Audit-in-charge'
  | 'Staff auditor'
  | 'IT auditor'
  | 'Subject-matter expert';

export interface EngagementTeamMember {
  name: string;
  role: EngagementTeamRole;
  hours: number;
  indep: boolean;
  indepDate?: string;
}

export type PreFieldworkDocKey = 'NL' | 'TA' | 'TL' | 'DRL';
export type PreFieldworkDocStatus = 'Draft' | 'For signature' | 'Signed' | 'Sent';

export interface PreFieldworkDoc {
  key: PreFieldworkDocKey;
  label: string;
  status: PreFieldworkDocStatus;
  signer?: string;
  signedAt?: string;
  sentAt?: string;
  sentTo?: string;
  drlDue?: string;
  drlItems?: string[];
  notes?: string;
  /** Cockpit document fields */
  notedBy?: string;
  issueDate?: string;
  subject?: string;
  /** Custom wording; when empty the default template is used. */
  bodyText?: string;
}

export interface DocumentRequestMessage {
  id: string;
  at: string;
  by: string;
  role: string;
  text: string;
}

export interface EngagementDocumentRequest {
  id: string;
  title: string;
  source?: string;
  requestedAt: string;
  requestedBy: string;
  dueDate: string;
  status: 'Requested' | 'Submitted' | 'Returned' | 'Accepted' | 'Not applicable';
  fileIds: string[];
  messages: DocumentRequestMessage[];
}

export interface EngagementRescheduleEntry {
  id: string;
  at: string;
  by: string;
  oldStart: string;
  oldEnd: string;
  newStart: string;
  newEnd: string;
  reason: string;
  newStatus?: string;
}

export interface ReportWorkflowFindingEntry {
  findingId: string;
  included: boolean;
  exclusionReason?: string;
}

export interface EngagementTeamSection {
  id: string;
  title: string;
  notes?: string;
  memberNames?: string[];
}

export interface EngagementRevisionRequest {
  id: string;
  requestedAt: string;
  requestedBy: string;
  reason: string;
  newStart?: string;
  newEnd?: string;
  newBudgetedHours?: number;
  newStatus?: 'Planned' | 'Scheduled' | 'In progress' | 'Deferred' | 'Cancelled';
  status: 'Pending' | 'Approved' | 'Rejected';
  decidedAt?: string;
  decidedBy?: string;
  decisionNote?: string;
}

export interface ReportSectionComment {
  id: string;
  sectionKey: string;
  sectionLabel: string;
  by: string;
  role: string;
  at: string;
  text: string;
  resolved?: boolean;
}

export interface ReportAnnex {
  id: string;
  label: string;
  title: string;
  content: string;
  fileRef?: string;
  fileName?: string;
  createdAt: string;
  createdBy: string;
}

export interface EngagementReportWorkflow {
  includedFindings: Record<string, { included: boolean; exclusionReason?: string }>;
  leadReturnNote?: string;
  caeReturnNote?: string;
  submittedAt?: string;
  submittedBy?: string;
  leadApprovedAt?: string;
  leadApprovedBy?: string;
  caeApprovedAt?: string;
  caeApprovedBy?: string;
  issuedFileId?: string;
  sectionComments?: ReportSectionComment[];
  customAnnexes?: ReportAnnex[];
}

export interface AuditFile {
  id: string;
  name: string;
  folder: string;
  size: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface ActivityLogItem {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  detail?: string;
}

export interface AuditEngagement {
  id: string;
  ref: string;
  year: number;
  title: string;
  category: string;
  department: string;
  auditDivisionId?: string;
  entityName: string;
  likelihood: number;
  impact: number;
  riskScore: number;
  riskLevel: AuditRiskLevel;
  lead: string;
  headReviewer: string;
  independentReviewer: string;
  startDate: string;
  endDate: string;
  objectives?: string;
  scope?: string;
  criteria?: string;
  addresseeName?: string;
  addresseeTitle?: string;
  copyFurnished?: string;
  durationDays: number;
  budgetedHours: number;
  status: AuditStatus;
  readyRatio: string;
  lifecycleStage: LifecycleStageId;
  fieldworkPct: number;
  fieldworkDayCurrent: number;
  fieldworkDayTotal: number;
  workingNotes: WorkingNote[];
  findings: AuditFinding[];
  timelineActivities: TimelineActivity[];
  files: AuditFile[];
  activityLog: ActivityLogItem[];
  reportStatus: 'Draft' | 'Submitted to Lead' | 'Returned by lead' | 'Approved by Lead' | 'Returned by CAE' | 'Approved by CAE';
  reportRating?: string;
  reportRef: string;
  executiveSummary: string;
  complexity?: string;
  cycleOf?: string;
  teamMembers?: EngagementTeamMember[];
  teamSections?: EngagementTeamSection[];
  workflowMilestones?: EngagementMilestone[];
  preFieldworkDocs?: Record<PreFieldworkDocKey, PreFieldworkDoc>;
  documentRequests?: EngagementDocumentRequest[];
  auditeeContacts?: string[];
  rescheduleHistory?: EngagementRescheduleEntry[];
  revisionRequests?: EngagementRevisionRequest[];
  baselineSnapshot?: {
    lockedAt: string;
    lockedBy: string;
    startDate: string;
    endDate: string;
    budgetedHours: number;
    status: string;
  };
  reportWorkflow?: EngagementReportWorkflow;
  addedBy?: string;
  modifiedBy?: string;
  modifiedAt?: string;
}

const PRIMARY_ENGAGEMENTS: AuditEngagement[] = [
  {
    id: 'aud-2026-001',
    ref: 'AUD-2026-001',
    year: 2026,
    title: 'APDS Remittance Reconciliation Audit',
    category: 'Financial',
    department: 'Financial & Remittance Operations',
    entityName: 'APDS remittance reconciliation',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    lead: 'A. Villanueva',
    headReviewer: 'M. Santos',
    independentReviewer: 'K. Lim',
    startDate: '2 Feb',
    endDate: '13 Mar 2026',
    durationDays: 40,
    budgetedHours: 360,
    status: 'Closed',
    readyRatio: '5/9 ready',
    lifecycleStage: 6,
    fieldworkPct: 100,
    fieldworkDayCurrent: 40,
    fieldworkDayTotal: 40,
    reportStatus: 'Approved by CAE',
    reportRef: 'IA-2026-001-RPT',
    executiveSummary:
      'Audit of the Automatic Payroll Deduction System (APDS) monthly billing and remittance reconciliation with DepEd regional payroll units.',
    workingNotes: [
      {
        id: 'wn-101',
        ref: 'WN-001',
        title: 'DepEd Regional billing tape vs Core Banking posting',
        controlArea: 'Remittance Suspense Clearing',
        author: 'A. Villanueva',
        status: 'Cleared',
        hasException: true,
        updatedAt: '24 Feb 2026, 11:30',
        testingProcedure: 'Reconciled 12 regional billing tapes against General Ledger suspense account 2041-09.',
        conclusion: 'Unmatched items aged > 90 days totaled PHP 4.2M due to delayed employee station code updates.',
      },
      {
        id: 'wn-102',
        ref: 'WN-002',
        title: 'Over-deduction refund processing timeliness',
        controlArea: 'Borrower Refund Controls',
        author: 'A. Villanueva',
        status: 'Cleared',
        hasException: false,
        updatedAt: '5 Mar 2026, 16:00',
        testingProcedure: 'Sampled 45 teacher refund vouchers processed in Q1 2026.',
        conclusion: 'All refunds processed within the 5-business-day SLA with dual-officer approval.',
      },
    ],
    findings: [
      {
        id: 'fnd-101',
        ref: 'ISS-2026-001',
        title: 'Long-outstanding APDS variance items (>90 days)',
        severity: 'High',
        condition: 'Suspense items from Region IV-A and NCR remained unposted for over 90 days.',
        criteria: 'Bank Accounting Policy FIN-08 requires full clearing of remittance suspense accounts within 15 days.',
        cause: 'Manual CSV format conversion errors when DepEd division codes change.',
        effect: 'Temporary misstatement of borrower delinquency buckets.',
        recommendation: 'Deploy automated division-code mapping validator prior to batch ingestion.',
        owner: 'R. Bautista (Operations)',
        targetDate: '30 Sept 2026',
        status: 'In remediation',
        linkedNoteRef: 'WN-001',
      },
      {
        id: 'fnd-102',
        ref: 'ISS-2026-002',
        title: 'Manual adjustments without dual sign-off',
        severity: 'Medium',
        condition: '14 sundry suspense adjustment entries were posted with single-user credentials.',
        criteria: 'Operations Control Manual §2.3 mandates maker-checker sign-off on all GL adjustments.',
        cause: 'Supervisor override queue bypassed during month-end cutoff.',
        effect: 'Elevated risk of unauthorized suspense clearing.',
        recommendation: 'Enforce strict dual-control workflow in Temenos T24.',
        owner: 'R. Bautista (Operations)',
        targetDate: '30 Sept 2026',
        status: 'Action plan submitted',
        linkedNoteRef: 'WN-001',
      },
    ],
    timelineActivities: [
      {
        id: 'ta-101',
        name: 'Notification letter sent to auditee',
        roleResponsible: 'Chief Audit Executive',
        dueDate: '26 Jan 2026',
        completedDate: '25 Jan 2026',
        status: 'Completed',
        stageId: 1,
      },
      {
        id: 'ta-102',
        name: 'Fieldwork & sample testing',
        roleResponsible: 'Audit-in-charge',
        dueDate: '28 Feb 2026',
        completedDate: '27 Feb 2026',
        status: 'Completed',
        stageId: 2,
      },
      {
        id: 'ta-103',
        name: 'Final audit report signed',
        roleResponsible: 'Chief Audit Executive',
        dueDate: '13 Mar 2026',
        completedDate: '12 Mar 2026',
        status: 'Completed',
        stageId: 3,
      },
    ],
    files: [
      {
        id: 'fl-101',
        name: 'IA-2026-001-RPT_APDS_Reconciliation_Final.pdf',
        folder: 'Final report',
        size: '845 KB',
        uploadedBy: 'A. Villanueva',
        uploadedAt: '12 Mar 2026, 15:10',
      },
    ],
    activityLog: [
      {
        id: 'act-101',
        timestamp: '13 Mar 2026, 14:22',
        actor: 'M. Santos',
        action: 'Engagement closed & archived',
        detail: 'Final report issued. Next cycle scheduled for Sept 2026.',
      },
    ],
  },
  {
    id: 'aud-2026-002',
    ref: 'AUD-2026-002',
    year: 2026,
    title: 'Core Banking Privileged Access Review',
    category: 'Information security',
    department: 'IT & Information Security',
    entityName: 'Core Banking – privileged access management',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    lead: 'J. Reyes',
    headReviewer: 'M. Santos',
    independentReviewer: 'P. Mendoza',
    startDate: '16 Mar',
    endDate: '24 Apr 2026',
    durationDays: 40,
    budgetedHours: 280,
    status: 'Closed',
    readyRatio: '5/9 ready',
    lifecycleStage: 6,
    fieldworkPct: 100,
    fieldworkDayCurrent: 40,
    fieldworkDayTotal: 40,
    reportStatus: 'Approved by CAE',
    reportRef: 'IA-2026-002-RPT',
    executiveSummary:
      'Review of privileged database and application administrator accounts on the Core Banking System, PAM vaulting, and emergency break-glass logs.',
    workingNotes: [
      {
        id: 'wn-201',
        ref: 'WN-001',
        title: 'Dormant privileged accounts & quarterly recertification',
        controlArea: 'Identity Governance',
        author: 'J. Reyes',
        status: 'Cleared',
        hasException: false,
        updatedAt: '10 Apr 2026, 11:00',
        testingProcedure: 'Cross-checked active DBA and sysadmin profiles against HR separation list.',
        conclusion: 'All separated personnel revoked within 4 hours of exit.',
      },
    ],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [
      {
        id: 'act-201',
        timestamp: '24 Apr 2026, 17:00',
        actor: 'M. Santos',
        action: 'IA-2026-002-RPT Final report approved and engagement closed',
      },
    ],
  },
  {
    id: 'aud-2026-003',
    ref: 'AUD-2026-003',
    year: 2026,
    title: 'Teacher Salary Loan Origination Audit',
    category: 'Credit review',
    department: 'Credit & Underwriting',
    entityName: 'Teacher salary loan application (APDS)',
    likelihood: 4,
    impact: 5,
    riskScore: 20,
    riskLevel: 'High',
    lead: 'A. Villanueva',
    headReviewer: 'M. Santos',
    independentReviewer: 'K. Lim',
    startDate: '27 Apr',
    endDate: '5 Jun 2026',
    durationDays: 40,
    budgetedHours: 300,
    status: 'Closed',
    readyRatio: '5/9 ready',
    lifecycleStage: 6,
    fieldworkPct: 100,
    fieldworkDayCurrent: 40,
    fieldworkDayTotal: 40,
    reportStatus: 'Approved by CAE',
    reportRef: 'IA-2026-003-RPT',
    executiveSummary:
      'Evaluation of net take-home pay (NTHP) verification, DepEd payslip authenticity checks, and credit scoring overrides.',
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [],
  },
  {
    id: 'aud-2026-004',
    ref: 'AUD-2026-004',
    year: 2026,
    title: 'AML Transaction Monitoring & STR Filing Review',
    category: 'Compliance',
    department: 'Compliance & AML',
    entityName: 'AML transaction monitoring & STR filing',
    likelihood: 5,
    impact: 4,
    riskScore: 20,
    riskLevel: 'High',
    lead: 'K. Lim',
    headReviewer: 'M. Santos',
    independentReviewer: 'A. Villanueva',
    startDate: '15 Jun',
    endDate: '24 Jul 2026',
    durationDays: 30,
    budgetedHours: 240,
    status: 'Closed',
    readyRatio: '5/9 ready',
    lifecycleStage: 6,
    fieldworkPct: 100,
    fieldworkDayCurrent: 30,
    fieldworkDayTotal: 30,
    reportStatus: 'Approved by CAE',
    reportRef: 'IA-2026-004-RPT',
    executiveSummary: 'Assessment of AML alert disposition timeliness and AMLC portal STR submission controls.',
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [],
  },
  {
    id: 'aud-2026-005',
    ref: 'AUD-2026-005',
    year: 2026,
    title: 'Cash Card Loan Release Audit',
    category: 'Operations',
    department: 'Operations',
    entityName: 'Cash card issuance & loan disbursement',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    lead: 'K. Lim',
    headReviewer: 'M. Santos',
    independentReviewer: 'A. Villanueva',
    startDate: '10 Aug',
    endDate: '18 Sept 2026',
    durationDays: 26,
    budgetedHours: 220,
    status: 'Reporting',
    readyRatio: '4/9 ready',
    lifecycleStage: 3,
    fieldworkPct: 35,
    fieldworkDayCurrent: 9,
    fieldworkDayTotal: 26,
    reportStatus: 'Submitted to Lead',
    reportRef: 'IA-2026-005-RPT',
    executiveSummary:
      'Audit of instant cash card embossing, PIN mailer custody, and automated loan proceeds crediting across 18 regional branches.',
    workingNotes: [
      {
        id: 'wn-501',
        ref: 'WN-001',
        title: 'Cash card inventory & dual custody check',
        controlArea: 'Physical Card Inventory',
        author: 'K. Lim',
        status: 'For head review',
        hasException: true,
        updatedAt: '28 Aug 2026, 16:00',
        testingProcedure: 'Conducted surprise count of blank cash card stock at Cebu and Davao regional hubs.',
        conclusion: 'Variance of 12 spoiled cards not logged in destruction register.',
      },
      {
        id: 'wn-502',
        ref: 'WN-002',
        title: 'Disbursement batch file checksum verification',
        controlArea: 'Loan Proceeds Crediting',
        author: 'K. Lim',
        status: 'Cleared',
        hasException: false,
        updatedAt: '16 Sept 2026, 11:00',
        testingProcedure: 'Reviewed automated SFTP transfer logs between Loan Origination and Switch.',
        conclusion: 'SHA-256 checksum validation operating effectively.',
      },
    ],
    findings: [
      {
        id: 'fnd-501',
        ref: 'FND-2026-005-01',
        title: 'Cash card inventory discrepancy at 2 branches',
        severity: 'High',
        condition: '12 embossing-jammed plastics were kept in an unlocked drawer rather than perforated and logged.',
        criteria: 'Card Operations Manual §3.4 requires immediate perforation and dual-custody logging of spoiled plastics.',
        cause: 'Lack of standardized daily reconciliation sheet at regional embossing desks.',
        effect: 'Risk of unauthorized card encoding or misappropriation.',
        recommendation: 'Enforce end-of-day automated hopper count reconciliation against system issuance logs.',
        owner: 'G. Soriano (VP Branch Operations)',
        targetDate: '25 Oct 2026',
        status: 'Action plan submitted',
        linkedNoteRef: 'WN-001',
      },
    ],
    timelineActivities: [],
    files: [],
    activityLog: [
      {
        id: 'act-501',
        timestamp: '18 Sept 2026, 16:40',
        actor: 'K. Lim',
        action: 'Draft report IA-2026-005-RPT submitted for review',
      },
    ],
  },
  {
    id: 'aud-2026-006',
    ref: 'AUD-2026-006',
    year: 2026,
    title: 'Mobile Banking Application Security Review',
    category: 'Information security',
    department: 'Information security',
    entityName: 'Mobile Banking App – application security',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    lead: 'P. Mendoza',
    headReviewer: 'M. Santos',
    independentReviewer: 'Not needed',
    startDate: '14 Sept',
    endDate: '23 Oct 2026',
    durationDays: 26,
    budgetedHours: 320,
    status: 'Reporting',
    readyRatio: '3/9 ready',
    lifecycleStage: 3,
    fieldworkPct: 58,
    fieldworkDayCurrent: 15,
    fieldworkDayTotal: 26,
    reportStatus: 'Approved by CAE',
    reportRef: 'IA-2026-006-RPT',
    executiveSummary:
      'Comprehensive application security assessment of the Silangan Teachers Mobile Banking App v4.2 covering OTP authentication, device binding, session lifecycle, and API rate limiting.',
    workingNotes: [
      {
        id: 'wn-001',
        ref: 'WN-001',
        title: 'API gateway TLS & certificate pinning verification',
        controlArea: 'Network & Transport Security',
        author: 'P. Mendoza',
        status: 'Cleared',
        hasException: false,
        updatedAt: '18 Sept 2026, 14:20',
        testingProcedure: 'Inspected TLS 1.3 cipher suites and tested mobile binary against MITM proxy with self-signed root CA.',
        conclusion: 'Certificate pinning properly rejects untrusted certificates on both iOS and Android builds.',
      },
      {
        id: 'wn-002',
        ref: 'WN-002',
        title: 'API rate-limiting and credential-stuffing test',
        controlArea: 'Authentication & Identity',
        author: 'P. Mendoza',
        status: 'For head review',
        hasException: true,
        updatedAt: '28 Sept 2026, 17:45',
        testingProcedure: 'Performed replay testing on SMS OTP validation endpoint and tested multi-device registration flow.',
        conclusion: 'Exception noted: OTP remains valid for 10 minutes without brute-force lockout after 5 failed attempts.',
      },
      {
        id: 'wn-003',
        ref: 'WN-003',
        title: 'Session timeout and logout',
        controlArea: 'Session Management',
        author: 'P. Mendoza',
        status: 'For independent review',
        hasException: true,
        updatedAt: '25 Sept 2026, 10:00',
        testingProcedure: 'Tested JWT access token revocation upon explicit user logout and background inactivity timer.',
        conclusion: 'Exception noted: Server-side JWT remains active for 30 minutes after client-side logout.',
      },
      {
        id: 'wn-004',
        ref: 'WN-004',
        title: 'Biometric fallback & local keychain storage check',
        controlArea: 'Data at Rest on Device',
        author: 'J. Reyes',
        status: 'Cleared',
        hasException: true,
        updatedAt: '28 Sept 2026, 16:45',
        testingProcedure: 'Analyzed Android SharedPreferences and iOS Keychain flags on rooted/jailbroken test handsets.',
        conclusion: 'Minor exception noted on masked account number caching in local diagnostic logs.',
      },
    ],
    findings: [
      {
        id: 'fnd-001',
        ref: 'FND-2026-006-01',
        title: 'OTP brute-force lockout not enforced on Mobile Banking API',
        severity: 'Critical',
        condition: 'The /api/v2/auth/verify-otp endpoint permits unlimited consecutive guesses within the 10-minute OTP window.',
        criteria: 'OWASP MASVS-AUTH-2 & BSP Circular 982 require strict throttling after 3–5 invalid authentication attempts.',
        cause: 'WAF rate-limiting rule was bypassed during the August API gateway migration.',
        effect: 'Susceptible to automated 6-digit OTP enumeration attacks.',
        recommendation: 'Enforce a hard lockout after 5 failed attempts and shorten OTP validity to 180 seconds.',
        owner: 'E. Navarro (IT)',
        targetDate: '15 Nov 2026',
        status: 'In remediation',
        linkedNoteRef: 'WN-002',
      },
      {
        id: 'fnd-002',
        ref: 'FND-2026-006-02',
        title: 'JWT session tokens not invalidated server-side on logout',
        severity: 'High',
        condition: 'Access tokens issued to mobile clients are not added to a Redis deny-list when the user logs out.',
        criteria: 'Bank InfoSec Standard §4.2 requires immediate session invalidation upon user termination.',
        cause: 'Stateless token validation was deployed without a token revocation cache.',
        effect: 'Compromised tokens captured on shared devices can be replayed for unauthorized fund transfers.',
        recommendation: 'Implement a short-lived Redis token revocation list and reduce access token TTL to 5 minutes.',
        owner: 'E. Navarro (IT)',
        targetDate: '30 Nov 2026',
        status: 'Action plan submitted',
        linkedNoteRef: 'WN-003',
      },
      {
        id: 'fnd-003',
        ref: 'FND-2026-006-03',
        title: 'Verbose stack traces and unmasked account identifiers in crash logs',
        severity: 'Medium',
        condition: 'Local crash log buffer writes unmasked savings account numbers when network timeouts occur.',
        criteria: 'Bank Data Privacy Manual §7.1 prohibits cleartext PII/PAN in diagnostic logs.',
        cause: 'Debug logger interceptor left enabled in production release configuration.',
        effect: 'Potential exposure of customer account numbers if device is compromised.',
        recommendation: 'Strip sensitive payload fields in the global error handler before writing local crash logs.',
        owner: 'C. Bautista (Mobile Lead)',
        targetDate: '15 Dec 2026',
        status: 'Open',
        linkedNoteRef: 'WN-004',
      },
    ],
    timelineActivities: [
      {
        id: 'ta-1',
        name: 'Notification letter sent to auditee',
        roleResponsible: 'Chief Audit Executive',
        dueDate: '31 Aug 2026',
        status: 'Past due',
        stageId: 1,
      },
      {
        id: 'ta-2',
        name: 'Engagement team memo signed',
        roleResponsible: 'Chief Audit Executive',
        dueDate: '4 Sept 2026',
        completedDate: '3 Sept 2026',
        status: 'Completed',
        stageId: 1,
      },
      {
        id: 'ta-3',
        name: 'Engagement planning & work programme',
        roleResponsible: 'Audit-in-charge',
        dueDate: '11 Sept 2026',
        status: 'Past due',
        stageId: 1,
      },
      {
        id: 'ta-4',
        name: 'Opening meeting with auditee',
        roleResponsible: 'Audit-in-charge',
        dueDate: '14 Sept 2026',
        completedDate: '14 Sept 2026',
        status: 'Completed',
        stageId: 2,
      },
      {
        id: 'ta-5',
        name: 'Walkthrough & control testing execution',
        roleResponsible: 'Audit-in-charge',
        dueDate: '25 Sept 2026',
        status: 'Past due',
        stageId: 2,
      },
      {
        id: 'ta-6',
        name: 'Working notes supervisory review',
        roleResponsible: 'Chief Audit Executive',
        dueDate: '29 Sept 2026',
        status: 'Past due',
        stageId: 2,
      },
      {
        id: 'ta-7',
        name: 'Exit conference & draft findings walk-through',
        roleResponsible: 'Audit-in-charge',
        dueDate: '30 Sept 2026',
        completedDate: '30 Sept 2026',
        status: 'Completed',
        stageId: 3,
      },
      {
        id: 'ta-8',
        name: 'Final audit report approval & issuance',
        roleResponsible: 'Chief Audit Executive',
        dueDate: '12 Oct 2026',
        status: 'Pending',
        stageId: 3,
      },
      {
        id: 'ta-9',
        name: 'Auditee action plan sign-off',
        roleResponsible: 'Auditee Head',
        dueDate: '23 Oct 2026',
        status: 'Pending',
        stageId: 4,
      },
    ],
    files: [
      {
        id: 'fl-1',
        name: 'IA-2026-006-RPT_Final_audit_report.docx',
        folder: 'Final report',
        size: '40 KB',
        uploadedBy: 'M. Santos',
        uploadedAt: '1 Oct 2026, 13:06',
      },
      {
        id: 'fl-2',
        name: 'OTP_BurpSuite_Replay_Capture_Evidence.pdf',
        folder: 'Working paper evidence',
        size: '1.8 MB',
        uploadedBy: 'P. Mendoza',
        uploadedAt: '22 Sept 2026, 09:54',
      },
      {
        id: 'fl-3',
        name: 'JWT_Session_Revocation_Trace_Logs.txt',
        folder: 'Working paper evidence',
        size: '112 KB',
        uploadedBy: 'P. Mendoza',
        uploadedAt: '25 Sept 2026, 09:48',
      },
    ],
    activityLog: [
      {
        id: 'act-1',
        timestamp: '1 Oct 2026, 13:06',
        actor: 'M. Santos',
        action: 'File uploaded',
        detail: 'Final report / IA-2026-006-RPT_Final_audit_report.docx (40 KB)',
      },
      {
        id: 'act-2',
        timestamp: '1 Oct 2026, 13:06',
        actor: 'M. Santos',
        action: 'IA-2026-006-RPT Final report approved by CAE',
      },
      {
        id: 'act-3',
        timestamp: '1 Oct 2026, 13:06',
        actor: 'P. Mendoza',
        action: 'IA-2026-006-RPT Report approved by engagement lead',
      },
      {
        id: 'act-4',
        timestamp: '1 Oct 2026, 13:04',
        actor: 'M. Santos',
        action: 'IA-2026-006-RPT Report submitted to engagement lead',
        detail: 'To P. Mendoza',
      },
      {
        id: 'act-5',
        timestamp: '1 Oct 2026, 12:53',
        actor: 'M. Santos',
        action: 'IA-2026-006-RPT Report saved',
      },
    ],
  },
  {
    id: 'aud-2026-007',
    ref: 'AUD-2026-007',
    year: 2026,
    title: 'Davao Branch Operations & Cash Audit',
    category: 'Branch audit',
    department: 'Branch Banking',
    entityName: 'Davao Branch',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    lead: 'K. Lim',
    headReviewer: 'M. Santos',
    independentReviewer: 'A. Villanueva',
    startDate: '19 Oct',
    endDate: '27 Nov 2026',
    durationDays: 26,
    budgetedHours: 200,
    status: 'Scheduled',
    readyRatio: '2/9 ready',
    lifecycleStage: 1,
    fieldworkPct: 0,
    fieldworkDayCurrent: 0,
    fieldworkDayTotal: 26,
    reportStatus: 'Draft',
    reportRef: 'IA-2026-007-RPT',
    executiveSummary: 'Scheduled surprise cash count, vault dual-control verification, and teller operations audit at Davao Branch.',
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [],
  },
  {
    id: 'aud-2026-008',
    ref: 'AUD-2026-008',
    year: 2026,
    title: 'Treasury Liquidity & Reserve Management Audit',
    category: 'Financial',
    department: 'Treasury & Markets',
    entityName: 'Treasury – liquidity & BSP reserve management',
    likelihood: 4,
    impact: 5,
    riskScore: 20,
    riskLevel: 'High',
    lead: 'A. Villanueva',
    headReviewer: 'M. Santos',
    independentReviewer: 'K. Lim',
    startDate: '2 Nov',
    endDate: '11 Dec 2026',
    durationDays: 26,
    budgetedHours: 240,
    status: 'Planned',
    readyRatio: '0/9 ready',
    lifecycleStage: 1,
    fieldworkPct: 0,
    fieldworkDayCurrent: 0,
    fieldworkDayTotal: 26,
    reportStatus: 'Draft',
    reportRef: 'IA-2026-008-RPT',
    executiveSummary: 'Annual review of liquidity coverage ratio (LCR), single borrower limit, and BSP reserve compliance.',
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [],
  },
  {
    id: 'aud-2027-001',
    ref: 'AUD-2027-001',
    year: 2026,
    title: 'APDS remittance reconciliation',
    category: 'Operations',
    department: 'Operations',
    entityName: 'APDS remittance reconciliation',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    lead: 'A. Villanueva',
    headReviewer: 'M. Santos',
    independentReviewer: 'K. Lim',
    startDate: '28 Sept',
    endDate: '30 Oct 2026',
    durationDays: 24,
    budgetedHours: 240,
    status: 'Planned',
    readyRatio: '0/9 ready',
    lifecycleStage: 1,
    fieldworkPct: 0,
    fieldworkDayCurrent: 0,
    fieldworkDayTotal: 24,
    reportStatus: 'Draft',
    reportRef: 'IA-2027-001-RPT',
    executiveSummary: 'Second-semester 6-month cyclical re-audit of APDS remittance reconciliation.',
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [],
  },
  {
    id: 'aud-2027-002',
    ref: 'AUD-2027-002',
    year: 2026,
    title: 'APDS deduction file generation',
    category: 'Operations',
    department: 'Operations',
    entityName: 'APDS deduction file generation & transmission',
    likelihood: 4,
    impact: 5,
    riskScore: 20,
    riskLevel: 'High',
    lead: 'B. Tolentino',
    headReviewer: 'M. Santos',
    independentReviewer: 'A. Villanueva',
    startDate: '28 Sept',
    endDate: '30 Oct 2026',
    durationDays: 24,
    budgetedHours: 240,
    status: 'Planned',
    readyRatio: '0/9 ready',
    lifecycleStage: 1,
    fieldworkPct: 0,
    fieldworkDayCurrent: 0,
    fieldworkDayTotal: 24,
    reportStatus: 'Draft',
    reportRef: 'IA-2027-002-RPT',
    executiveSummary: 'Cyclical audit of monthly APDS billing tape generation and checksum controls.',
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [],
  },
  {
    id: 'aud-2027-003',
    ref: 'AUD-2027-003',
    year: 2026,
    title: 'Teacher salary loan application (APDS)',
    category: 'Credit review',
    department: 'Lending',
    entityName: 'Teacher salary loan application (APDS)',
    likelihood: 4,
    impact: 5,
    riskScore: 20,
    riskLevel: 'High',
    lead: 'D. Ramos',
    headReviewer: 'M. Santos',
    independentReviewer: 'A. Villanueva',
    startDate: '28 Sept',
    endDate: '30 Oct 2026',
    durationDays: 24,
    budgetedHours: 240,
    status: 'Planned',
    readyRatio: '0/9 ready',
    lifecycleStage: 1,
    fieldworkPct: 0,
    fieldworkDayCurrent: 0,
    fieldworkDayTotal: 24,
    reportStatus: 'Draft',
    reportRef: 'IA-2027-003-RPT',
    executiveSummary: 'Follow-up credit underwriting review of teacher salary loan origination.',
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [],
  },
  {
    id: 'aud-2027-004',
    ref: 'AUD-2027-004',
    year: 2026,
    title: 'APDS system integration',
    category: 'IT audit',
    department: 'Loan Release & Disbursement',
    entityName: 'APDS API integration & middleware',
    likelihood: 4,
    impact: 5,
    riskScore: 20,
    riskLevel: 'High',
    lead: 'B. Tolentino',
    headReviewer: 'M. Santos',
    independentReviewer: 'P. Mendoza',
    startDate: '28 Sept',
    endDate: '30 Oct 2026',
    durationDays: 24,
    budgetedHours: 260,
    status: 'In progress',
    readyRatio: '2/9 ready',
    lifecycleStage: 2,
    fieldworkPct: 22,
    fieldworkDayCurrent: 5,
    fieldworkDayTotal: 24,
    reportStatus: 'Draft',
    reportRef: 'IA-2027-004-RPT',
    executiveSummary:
      'Technical fieldwork review of real-time APDS loan deduction validation API integration with DepEd central payroll gateway.',
    workingNotes: [],
    findings: [],
    timelineActivities: [
      {
        id: 'ta-701',
        name: 'Notification letter sent to auditee',
        roleResponsible: 'Chief Audit Executive',
        dueDate: '18 Sept 2026',
        completedDate: '18 Sept 2026',
        status: 'Completed',
        stageId: 1,
      },
      {
        id: 'ta-702',
        name: 'Engagement team memo signed',
        roleResponsible: 'Chief Audit Executive',
        dueDate: '22 Sept 2026',
        completedDate: '22 Sept 2026',
        status: 'Completed',
        stageId: 1,
      },
      {
        id: 'ta-703',
        name: 'Walkthrough & control testing execution',
        roleResponsible: 'Audit-in-charge',
        dueDate: '16 Oct 2026',
        status: 'Pending',
        stageId: 2,
      },
    ],
    files: [],
    activityLog: [
      {
        id: 'act-701',
        timestamp: '28 Sept 2026, 09:00',
        actor: 'B. Tolentino',
        action: 'Fieldwork initiated',
        detail: 'Opening conference held with Loan Systems team',
      },
    ],
  },
  {
    id: 'aud-2027-005',
    ref: 'AUD-2027-005',
    year: 2026,
    title: 'Salary loan pricing & fee disclosures',
    category: 'Compliance',
    department: 'Lending',
    entityName: 'Salary loan pricing & fee disclosures',
    likelihood: 5,
    impact: 2,
    riskScore: 10,
    riskLevel: 'High',
    lead: 'R. Garcia',
    headReviewer: 'M. Santos',
    independentReviewer: 'K. Lim',
    startDate: '5 Oct',
    endDate: '6 Nov 2026',
    durationDays: 24,
    budgetedHours: 200,
    status: 'Planned',
    readyRatio: '0/9 ready',
    lifecycleStage: 1,
    fieldworkPct: 0,
    fieldworkDayCurrent: 0,
    fieldworkDayTotal: 24,
    reportStatus: 'Draft',
    reportRef: 'IA-2027-005-RPT',
    executiveSummary: 'Truth in Lending Act (RA 3765) and BSP effective interest rate disclosure compliance audit.',
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [],
  },
  {
    id: 'aud-2027-006',
    ref: 'AUD-2027-006',
    year: 2026,
    title: 'DepEd regional MOA compliance',
    category: 'Compliance',
    department: 'Legal & Compliance',
    entityName: 'DepEd regional MOA compliance',
    likelihood: 5,
    impact: 3,
    riskScore: 15,
    riskLevel: 'High',
    lead: 'L. Fernandez',
    headReviewer: 'M. Santos',
    independentReviewer: 'A. Villanueva',
    startDate: '5 Oct',
    endDate: '6 Nov 2026',
    durationDays: 24,
    budgetedHours: 200,
    status: 'Planned',
    readyRatio: '0/9 ready',
    lifecycleStage: 1,
    fieldworkPct: 0,
    fieldworkDayCurrent: 0,
    fieldworkDayTotal: 24,
    reportStatus: 'Draft',
    reportRef: 'IA-2027-006-RPT',
    executiveSummary: 'Compliance review of DepEd Automatic Payroll Deduction System (APDS) accreditation terms across regions.',
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [],
  },
];

// Generate remaining planned engagements so total = 176 (4 Closed, 2 Reporting, 1 In progress, 1 Scheduled, 168 Planned = 176 total)
const EXTRA_PLANNED_ENGAGEMENTS: AuditEngagement[] = Array.from({ length: 162 }, (_, idx) => {
  const num = idx + 7;
  const refNum = num < 10 ? `00${num}` : num < 100 ? `0${num}` : `${num}`;
  const leads = ['A. Villanueva', 'P. Mendoza', 'J. Reyes', 'K. Lim', 'B. Tolentino'];
  const categories = ['Branch audit', 'Operations', 'Credit review', 'IT audit', 'Compliance'];
  const l = idx % 3 === 0 ? 4 : 3;
  const i = idx % 2 === 0 ? 4 : 3;
  const score = l * i;
  const riskLevel: AuditRiskLevel = score >= 10 ? 'High' : 'Medium';
  return {
    id: `aud-2027-${refNum}`,
    ref: `AUD-2027-${refNum}`,
    year: 2026,
    title:
      idx < 75
        ? `CitySavings Branch ${idx + 1} – Operations, Cash & Vault Audit`
        : idx < 115
        ? `Regional Teacher Loans Hub ${idx - 74} – Credit & APDS Compliance Audit`
        : `Extension Office ${idx - 114} – Loan Documentary & Custodianship Review`,
    category: categories[idx % categories.length],
    department: idx < 75 ? 'Branch Banking' : idx < 115 ? 'Lending' : 'Operations',
    entityName:
      idx < 75
        ? `CitySavings Branch ${idx + 1}`
        : idx < 115
        ? `Regional Teacher Loans Hub ${idx - 74}`
        : `Extension Office ${idx - 114}`,
    likelihood: l,
    impact: i,
    riskScore: score,
    riskLevel,
    lead: leads[idx % leads.length],
    headReviewer: 'M. Santos',
    independentReviewer: 'Not needed',
    startDate: '16 Nov',
    endDate: '18 Dec 2026',
    durationDays: 18,
    budgetedHours: 24,
    status: 'Planned',
    readyRatio: '0/9 ready',
    lifecycleStage: 1,
    fieldworkPct: 0,
    fieldworkDayCurrent: 0,
    fieldworkDayTotal: 18,
    reportStatus: 'Draft',
    reportRef: `IA-2027-${refNum}-RPT`,
    executiveSummary: 'Scheduled cyclical audit from the 2026–2027 Risk-Based Annual Audit Plan.',
    workingNotes: [],
    findings: [],
    timelineActivities: [],
    files: [],
    activityLog: [],
  };
});

export const INITIAL_ENGAGEMENTS: AuditEngagement[] = [
  ...PRIMARY_ENGAGEMENTS,
  ...EXTRA_PLANNED_ENGAGEMENTS,
];

export interface UniverseRiskCriterion {
  id: string;
  name: string;
  weightPct: number;
  likelihood: number;
  impact: number;
}

export interface UniverseAttachment {
  id: string;
  name: string;
  size: string;
  uploadedAt: string;
  uploadedBy: string;
}

export interface UniverseEntity {
  id: string;
  code: string;
  name: string;
  division: string;
  auditDivisionId?: string;
  category: string;
  likelihood: number;
  impact: number;
  riskScore: number;
  riskLevel: AuditRiskLevel;
  riskCriteria?: UniverseRiskCriterion[];
  overridingFactor?: string;
  attachments?: UniverseAttachment[];
  lastAudited: string;
  nextDue: string;
  cycleMonths: number;
  defaultLead: string;
  riskNotes?: string;
  addedBy?: string;
  modifiedBy?: string;
  modifiedAt?: string;
}

export const INITIAL_UNIVERSE: UniverseEntity[] = [
  {
    id: 'ent-1',
    code: 'UNV-001',
    name: 'APDS remittance reconciliation',
    division: 'Financial & Remittance Operations',
    category: 'Financial',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    lastAudited: '13 Mar 2026',
    nextDue: '13 Sept 2026',
    cycleMonths: 6,
    defaultLead: 'A. Villanueva',
  },
  {
    id: 'ent-2',
    code: 'UNV-002',
    name: 'Core Banking – privileged access management',
    division: 'IT & Information Security',
    category: 'Information security',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    lastAudited: '24 Apr 2026',
    nextDue: '24 Oct 2026',
    cycleMonths: 6,
    defaultLead: 'J. Reyes',
  },
  {
    id: 'ent-3',
    code: 'UNV-003',
    name: 'Teacher salary loan application (APDS)',
    division: 'Credit & Underwriting',
    category: 'Credit review',
    likelihood: 4,
    impact: 5,
    riskScore: 20,
    riskLevel: 'High',
    lastAudited: '5 Jun 2026',
    nextDue: '5 Dec 2026',
    cycleMonths: 6,
    defaultLead: 'A. Villanueva',
  },
  {
    id: 'ent-4',
    code: 'UNV-004',
    name: 'Mobile Banking App – application security',
    division: 'IT & Information Security',
    category: 'Information security',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    lastAudited: 'In Reporting (Oct 2026)',
    nextDue: 'Apr 2027',
    cycleMonths: 6,
    defaultLead: 'P. Mendoza',
  },
  {
    id: 'ent-5',
    code: 'UNV-005',
    name: 'Cash card issuance & loan disbursement',
    division: 'Loan Release & Disbursement',
    category: 'Operations',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    lastAudited: 'In Reporting (Sept 2026)',
    nextDue: 'Sept 2027',
    cycleMonths: 12,
    defaultLead: 'K. Lim',
  },
  {
    id: 'ent-6',
    code: 'UNV-006',
    name: 'Treasury operations & BSP reserve compliance',
    division: 'Treasury & Markets',
    category: 'Financial',
    likelihood: 3,
    impact: 5,
    riskScore: 15,
    riskLevel: 'High',
    lastAudited: '14 Nov 2025',
    nextDue: '14 Nov 2026',
    cycleMonths: 12,
    defaultLead: 'A. Villanueva',
  },
  {
    id: 'ent-7',
    code: 'UNV-007',
    name: 'Material outsourced service providers',
    division: 'Vendor Management & IT',
    category: 'Compliance',
    likelihood: 3,
    impact: 3,
    riskScore: 9,
    riskLevel: 'Medium',
    lastAudited: '18 Nov 2024',
    nextDue: '18 Nov 2026',
    cycleMonths: 24,
    defaultLead: 'P. Mendoza',
  },
  {
    id: 'ent-8',
    code: 'UNV-008',
    name: 'Fixed assets & Head Office procurement',
    division: 'Administrative Services',
    category: 'Operations',
    likelihood: 2,
    impact: 2,
    riskScore: 4,
    riskLevel: 'Low',
    lastAudited: '10 May 2024',
    nextDue: '10 May 2027',
    cycleMonths: 36,
    defaultLead: 'K. Lim',
  },
];

export interface SizingConfig {
  id: string;
  sizeName: string;
  code: string;
  workingDays: number;
  calendarSpan: string;
  auditors: number;
  hoursPerDay: number;
  budgetedHours: number;
  typicalUse: string;
}

export const INITIAL_SIZING: SizingConfig[] = [
  {
    id: 'sz-1',
    sizeName: 'Small',
    code: 'S',
    workingDays: 10,
    calendarSpan: '2 weeks',
    auditors: 1,
    hoursPerDay: 8,
    budgetedHours: 80,
    typicalUse: 'Single branch or narrow-scope compliance check',
  },
  {
    id: 'sz-2',
    sizeName: 'Medium',
    code: 'M',
    workingDays: 18,
    calendarSpan: '4 weeks',
    auditors: 2,
    hoursPerDay: 8,
    budgetedHours: 288,
    typicalUse: 'Standard department, product, or process audit',
  },
  {
    id: 'sz-3',
    sizeName: 'Large',
    code: 'L',
    workingDays: 26,
    calendarSpan: '6 weeks',
    auditors: 2,
    hoursPerDay: 8,
    budgetedHours: 416,
    typicalUse: 'High/Critical core banking, IT security, or APDS end-to-end review',
  },
  {
    id: 'sz-4',
    sizeName: 'Extra large',
    code: 'XL',
    workingDays: 40,
    calendarSpan: '8 weeks',
    auditors: 3,
    hoursPerDay: 8,
    budgetedHours: 960,
    typicalUse: 'Multi-region thematic audit or regulatory examination readiness',
  },
];

export interface UniverseRecord {
  id: string;
  code?: string;
  name: string;
  subtitle: string;
  type: string;
  auditDivisionId?: string;
  owner: string;
  likelihood: number;
  impact: number;
  riskScore: number;
  riskLevel: AuditRiskLevel;
  cycleMonths: number;
  lastAudit: string;
  nextDue: string;
  nextDueStatus: 'Overdue' | 'Due soon' | 'On track';
  riskNotes?: string;
  riskCriteria?: UniverseRiskCriterion[];
  overridingFactor?: string;
  attachments?: UniverseAttachment[];
  addedBy?: string;
  modifiedBy?: string;
  modifiedAt?: string;
}

const BASE_UNIVERSE_RECORDS: UniverseRecord[] = [
  {
    id: 'ur-1',
    name: 'APDS remittance reconciliation',
    subtitle: 'Operations – Billing & Collection · DepEd Automatic Payroll Deduction System monthly billing vs. remittance matching and variance resolution.',
    type: 'Product / process',
    owner: 'R. Bautista',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    cycleMonths: 6,
    lastAudit: '13 Mar 2026',
    nextDue: '13 Sept 2026',
    nextDueStatus: 'Overdue',
  },
  {
    id: 'ur-2',
    name: 'APDS deduction file generation & transmission',
    subtitle: 'Operations – Billing & Collection · Monthly billing tape preparation, encryption and submission to DepEd regional payroll units.',
    type: 'Product / process',
    owner: 'R. Bautista',
    likelihood: 5,
    impact: 4,
    riskScore: 20,
    riskLevel: 'High',
    cycleMonths: 6,
    lastAudit: '20 Nov 2025',
    nextDue: '20 May 2026',
    nextDueStatus: 'Overdue',
  },
  {
    id: 'ur-3',
    name: 'Teacher salary loan application (APDS)',
    subtitle: 'Lending – Salary Loans · Eligibility, net-take-home-pay (NTHP) validation, DepEd employee verification and credit approval.',
    type: 'Product / process',
    owner: 'V. Pascual',
    likelihood: 4,
    impact: 5,
    riskScore: 20,
    riskLevel: 'High',
    cycleMonths: 6,
    lastAudit: '5 Jun 2026',
    nextDue: '5 Dec 2026',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-4',
    name: 'Salary loan renewal & reloan',
    subtitle: 'Lending – Salary Loans · Payoff of existing balance, rebate calculation and net proceeds computation.',
    type: 'Product / process',
    owner: 'V. Pascual',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '14 Feb 2026',
    nextDue: '14 Feb 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-5',
    name: 'Loan release via cash card',
    subtitle: 'Loan Release & Disbursement · Cash card issuance, PIN mailer controls, card loading, activation and unclaimed card monitoring.',
    type: 'Product / process',
    owner: 'G. Soriano',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '18 Sept 2025',
    nextDue: '18 Sept 2026',
    nextDueStatus: 'Overdue',
  },
  {
    id: 'ur-6',
    name: 'Loan release via check',
    subtitle: 'Loan Release & Disbursement · Check printing, dual signatory controls, check custody, borrower identification and stale check handling.',
    type: 'Product / process',
    owner: 'G. Soriano',
    likelihood: 3,
    impact: 4,
    riskScore: 12,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '22 Jan 2026',
    nextDue: '22 Jan 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-7',
    name: 'Loan release – credit to STS deposit account',
    subtitle: 'Loan Release & Disbursement · Direct credit to borrower savings account, account ownership matching and batch posting controls.',
    type: 'Product / process',
    owner: 'G. Soriano',
    likelihood: 3,
    impact: 4,
    riskScore: 12,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '10 Apr 2026',
    nextDue: '10 Apr 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-8',
    name: 'Loan buyout / takeover from other lenders',
    subtitle: 'Lending – Salary Loans · Payoff check issuance to third-party lenders, statement of account verification and authority to deduct transfer.',
    type: 'Product / process',
    owner: 'V. Pascual',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '12 Mar 2026',
    nextDue: '12 Mar 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-9',
    name: 'Over-the-counter (OTC) loan payment & payoff',
    subtitle: 'Branch Banking · Cash/check collection at branches for direct-pay teachers and early payoffs.',
    type: 'Product / process',
    owner: 'D. Aquino',
    likelihood: 3,
    impact: 3,
    riskScore: 9,
    riskLevel: 'Medium',
    cycleMonths: 24,
    lastAudit: '19 Aug 2025',
    nextDue: '19 Aug 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-10',
    name: 'Over-deduction & refund processing',
    subtitle: 'Operations – Billing & Collection · Identification of excess DepEd payroll deductions and timely refund to teacher borrowers.',
    type: 'Product / process',
    owner: 'R. Bautista',
    likelihood: 4,
    impact: 3,
    riskScore: 12,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '28 Feb 2026',
    nextDue: '28 Feb 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-11',
    name: 'Stopped deductions – resigned, transferred, retired or deceased teachers',
    subtitle: 'Lending – Salary Loans · Tracking of accounts removed from DepEd payroll, GSIS/terminal leave claim filing and conversion to direct pay.',
    type: 'Product / process',
    owner: 'V. Pascual',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    cycleMonths: 6,
    lastAudit: '30 Apr 2026',
    nextDue: '30 Oct 2026',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-12',
    name: 'Credit Life Insurance (CLI) enrollment & claims',
    subtitle: 'Lending – Salary Loans · Borrower insurance enrollment, premium remittance to insurer and death/disability claim settlement.',
    type: 'Product / process',
    owner: 'V. Pascual',
    likelihood: 3,
    impact: 4,
    riskScore: 12,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '15 May 2026',
    nextDue: '15 May 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-13',
    name: 'Loan restructuring & past-due collection',
    subtitle: 'Lending – Salary Loans · Restructuring eligibility, dunning, demand letters and collection agency endorsement.',
    type: 'Product / process',
    owner: 'V. Pascual',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '20 Mar 2026',
    nextDue: '20 Mar 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-14',
    name: 'Promissory note & loan folder safekeeping',
    subtitle: 'Loan Release & Disbursement · Vault custody, fire-proof filing, completeness of PNs, ATDs and disclosure statements.',
    type: 'Product / process',
    owner: 'G. Soriano',
    likelihood: 3,
    impact: 4,
    riskScore: 12,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '5 Feb 2026',
    nextDue: '5 Feb 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-15',
    name: 'Effective Interest Rate (EIR) & Truth in Lending disclosures',
    subtitle: 'Compliance & AML · BSP Circular 730 disclosure statement accuracy, fee transparency and cooling-off compliance.',
    type: 'Product / process',
    owner: 'C. Dizon',
    likelihood: 3,
    impact: 4,
    riskScore: 12,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '11 Jun 2026',
    nextDue: '11 Jun 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-16',
    name: 'DepEd MOA & APDS accreditation compliance',
    subtitle: 'Compliance & AML · Maintenance of Regional/Division Memoranda of Agreement, interest rate caps and deduction code renewals.',
    type: 'Department',
    owner: 'C. Dizon',
    likelihood: 4,
    impact: 5,
    riskScore: 20,
    riskLevel: 'High',
    cycleMonths: 6,
    lastAudit: '25 Apr 2026',
    nextDue: '25 Oct 2026',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-17',
    name: 'Core Banking – privileged access management',
    subtitle: 'IT & Information Security · Superuser, DBA and parameter-maintenance accounts, MFA, session logging and quarterly access recertification.',
    type: 'IT system',
    owner: 'E. Navarro',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    cycleMonths: 6,
    lastAudit: '24 Apr 2026',
    nextDue: '24 Oct 2026',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-18',
    name: 'Core Banking – change & release management',
    subtitle: 'IT & Information Security · Program change requests, UAT sign-off, segregation of dev/prod and emergency patch controls.',
    type: 'IT system',
    owner: 'E. Navarro',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '30 Jan 2026',
    nextDue: '30 Jan 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-19',
    name: 'Core Banking – batch job & EOD processing',
    subtitle: 'IT & Information Security · End-of-day interest accrual, billing cut-off, failed job escalation and backup verification.',
    type: 'IT system',
    owner: 'E. Navarro',
    likelihood: 3,
    impact: 4,
    riskScore: 12,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '17 Apr 2026',
    nextDue: '17 Apr 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-20',
    name: 'Loan Origination System (LOS) – teacher scoring & rules',
    subtitle: 'IT & Information Security · Automated NTHP rules, duplicate borrower detection, override logging and interface to core banking.',
    type: 'IT system',
    owner: 'E. Navarro',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '8 May 2026',
    nextDue: '8 May 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-21',
    name: 'APDS Billing & Reconciliation System',
    subtitle: 'IT & Information Security · File parsing, employee number matching, suspense account posting and audit trail integrity.',
    type: 'IT system',
    owner: 'E. Navarro',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '19 Mar 2026',
    nextDue: '19 Mar 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-22',
    name: 'Cash Card Management & Switch Interface',
    subtitle: 'IT & Information Security · Card embossing file generation, switch settlement, load file transmission and API security.',
    type: 'IT system',
    owner: 'E. Navarro',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '9 Jul 2026',
    nextDue: '9 Jul 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-23',
    name: 'Mobile Banking App – application security',
    subtitle: 'IT & Information Security · OWASP MASVS controls, API authentication, certificate pinning, OTP and session management.',
    type: 'IT system',
    owner: 'E. Navarro',
    likelihood: 5,
    impact: 5,
    riskScore: 25,
    riskLevel: 'High',
    cycleMonths: 6,
    lastAudit: '15 Dec 2025',
    nextDue: '15 Jun 2026',
    nextDueStatus: 'Overdue',
  },
  {
    id: 'ur-24',
    name: 'Network, firewall & endpoint security',
    subtitle: 'IT & Information Security · Branch VPNs, firewall ruleset review, EDR coverage, patch cadence and vulnerability scanning.',
    type: 'IT system',
    owner: 'E. Navarro',
    likelihood: 4,
    impact: 4,
    riskScore: 16,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '27 Feb 2026',
    nextDue: '27 Feb 2027',
    nextDueStatus: 'On track',
  },
  {
    id: 'ur-25',
    name: 'Backup, disaster recovery & BCP testing',
    subtitle: 'IT & Information Security · Offsite immutable backups, annual DR drill, RTO/RPO achievement and crisis communication.',
    type: 'IT system',
    owner: 'E. Navarro',
    likelihood: 3,
    impact: 5,
    riskScore: 15,
    riskLevel: 'High',
    cycleMonths: 12,
    lastAudit: '14 May 2026',
    nextDue: '14 May 2027',
    nextDueStatus: 'On track',
  },
];

// Generate remaining universe entities to match the configured three-tier risk scale.
// Heat map breakdown:
// High-risk scores use the top risk tier; Critical remains a finding severity only.
// L=3: I=1(0), I=2(8 Medium), I=3(32 Medium), I=4(3 High), I=5(0) -> 3 High, 40 Medium
// L=2: I=1(0), I=2(3 Low), I=3(0), I=4(0), I=5(0) -> 3 Low
// L=1: all 0
const EXTRA_UNIVERSE_SPECS: {
  name: string;
  subtitle: string;
  type: UniverseRecord['type'];
  owner: string;
  l: number;
  i: number;
  level: AuditRiskLevel;
  cycle: number;
}[] = [
  // Remaining Critical (23 more to reach 30 Critical total: 6 at L=5,I=5; 8 at L=5,I=4; 9 at L=4,I=5)
  ...Array.from({ length: 6 }, (_, idx) => ({
    name: `Core Banking Critical Module ${idx + 1} – Transaction & GL Integrity`,
    subtitle: 'IT & Operations · Mission-Critical Systems',
    type: 'IT system' as const,
    owner: 'E. Navarro',
    l: 5,
    i: 5,
    level: 'High' as const,
    cycle: 6,
  })),
  ...Array.from({ length: 8 }, (_, idx) => ({
    name: `DepEd Regional APDS Payroll Gateway ${idx + 1} – Remittance & Settlement`,
    subtitle: 'Operations · Regional Payroll Interface',
    type: 'Process' as const,
    owner: 'R. Bautista',
    l: 5,
    i: 4,
    level: 'High' as const,
    cycle: 6,
  })),
  ...Array.from({ length: 9 }, (_, idx) => ({
    name: `High-Volume Teacher Loan Hub ${idx + 1} – Credit & Disbursement Controls`,
    subtitle: 'Lending · Key Regional Hub',
    type: 'Branch' as const,
    owner: 'V. Pascual',
    l: 4,
    i: 5,
    level: 'High' as const,
    cycle: 6,
  })),
  // Remaining High (79 more to reach 82 High total)
  { name: 'Salary loan pricing & fee disclosures', subtitle: 'Lending · Product governance', type: 'Process', owner: 'V. Pascual', l: 5, i: 2, level: 'High', cycle: 12 },
  { name: 'DepEd regional MOA compliance', subtitle: 'Legal & Compliance · Accreditation', type: 'Process', owner: 'C. Dizon', l: 5, i: 3, level: 'High', cycle: 12 },
  { name: 'PESONet & InstaPay settlement gateway', subtitle: 'IT · Payment switches', type: 'IT system', owner: 'E. Navarro', l: 5, i: 3, level: 'High', cycle: 12 },
  ...Array.from({ length: 23 }, (_, idx) => ({
    name: `Regional Lending Hub ${idx + 1} – Credit Underwriting & NTHP Validation`,
    subtitle: `Lending · Region ${idx + 1} Operations`,
    type: 'Branch' as const,
    owner: 'V. Pascual',
    l: 4,
    i: 3,
    level: 'High' as const,
    cycle: 12,
  })),
  ...Array.from({ length: 50 }, (_, idx) => ({
    name: `CitySavings Branch ${idx + 1} – Cash, Vault & Teller Controls`,
    subtitle: `Branch Banking · Nationwide Network`,
    type: 'Branch' as const,
    owner: 'G. Soriano',
    l: 4,
    i: 4,
    level: 'High' as const,
    cycle: 12,
  })),
  ...Array.from({ length: 3 }, (_, idx) => ({
    name: `Network Perimeter & Cloud Security Segment ${idx + 1}`,
    subtitle: 'IT · Network & Infrastructure Security',
    type: 'IT system' as const,
    owner: 'E. Navarro',
    l: 3,
    i: 4,
    level: 'High' as const,
    cycle: 12,
  })),
  // Remaining Medium (44 more to reach 45 Medium total)
  ...Array.from({ length: 5 }, (_, idx) => ({
    name: `HR Payroll & Benefits Processing Unit ${idx + 1}`,
    subtitle: 'Human Resources · Compensation',
    type: 'Department' as const,
    owner: 'M. Ocampo',
    l: 4,
    i: 2,
    level: 'Medium' as const,
    cycle: 24,
  })),
  ...Array.from({ length: 8 }, (_, idx) => ({
    name: `Regional Accounting & Sundry Reconciliation Desk ${idx + 1}`,
    subtitle: 'Finance · General Ledger',
    type: 'Department' as const,
    owner: 'L. Mercado',
    l: 3,
    i: 2,
    level: 'Medium' as const,
    cycle: 24,
  })),
  ...Array.from({ length: 31 }, (_, idx) => ({
    name: `Satellite Extension Office ${idx + 1} – Loan Documentary Custodianship`,
    subtitle: 'Operations · Records & Collateral',
    type: 'Branch' as const,
    owner: 'R. Bautista',
    l: 3,
    i: 3,
    level: 'Medium' as const,
    cycle: 24,
  })),
  // Remaining Low (2 more to reach 3 Low total)
  { name: 'Head Office Supplies & Archive Warehouse', subtitle: 'Administrative Services · Logistics', type: 'Department', owner: 'M. Ocampo', l: 2, i: 2, level: 'Low', cycle: 36 },
  { name: 'Corporate Fleet & Facilities Maintenance', subtitle: 'Administrative Services · Facilities', type: 'Department', owner: 'M. Ocampo', l: 2, i: 2, level: 'Low', cycle: 36 },
];

export const FULL_UNIVERSE_RECORDS: UniverseRecord[] = [
  ...BASE_UNIVERSE_RECORDS,
  ...EXTRA_UNIVERSE_SPECS.map((spec, idx) => ({
    id: `ur-ext-${idx + 13}`,
    name: spec.name,
    subtitle: spec.subtitle,
    type: spec.type,
    owner: spec.owner,
    likelihood: spec.l,
    impact: spec.i,
    riskScore: spec.l * spec.i,
    riskLevel: spec.level,
    cycleMonths: spec.cycle,
    lastAudit: '12 Mar 2025',
    nextDue: '12 Mar 2027',
    nextDueStatus: 'On track' as const,
  })),
];

export type IssueWorkflowStatus =
  | 'Overdue'
  | 'In progress'
  | 'Open'
  | 'Extension requested'
  | 'For validation'
  | 'For auditee head approval'
  | 'For auditor review'
  | 'For engagement lead approval'
  | 'For independent review'
  | 'For MAR approval'
  | 'Returned by auditor'
  | 'Rejected by engagement lead'
  | 'Closed'
  | 'Closed (MAR)';

export interface IssueUpdateEntry {
  id: string;
  at: string;
  by: string;
  role: string;
  kind: 'progress' | 'closure' | 'extension' | 'reassign' | 'decision' | 'mar';
  note: string;
  progressPct?: number;
  evidenceRef?: string;
}

export interface IssuePendingRequest {
  id: string;
  kind: 'extension' | 'reassign' | 'closure' | 'mar';
  requestedAt: string;
  requestedBy: string;
  reason: string;
  requestedDate?: string;
  requestedOwner?: string;
  requestedUnit?: string;
  evidenceRef?: string;
  basisOfClosure?: string;
  justification?: string;
  mitigatingControls?: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  decidedAt?: string;
  decidedBy?: string;
  decisionNote?: string;
}

export interface IssueRegisterItem {
  id: string;
  ref: string;
  title: string;
  auditRef: string;
  auditTitle: string;
  severity: string;
  owner: string;
  ownerUnit: string;
  originalDue: string;
  currentDue: string;
  extensionCount: number;
  daysStatus: string;
  isOverdue: boolean;
  isDueSoon: boolean;
  status: IssueWorkflowStatus;
  actionPlanSummary: string;
  evidenceNote?: string;
  extensionReason?: string;
  basisOfClosure?: string;
  justification?: string;
  mitigatingControls?: string;
  marApprover?: string;
  progress?: number;
  monitor?: string;
  approver?: string;
  escalation?: string;
  auditeeHead?: string;
  linkedFindingId?: string;
  contested?: boolean;
  closedAt?: string;
  closedBy?: string;
  updates?: IssueUpdateEntry[];
  pendingRequest?: IssuePendingRequest;
  requests?: IssuePendingRequest[];
  addedBy?: string;
  modifiedBy?: string;
  modifiedAt?: string;
}

export const INITIAL_ISSUES_REGISTER: IssueRegisterItem[] = [
  {
    id: 'iss-1',
    ref: 'ISS-2026-001',
    title: 'Long-outstanding APDS variance items (>90 days)',
    auditRef: 'AUD-2026-001',
    auditTitle: 'APDS Remittance Reconciliation Audit',
    severity: 'High',
    owner: 'R. Bautista',
    ownerUnit: 'Operations – Billing & Collection',
    originalDue: '30 Jun 2026',
    currentDue: '30 Sept 2026',
    extensionCount: 1,
    daysStatus: '8d overdue',
    isOverdue: true,
    isDueSoon: false,
    status: 'Overdue',
    actionPlanSummary: 'Deploy automated DepEd division-code lookup validation prior to monthly billing batch ingestion.',
  },
  {
    id: 'iss-2',
    ref: 'ISS-2026-002',
    title: 'Manual adjustments without dual sign-off',
    auditRef: 'AUD-2026-001',
    auditTitle: 'APDS Remittance Reconciliation Audit',
    severity: 'Medium',
    owner: 'R. Bautista',
    ownerUnit: 'Operations – Billing & Collection',
    originalDue: '31 Jul 2026',
    currentDue: '30 Sept 2026',
    extensionCount: 1,
    daysStatus: '8d overdue',
    isOverdue: true,
    isDueSoon: false,
    status: 'Extension requested',
    actionPlanSummary: 'Enforce maker-checker supervisor approval workflow in T24 for all sundry suspense adjustments.',
  },
  {
    id: 'iss-3',
    ref: 'ISS-2026-003',
    title: '28 loans exceeded 50% NTHP cap',
    auditRef: 'AUD-2026-003',
    auditTitle: 'Teacher Salary Loan Origination Audit',
    severity: 'High',
    owner: 'V. Pascual',
    ownerUnit: 'Lending – Salary Loans',
    originalDue: '31 Aug 2026',
    currentDue: '30 Sept 2026',
    extensionCount: 1,
    daysStatus: '8d overdue',
    isOverdue: true,
    isDueSoon: false,
    status: 'Overdue',
    actionPlanSummary: 'Enforce hard system block in LOS when net take-home pay falls below statutory threshold.',
  },
  {
    id: 'iss-5',
    ref: 'ISS-2026-005',
    title: 'Generic DBA account shared by 4 administrators',
    auditRef: 'AUD-2026-002',
    auditTitle: 'Core Banking Privileged Access Review',
    severity: 'Critical',
    owner: 'E. Navarro',
    ownerUnit: 'IT – Core Banking',
    originalDue: '31 Jul 2026',
    currentDue: '15 Oct 2026',
    extensionCount: 1,
    daysStatus: '7d left',
    isOverdue: false,
    isDueSoon: true,
    status: 'For validation',
    actionPlanSummary: 'Decommission shared DBA profile and provision named privileged accounts in PAM vault.',
    evidenceNote: 'Uploaded PAM vault enrollment logs and DBA revocation screenshots.',
  },
  {
    id: 'iss-6',
    ref: 'ISS-2026-006',
    title: '312 unactivated cash cards (>60 days) still holding loan proceeds',
    auditRef: 'AUD-2026-005',
    auditTitle: 'Cash Card Loan Release Audit',
    severity: 'High',
    owner: 'G. Soriano',
    ownerUnit: 'Loan Release & Disbursement',
    originalDue: '15 Nov 2026',
    currentDue: '15 Nov 2026',
    extensionCount: 0,
    daysStatus: '38d left',
    isOverdue: false,
    isDueSoon: false,
    status: 'In progress',
    actionPlanSummary: 'Automate 60-day sweep of unactivated cash card balances back to borrower suspense and notify branches.',
  },
  {
    id: 'iss-7',
    ref: 'ISS-2026-007',
    title: '22 loans released twice (cash card + check) due to missing system lock',
    auditRef: 'AUD-2026-005',
    auditTitle: 'Cash Card Loan Release Audit',
    severity: 'Critical',
    owner: 'G. Soriano',
    ownerUnit: 'Loan Release & Disbursement',
    originalDue: '30 Nov 2026',
    currentDue: '30 Nov 2026',
    extensionCount: 0,
    daysStatus: '53d left',
    isOverdue: false,
    isDueSoon: false,
    status: 'In progress',
    actionPlanSummary: 'Implement mutex disbursement channel lock in Core Banking once cash card load file is generated.',
  },
  {
    id: 'iss-8',
    ref: 'ISS-2026-008',
    title: 'Missing rate-limiting on /api/v2/auth/login endpoint',
    auditRef: 'AUD-2026-006',
    auditTitle: 'Mobile Banking Application Security Review',
    severity: 'Critical',
    owner: 'E. Navarro',
    ownerUnit: 'IT & Information Security',
    originalDue: '14 Nov 2026',
    currentDue: '14 Nov 2026',
    extensionCount: 0,
    daysStatus: '37d left',
    isOverdue: false,
    isDueSoon: false,
    status: 'In progress',
    actionPlanSummary: 'Enforce strict API gateway throttling and IP/device lockout after 5 failed login attempts.',
  },
  {
    id: 'iss-9',
    ref: 'ISS-2026-009',
    title: 'Session tokens remain valid for 24 hours after password reset',
    auditRef: 'AUD-2026-006',
    auditTitle: 'Mobile Banking Application Security Review',
    severity: 'High',
    owner: 'E. Navarro',
    ownerUnit: 'IT & Information Security',
    originalDue: '30 Nov 2026',
    currentDue: '30 Nov 2026',
    extensionCount: 0,
    daysStatus: '53d left',
    isOverdue: false,
    isDueSoon: false,
    status: 'Open',
    actionPlanSummary: 'Implement Redis token deny-list cache and revoke all active refresh/access tokens upon password change.',
  },
  {
    id: 'iss-10',
    ref: 'ISS-2026-010',
    title: 'Verbose stack trace exposed on 500 error responses',
    auditRef: 'AUD-2026-006',
    auditTitle: 'Mobile Banking Application Security Review',
    severity: 'Medium',
    owner: 'E. Navarro',
    ownerUnit: 'IT & Information Security',
    originalDue: '15 Dec 2026',
    currentDue: '15 Dec 2026',
    extensionCount: 0,
    daysStatus: '68d left',
    isOverdue: false,
    isDueSoon: false,
    status: 'Open',
    actionPlanSummary: 'Configure production API exception filter to return generic error codes and suppress stack traces.',
  },
  {
    id: 'iss-4',
    ref: 'ISS-2026-004',
    title: 'Orphaned privileged accounts in T24 not revoked within SLA',
    auditRef: 'AUD-2026-002',
    auditTitle: 'Core Banking Privileged Access Review',
    severity: 'Critical',
    owner: 'E. Navarro',
    ownerUnit: 'IT – Core Banking',
    originalDue: '15 May 2026',
    currentDue: '15 May 2026',
    extensionCount: 0,
    daysStatus: 'Closed 12 May 2026',
    isOverdue: false,
    isDueSoon: false,
    status: 'Closed',
    actionPlanSummary: 'Automated HRIS separation feed linked to Active Directory and T24 user revocation.',
    evidenceNote: 'Validated May 2026 HRIS-to-T24 revocation logs.',
  },
];
