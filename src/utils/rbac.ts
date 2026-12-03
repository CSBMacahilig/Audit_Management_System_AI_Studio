import { MainTabId, UserProfile } from '../data/auditData';

export const APP_ROLES = [
  'System administrator',
  'Chief Audit Executive',
  'Audit Division Head',
  'Supervising Auditor',
  'Audit Supervisor',
  'Auditor',
  'Independent Reviewer',
  'Audit-in-Charge',
  'Assisting Auditor',
  'Audit Committee Member',
  'Executive Viewer',
  'Group Head (auditee)',
  'Department Head (auditee)',
  'Issue Owner (auditee)',
] as const;

export type AppRole = (typeof APP_ROLES)[number];

export interface AppRoleDefinition {
  name: string;
  accessRole?: AppRole;
  custom?: boolean;
  builtIn?: boolean;
}

export interface RolePermissionMatrixRow {
  capability: string;
  rolePermissions?: Record<string, string>;
  rolePermissionDefaults?: Record<string, string>;
  sysAdmin?: string;
  cae?: string;
  divHead?: string;
  supervising?: string;
  inCharge?: string;
  assisting?: string;
  auditee?: string;
}

export const DEFAULT_ROLE_DEFINITIONS: AppRoleDefinition[] = [
  { name: 'System administrator', accessRole: 'System administrator', builtIn: true },
  { name: 'Chief Audit Executive', accessRole: 'Chief Audit Executive', builtIn: true },
  { name: 'Audit Division Head', accessRole: 'Audit Division Head', builtIn: true },
  { name: 'Audit Supervisor', accessRole: 'Audit Supervisor', builtIn: true },
  { name: 'Auditor', accessRole: 'Assisting Auditor', builtIn: true },
  { name: 'Independent Reviewer', accessRole: 'Independent Reviewer', builtIn: true },
  { name: 'Audit Committee Member', accessRole: 'Audit Committee Member', builtIn: true },
  { name: 'Executive Viewer', accessRole: 'Executive Viewer', builtIn: true },
  { name: 'Group Head (auditee)', accessRole: 'Group Head (auditee)', builtIn: true },
  { name: 'Department Head (auditee)', accessRole: 'Department Head (auditee)', builtIn: true },
  { name: 'Issue Owner (auditee)', accessRole: 'Issue Owner (auditee)', builtIn: true },
];

export function mergeWithDefaultRoles(
  profileRoleNames: string[],
  customRoles: AppRoleDefinition[] = []
): AppRoleDefinition[] {
  const seen = new Set<string>();
  const merged: AppRoleDefinition[] = [];

  DEFAULT_ROLE_DEFINITIONS.forEach((def) => {
    const key = def.name.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push({ ...def });
    }
  });

  profileRoleNames.forEach((rawName) => {
    const name = rawName.trim();
    const key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      merged.push({ name });
    }
  });

  customRoles.forEach((cr) => {
    const name = cr.name?.trim();
    const key = name?.toLowerCase();
    if (name && key && !seen.has(key)) {
      seen.add(key);
      merged.push({ name, custom: true, ...(cr.accessRole ? { accessRole: cr.accessRole } : {}) });
    }
  });

  return merged;
}

export function getConfiguredRoles(): AppRoleDefinition[] {
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem('ams_master_app_roles');
      if (saved) {
        const parsed = JSON.parse(saved) as AppRoleDefinition[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore parse errors
    }
  }
  return DEFAULT_ROLE_DEFINITIONS;
}

export function normalizeRole(raw?: string, configuredRolesOverride?: AppRoleDefinition[]): AppRole {
  if (!raw) return 'Assisting Auditor';
  const trimmed = raw.trim();
  const configuredRoles = configuredRolesOverride ?? getConfiguredRoles();
  const configuredRole = configuredRoles.find(
    (role) => role.name.toLowerCase() === trimmed.toLowerCase()
  );
  if (configuredRole?.accessRole && APP_ROLES.includes(configuredRole.accessRole)) {
    return configuredRole.accessRole;
  }
  if (trimmed.toLowerCase().includes('system administrator') || trimmed.toLowerCase() === 'admin') return 'System administrator';
  if (trimmed.toLowerCase().includes('chief audit executive')) return 'Chief Audit Executive';
  if (trimmed.toLowerCase().includes('audit committee member')) return 'Audit Committee Member';
  if (trimmed.toLowerCase().includes('executive viewer')) return 'Executive Viewer';
  if (trimmed.toLowerCase().includes('independent reviewer')) return 'Independent Reviewer';
  if (trimmed.toLowerCase().includes('audit supervisor') || trimmed.toLowerCase().includes('supervising auditor')) return 'Audit Supervisor';
  if (trimmed.toLowerCase().includes('audit division head') || trimmed.toLowerCase().includes('deputy cae') || trimmed.toLowerCase().includes('audit manager')) return 'Audit Division Head';
  if (trimmed.toLowerCase().includes('audit-in-charge') || trimmed.toLowerCase().includes('aic') || trimmed.toLowerCase().includes('information security auditor')) return 'Audit-in-Charge';
  if (trimmed.toLowerCase().includes('group head')) return 'Group Head (auditee)';
  if (trimmed.toLowerCase().includes('department head')) return 'Department Head (auditee)';
  if (trimmed.toLowerCase().includes('issue owner') || trimmed.toLowerCase() === 'auditee' || trimmed.includes('VP') || trimmed.includes('AVP') || trimmed.includes('Officer')) return 'Issue Owner (auditee)';
  if (trimmed.toLowerCase().includes('assisting auditor') || trimmed.toLowerCase() === 'auditor') return 'Assisting Auditor';
  return 'Assisting Auditor';
}

export interface RoleAuthorityInfo {
  label: string;
  shortRole: string;
  bg: string;
  text: string;
  border: string;
  description: string;
}

export function getRoleAuthorityInfo(role?: string): RoleAuthorityInfo {
  const cleanRole = (role || '').trim().replace(/\s*\(Internal Audit\)\s*$/i, '');
  const lower = cleanRole.toLowerCase();
  const norm = normalizeRole(role);

  if (lower === 'audit manager') {
    return {
      label: 'Audit Manager · Review & Oversight',
      shortRole: 'Audit Manager',
      bg: 'bg-blue-100',
      text: 'text-blue-900',
      border: 'border-blue-300',
      description: 'Audit engagement oversight, working paper review, and division coordination.',
    };
  }
  if (lower === 'auditor') {
    return {
      label: 'Auditor · Fieldwork Execution',
      shortRole: 'Auditor',
      bg: 'bg-orange-100',
      text: 'text-orange-900',
      border: 'border-orange-300',
      description: 'Fieldwork execution: perform assigned audit test steps and draft working notes.',
    };
  }
  if (lower === 'auditee') {
    return {
      label: 'Issue Owner (auditee) · Management Responses',
      shortRole: 'Issue Owner (auditee)',
      bg: 'bg-emerald-100',
      text: 'text-emerald-900',
      border: 'border-emerald-300',
      description: 'Business unit portal: view issued findings, submit management action plans, and upload remediation evidence.',
    };
  }

  switch (norm) {
    case 'System administrator':
      return {
        label: 'System Admin · Full Authority',
        shortRole: 'System Administrator',
        bg: 'bg-purple-100',
        text: 'text-purple-900',
        border: 'border-purple-300',
        description: 'Full administrative access: user accounts, security policies, master data, and platform settings.',
      };
    case 'Chief Audit Executive':
      return {
        label: 'CAE · Executive Sign-off',
        shortRole: 'Chief Audit Executive',
        bg: 'bg-indigo-100',
        text: 'text-indigo-900',
        border: 'border-indigo-300',
        description: 'Executive authority: Tier 2 report issuance, annual plan approval, and critical issue closure.',
      };
    case 'Audit Division Head':
      return {
        label: 'Division Head · Review & Oversight',
        shortRole: 'Audit Division Head',
        bg: 'bg-blue-100',
        text: 'text-blue-900',
        border: 'border-blue-300',
        description: 'Department oversight: independent quality review, report review, and universe allocation.',
      };
    case 'Audit Supervisor':
      return {
        label: 'Audit Supervisor · Workpaper Clearance',
        shortRole: 'Audit Supervisor',
        bg: 'bg-cyan-100',
        text: 'text-cyan-900',
        border: 'border-cyan-300',
        description: 'Supervisory review: Tier 1 review and clearance of fieldwork working notes.',
      };
    case 'Supervising Auditor':
      return {
        label: 'Supervising Auditor · Workpaper Clearance',
        shortRole: 'Supervising Auditor',
        bg: 'bg-cyan-100',
        text: 'text-cyan-900',
        border: 'border-cyan-300',
        description: 'Supervisory review: coordinate fieldwork and clear working paper completion.',
      };
    case 'Independent Reviewer':
      return {
        label: 'Independent Reviewer · Quality Review',
        shortRole: 'Independent Reviewer',
        bg: 'bg-cyan-100',
        text: 'text-cyan-900',
        border: 'border-cyan-300',
        description: 'Independent review of audit workpapers and recommendations.',
      };
    case 'Audit-in-Charge':
      return {
        label: 'Audit-in-Charge · Fieldwork Lead',
        shortRole: 'Audit-in-Charge',
        bg: 'bg-amber-100',
        text: 'text-amber-900',
        border: 'border-amber-300',
        description: 'Engagement lead: prepare audit test plans, lead fieldwork, draft observations, and coordinate exit conferences.',
      };
    case 'Assisting Auditor':
      return {
        label: `${cleanRole || 'Auditor'} · Testing & Execution`,
        shortRole: cleanRole || 'Auditor',
        bg: 'bg-orange-100',
        text: 'text-orange-900',
        border: 'border-orange-300',
        description: 'Fieldwork execution: permissions governed by the Role Permission Matrix.',
      };
    case 'Audit Committee Member':
      return {
        label: 'Audit Committee Member · Read Only',
        shortRole: 'Audit Committee Member',
        bg: 'bg-slate-100 dark:bg-white/10',
        text: 'text-slate-900 dark:text-purple-100',
        border: 'border-slate-300 dark:border-purple-300/20',
        description: 'Read-only oversight of audit plans, progress, and issues.',
      };
    case 'Executive Viewer':
      return {
        label: 'Executive Viewer · Read Only',
        shortRole: 'Executive Viewer',
        bg: 'bg-slate-100 dark:bg-white/10',
        text: 'text-slate-900 dark:text-purple-100',
        border: 'border-slate-300 dark:border-purple-300/20',
        description: 'Read-only access to executive audit summaries and plans.',
      };
    case 'Group Head (auditee)':
    case 'Department Head (auditee)':
    case 'Issue Owner (auditee)':
      return {
        label: `${cleanRole || norm} · Management Responses`,
        shortRole: cleanRole || norm,
        bg: 'bg-emerald-100',
        text: 'text-emerald-900',
        border: 'border-emerald-300',
        description: 'Business unit portal: view issued findings, submit management action plans, and upload remediation evidence.',
      };
    default:
      return {
        label: `${cleanRole || 'User'} · Assigned Access`,
        shortRole: cleanRole || 'User',
        bg: 'bg-slate-100',
        text: 'text-slate-900',
        border: 'border-slate-300',
        description: 'Access and permissions are governed by the configured role permission matrix.',
      };
  }
}

export function getMatrixPermissionValue(
  userRole: string | undefined,
  capability: string,
  permissionMatrix?: RolePermissionMatrixRow[]
): string | undefined {
  if (!permissionMatrix) return undefined;
  const row = permissionMatrix.find((item) => item.capability === capability);
  if (!row) return undefined;

  const trimmed = (userRole || '').trim().replace(/\s*\(Internal Audit\)\s*$/i, '');
  if (trimmed && row.rolePermissions) {
    const exactEntry = Object.entries(row.rolePermissions).find(
      ([roleName]) => roleName.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (exactEntry !== undefined) return exactEntry[1];

    // Also handle multi-role comma-separated headerSubtitle (e.g. "System administrator, Chief Audit Executive")
    if (trimmed.includes(',')) {
      const parts = trimmed.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean);
      const matchedEntries = Object.entries(row.rolePermissions).filter(([roleName]) =>
        parts.includes(roleName.trim().toLowerCase())
      );
      const granted = matchedEntries.find(([, val]) => val.trim() !== '' && val.trim() !== '—');
      if (granted) return granted[1];
      if (matchedEntries.length > 0) return matchedEntries[0][1];
    }
  }

  // Fallback to legacy column fields ONLY if the matrix row has no custom entry for this role yet
  const lower = trimmed.toLowerCase();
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
    if (
      capLower.includes('annual audit plan') ||
      capLower.includes('final audit report') ||
      capLower.includes('follow-up')
    ) {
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

  // Brand-new custom role not yet configured in this row defaults to disabled until granted in the matrix
  return '—';
}

export function hasMatrixCapability(
  userRole: string | undefined,
  capability: string,
  permissionMatrix?: RolePermissionMatrixRow[]
): boolean {
  const permission = getMatrixPermissionValue(userRole, capability, permissionMatrix);
  if (permission === undefined) return true;
  return permission.trim() !== '' && permission.trim() !== '—';
}

export function mergeMatrixWithDefaultRows(
  savedRows: RolePermissionMatrixRow[] | null | undefined,
  defaultRows: RolePermissionMatrixRow[]
): RolePermissionMatrixRow[] {
  if (!Array.isArray(savedRows) || savedRows.length === 0) {
    return defaultRows.map((r) => ({ ...r }));
  }
  const existingCapabilities = new Set(
    savedRows.map((r) => r.capability.trim().toLowerCase())
  );
  const missingDefaults = defaultRows.filter(
    (def) => !existingCapabilities.has(def.capability.trim().toLowerCase())
  );
  if (missingDefaults.length === 0) return savedRows;
  // Insert missing overview/timeline/portal defaults cleanly alongside saved rows
  const orderMap = new Map(
    defaultRows.map((r, idx) => [r.capability.trim().toLowerCase(), idx])
  );
  const combined = [...savedRows, ...missingDefaults.map((r) => ({ ...r }))];
  return combined.sort((a, b) => {
    const aIdx = orderMap.get(a.capability.trim().toLowerCase());
    const bIdx = orderMap.get(b.capability.trim().toLowerCase());
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;
    return 0;
  });
}

export function canAccessTab(
  userRole?: string,
  tab?: MainTabId,
  accessActive = true,
  permissionMatrix?: RolePermissionMatrixRow[]
): { allowed: boolean; reason?: string; requiredRole?: string } {
  if (!accessActive || !tab) return { allowed: true };
  if (tab === 'readme' || tab === 'profile') return { allowed: true };

  // When the configurable Role Permission Matrix is active, honor it directly
  if (permissionMatrix && permissionMatrix.length > 0) {
    if (tab === 'fieldwork') {
      const fieldworkCaps = [
        'Stage 02 Notification & Kickoff Memo',
        'Stage 03 Working Papers — Prepare & Submit',
        'Stage 03 Tier 1 Independent Quality Review',
        'Stage 03 Tier 2 Head of Internal Audit Sign-Off',
        'Stage 04 Exit Conference & Management Responses',
        'Stage 05 Final Audit Report Issuance',
      ];
      const existingFieldworkRows = fieldworkCaps.filter((cap) =>
        permissionMatrix.some((row) => row.capability === cap)
      );
      if (existingFieldworkRows.length > 0) {
        const hasAnyFieldwork = existingFieldworkRows.some((cap) =>
          hasMatrixCapability(userRole, cap, permissionMatrix)
        );
        if (hasAnyFieldwork) return { allowed: true };
        return {
          allowed: false,
          reason: 'Your role does not have permission for any Fieldwork capability in the configured role permission matrix.',
          requiredRole: 'A role granted fieldwork permissions in the Role Permission Matrix',
        };
      }
    } else {
      const capability = getTabCapability(tab);
      if (capability && permissionMatrix.some((row) => row.capability === capability)) {
        if (hasMatrixCapability(userRole, capability, permissionMatrix)) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `Your role does not have permission for "${capability}" in the configured role permission matrix.`,
          requiredRole: 'A role granted this capability in the Role Permission Matrix',
        };
      }
    }
  }

  return canAccessTabByRole(userRole, tab);
}

const getTabCapability = (tab: MainTabId): string | undefined => {
  switch (tab) {
    case 'overview':
      return 'Overview Dashboard';
    case 'universe':
      return 'Audit Universe & Inherent Risk Scoring';
    case 'annual-plan':
      return 'Annual Audit Plan & Budgeted Hours';
    case 'timeline':
      return 'Timeline & Calendar of Activities';
    case 'my-audits':
      return 'My Audits Portal (Auditee Collaboration)';
    case 'issues':
      return 'Stage 06 Follow-up, Extensions & Issue Closure';
    case 'master-data':
    case 'settings':
    case 'setup':
      return 'System Setup, Master Data & Settings';
    case 'access':
      return 'User Accounts & Role Assignments (Access)';
    default:
      return undefined;
  }
};

function canAccessTabByRole(
  userRole?: string,
  tab?: MainTabId
): { allowed: boolean; reason?: string; requiredRole?: string } {
  const norm = normalizeRole(userRole);

  if (norm === 'System administrator') return { allowed: true };

  if (norm === 'Executive Viewer' || norm === 'Audit Committee Member') {
    const allowedTabs: MainTabId[] = norm === 'Executive Viewer'
      ? ['overview', 'annual-plan', 'timeline', 'readme', 'profile']
      : ['overview', 'annual-plan', 'timeline', 'issues', 'readme', 'profile'];
    if (tab && allowedTabs.includes(tab)) return { allowed: true };
    return {
      allowed: false,
      reason: `${norm} accounts have read-only access to approved oversight pages.`,
      requiredRole: 'Internal Audit Staff',
    };
  }

  if (norm.endsWith('(auditee)')) {
    if (
      tab === 'overview' ||
      tab === 'my-audits' ||
      tab === 'fieldwork' ||
      tab === 'issues' ||
      tab === 'readme' ||
      tab === 'profile'
    ) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'This module is restricted to Internal Audit personnel. Business Unit issue owners have access to the Overview dashboard, My audits portal, Fieldwork action plans, and Issue remediation registers.',
      requiredRole: 'Internal Audit Staff or System Administrator',
    };
  }

  if (norm === 'Assisting Auditor') {
    if (tab === 'setup' || tab === 'settings' || tab === 'master-data') {
      return {
        allowed: false,
        reason: `${tab === 'master-data' ? 'Master Data configuration' : 'System configuration'} is restricted to Supervisory and Administrator personnel under Segregation of Duties.`,
        requiredRole: 'Audit Division Head, CAE, or System Administrator',
      };
    }
    return { allowed: true };
  }

  if (norm === 'Audit-in-Charge' || norm === 'Audit Supervisor' || norm === 'Audit Division Head') {
    if (tab === 'setup' || tab === 'settings') {
      return {
        allowed: false,
        reason: 'System settings and checklist setup require System Administrator authority.',
        requiredRole: 'System Administrator',
      };
    }
    return { allowed: true };
  }

  if (norm === 'Chief Audit Executive') {
    if (tab === 'settings') {
      return {
        allowed: false,
        reason: 'Core server and IT infrastructure settings require System Administrator authority.',
        requiredRole: 'System Administrator',
      };
    }
    return { allowed: true };
  }

  return { allowed: true };
}

function isWritePermission(val?: string): boolean {
  if (!val) return false;
  const v = val.trim().toLowerCase();
  if (!v || v === '—' || v === 'view' || v === 'view all' || v === 'read issued report') return false;
  return true;
}

function isApprovePermission(val?: string): boolean {
  if (!val) return false;
  const v = val.trim().toLowerCase();
  if (!v || v === '—') return false;
  return (
    v === 'full' ||
    v.includes('approve') ||
    v.includes('sign-off') ||
    v.includes('override') ||
    v.includes('close critical')
  );
}

export type RbacAction =
  | 'manage_users'
  | 'clear_working_note'
  | 'approve_cae_report'
  | 'edit_universe'
  | 'edit_annual_plan'
  | 'approve_annual_plan'
  | 'manage_issues'
  | 'configure_master_data';

export function canPerformAction(
  user: UserProfile,
  action: RbacAction,
  accessActive = true,
  permissionMatrix?: RolePermissionMatrixRow[]
): { allowed: boolean; reason?: string } {
  if (!accessActive) return { allowed: true };
  const rawRole = user.headerSubtitle || user.roleTitle;
  const role = normalizeRole(rawRole);

  if (permissionMatrix && permissionMatrix.length > 0) {
    const capMap: Record<RbacAction, string> = {
      manage_users: 'User Accounts & Role Assignments (Access)',
      clear_working_note: 'Stage 03 Tier 1 Independent Quality Review',
      approve_cae_report: 'Stage 05 Final Audit Report Issuance',
      edit_universe: 'Audit Universe & Inherent Risk Scoring',
      edit_annual_plan: 'Annual Audit Plan & Budgeted Hours',
      approve_annual_plan: 'Annual Audit Plan & Budgeted Hours',
      manage_issues: 'Stage 06 Follow-up, Extensions & Issue Closure',
      configure_master_data: 'System Setup, Master Data & Settings',
    };
    const cap = capMap[action];
    const perm = getMatrixPermissionValue(rawRole, cap, permissionMatrix);
    if (perm !== undefined) {
      const passed =
        action === 'approve_annual_plan' ? isApprovePermission(perm) : isWritePermission(perm);
      if (passed) return { allowed: true };
      return {
        allowed: false,
        reason: `Your role (${rawRole || role}) has "${perm || '—'}" permission for "${cap}" in the Role Permission Matrix.`,
      };
    }
  }

  switch (action) {
    case 'manage_users':
      if (role === 'System administrator') return { allowed: true };
      return {
        allowed: false,
        reason: `Only System Administrators can create users, change role assignments, or reset passwords. Current role: ${role}.`,
      };

    case 'clear_working_note':
      if (
        role === 'Audit Supervisor' ||
        role === 'Independent Reviewer' ||
        role === 'Audit Division Head' ||
        role === 'Chief Audit Executive' ||
        role === 'System administrator' ||
        user.canApproveIndependent
      ) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: 'Assisting Auditors and Auditees cannot clear or approve working notes under Segregation of Duties (BSSC Tier 1 review requirement).',
      };

    case 'approve_cae_report':
      if (role === 'Chief Audit Executive' || role === 'System administrator' || user.canApproveCAE) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: 'Only the Chief Audit Executive (CAE) has authority to approve and issue the Final Audit Report.',
      };

    case 'edit_universe':
      if (role === 'System administrator' || role === 'Chief Audit Executive' || role === 'Audit Division Head') {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: 'Adding or modifying Audit Universe entities requires Audit Division Head or CAE authority.',
      };

    case 'edit_annual_plan':
      if (role === 'System administrator' || role === 'Chief Audit Executive' || role === 'Audit Division Head') {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: 'Scheduling engagements and auto-assigning leads requires Audit Division Head or CAE authority.',
      };

    case 'approve_annual_plan':
      if (
        role === 'System administrator' ||
        role === 'Chief Audit Executive' ||
        role === 'Audit Committee Member'
      ) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: 'Approving or returning the Annual Audit Plan requires CAE, Audit Committee, or System Administrator authority in the Role Permission Matrix.',
      };

    case 'manage_issues':
      if (role !== 'Executive Viewer' && role !== 'Audit Committee Member') {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: 'Read-only oversight roles cannot modify issue remediation or closure records.',
      };

    case 'configure_master_data':
      if (role === 'System administrator' || role === 'Chief Audit Executive' || role === 'Audit Division Head') {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: 'Modifying master data entities, categories, and directories requires Supervisory or Administrator authority.',
      };
  }
}
