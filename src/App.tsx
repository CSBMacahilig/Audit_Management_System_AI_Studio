import React, { useState, useEffect } from 'react';
import {
  AuditEngagement,
  AuditDivisionRiskScale,
  AuditorDivisionAssignment,
  AuditFile,
  AuditFinding,
  EngagementSubTabId,
  IssueRegisterItem,
  LifecycleStageId,
  MainTabId,
  USERS,
  UniverseEntity,
  UniverseRecord,
  UserProfile,
  WorkingNote,
} from './data/auditData';
import { HeaderAndLifecycle } from './components/HeaderAndLifecycle';
import { AnnualPlanView } from './components/AnnualPlanView';
import { FieldworkView } from './components/FieldworkView';
import { MyAuditsPortalView } from './components/MyAuditsPortalView';
import { ReadmeSectionId, ReadmeView } from './components/ReadmeView';
import { SettingsView } from './components/SettingsView';
import { ProfileView } from './components/ProfileView';
import {
  AuditUniverseView,
  DEFAULT_AUDIT_CATEGORIES,
  DEFAULT_ENTITY_TYPES,
  DEFAULT_ROLE_PERMISSIONS_MATRIX,
  DEFAULT_SETUP_ITEMS,
  IssuesView,
  MasterDataSetupAccessView,
  OverviewView,
  TimelineView,
} from './components/AdditionalViews';
import { LoginPage, ForcePasswordChange } from './components/LoginPage';
import { BulkImportModal, BulkImportResult } from './components/BulkImportModal';
import {
  canAccessTab,
  canPerformAction,
  DEFAULT_ROLE_DEFINITIONS,
  hasMatrixCapability,
  mergeMatrixWithDefaultRows,
  mergeWithDefaultRoles,
  normalizeRole,
  RolePermissionMatrixRow,
} from './utils/rbac';
import { AccessGuard } from './components/AccessGuard';
import {
  AuthSession,
  adminAddUser,
  deleteUnifiedSystemUser,
  ensureSystemUsersForProfiles,
  fetchPasswordChangeRequests,
  fetchSystemUsersMap,
  isSystemAdminRole,
  loadSession,
  loadUsers,
  logout,
  PasswordChangeRequest,
  reconcileSystemAndProfileUsers,
  resolveAuditRoleLabel,
  saveSession,
  seedDefaultAdmin,
} from './utils/authStore';
import {
  fetchEngagements,
  fetchIssues,
  fetchUniverse,
  fetchUserProfiles,
  fetchFrequencies,
  fetchAuditDivisionRiskScales,
  fetchMasterData,
  fetchActiveMasterData,
  upsertEngagement,
  deleteEngagement,
  PERSIST_ERROR_EVENT,
  upsertIssue,
  upsertWorkingNote,
  upsertFinding,
  upsertTimelineActivity,
  insertFile,
  insertActivityLog,
  saveFrequencies,
  saveAuditDivisionRiskScales,
  resetSystemToBaseline,
  saveMasterData,
  upsertUniverseEntity,
  deleteUniverseEntity,
  upsertUserProfile,
  deleteUserProfile,
  saveSizingConfigs,
  AuditFrequencies,
} from './utils/db';
import { SizingConfig } from './data/auditData';
import { canTransitionEngagementStatus, EngagementStatus } from './utils/brw';
import {
  createActivityLogId,
  createUniqueRecordId,
  DEFAULT_NUMBERING_CONFIG,
  formatConfiguredIdentifier,
  formatIdentifier,
  nextIdentifierSequence,
  nextUniqueYearIdentifier,
  NumberingConfig,
  setNumberingConfig,
} from './utils/identifiers';
import { getCurrentAccountEmail } from './utils/auditMetadata';
import { formatDateForDisplay, toDateInputValue } from './utils/date';
import {
  BulkImportRow,
  BulkImportTarget,
  normalizeImportDate,
  parseImportBoolean,
} from './utils/bulkImport';
import {
  DEFAULT_AUDIT_DIVISION_RISK_SCALES,
  getAuditCycleMonths,
  getAuditFieldworkWeeks,
  getAuditRiskLevel,
} from './utils/riskScale';
import {
  buildDefaultMilestones,
  buildDefaultPreFieldworkDocs,
  buildNextCycleEngagement,
  hydrateEngagementWorkflow,
  rescheduleEngagementData,
  UniversePlanCandidate,
} from './utils/engagementWorkflow';
import { applyTheme, getSavedTheme, ThemeMode } from './utils/theme';

// Fallback profile used when user_profiles table is empty (fresh database)
const FALLBACK_USER: UserProfile = {
  id: 'system',
  name: 'System User',
  roleTitle: 'Internal Auditor',
  fullLabel: 'System User – Internal Auditor',
  headerSubtitle: 'Internal Auditor',
  department: 'Internal Audit',
  canApproveHead: false,
  canApproveIndependent: false,
  canApproveCAE: false,
  accountStatus: 'Active',
  failedLoginCount: 0,
  isLocked: false,
  requiresPasswordChange: false,
  passwordHistory: [],
  mfaEnabled: false,
  isPrivileged: false,
};

export default function App() {
  // ── Theme state ───────────────────────────────────────────────────────────
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme());
  const toggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      return next;
    });
  };

  // ── Auth state ────────────────────────────────────────────────────────────
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);

  // Seed the default admin account (idempotent) and restore any existing session
  useEffect(() => {
    seedDefaultAdmin().then(() => {
      const existing = loadSession();
      setAuthSession(existing);
      setAuthReady(true);
    });
  }, []);

  const handleLoginSuccess = (session: AuthSession) => {
    if (!isSystemAdminRole(session.role)) setAccessMode('enforced');
    setAuthSession(session);
  };

  const handleLogout = () => {
    logout();
    setAuthSession(null);
    setAccessMode('enforced');
  };

  const handlePasswordChanged = (updatedSession: AuthSession) => {
    setAuthSession(updatedSession);
  };

  // ── Audit app state ───────────────────────────────────────────────────────
  const [engagements, setEngagements] = useState<AuditEngagement[]>([]);
  const [issues, setIssues] = useState<IssueRegisterItem[]>([]);
  const [universe, setUniverse] = useState<UniverseEntity[]>([]);
  const [preselectedPlanEntityId, setPreselectedPlanEntityId] = useState<string | null>(null);
  const [universeSearchSeed, setUniverseSearchSeed] = useState<string | null>(null);
  const [planSearchSeed, setPlanSearchSeed] = useState<string | null>(null);
  const [passwordChangeRequests, setPasswordChangeRequests] = useState<PasswordChangeRequest[]>([]);
  const [auditDivisionRiskScales, setAuditDivisionRiskScales] = useState<AuditDivisionRiskScale[]>(
    DEFAULT_AUDIT_DIVISION_RISK_SCALES
  );
  const [userProfiles, setUserProfiles] = useState<UserProfile[]>([]);
  const [masterEntityTypes, setMasterEntityTypes] = useState<string[]>(DEFAULT_ENTITY_TYPES);
  const [masterAuditCategories, setMasterAuditCategories] = useState<string[]>(DEFAULT_AUDIT_CATEGORIES);
  const [auditorDivisionAssignments, setAuditorDivisionAssignments] = useState<AuditorDivisionAssignment[]>([]);
  const [permissionMatrix, setPermissionMatrix] = useState<RolePermissionMatrixRow[]>(DEFAULT_ROLE_PERMISSIONS_MATRIX);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [accessMode, setAccessMode] = useState<'off' | 'enforced'>(() => {
    try {
      const saved = localStorage.getItem('ams_access_control_mode');
      if (saved === 'off' || saved === 'enforced') return saved;
      if (saved === 'simulated') return 'enforced';
    } catch {
      // ignore
    }
    return 'enforced';
  });
  const accessActive = accessMode !== 'off';
  const setAndPersistAccessMode = (mode: 'off' | 'enforced') => {
    setAccessMode(mode);
    try {
      localStorage.setItem('ams_access_control_mode', mode);
    } catch {
      // ignore
    }
  };
  const [dataLoading, setDataLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadCounter, setReloadCounter] = useState(0);
  const [saveAlert, setSaveAlert] = useState<{ scope: string; message: string } | null>(null);

  // Tell the user whenever a change could not be saved to the server.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onPersistError = (event: Event) => {
      const detail = (event as CustomEvent<{ scope: string; message: string }>).detail;
      setSaveAlert(detail);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setSaveAlert(null), 12000);
    };
    window.addEventListener(PERSIST_ERROR_EVENT, onPersistError);
    return () => {
      window.removeEventListener(PERSIST_ERROR_EVENT, onPersistError);
      if (timer) clearTimeout(timer);
    };
  }, []);
  const loadedSessionKeyRef = React.useRef<string>('');
  const roleSimulationProfiles = userProfiles.length > 0 ? userProfiles : USERS;

  const [frequencies, setFrequenciesState] = useState<AuditFrequencies>({
    high: 12,
    medium: 36,
    low: 48,
  });

  const refreshPasswordRequests = async () => {
    const nextRequests = await fetchPasswordChangeRequests();
    setPasswordChangeRequests(nextRequests);
  };

  // Load all data from Supabase once authenticated
  useEffect(() => {
    if (!authSession) {
      loadedSessionKeyRef.current = '';
      return;
    }
    const sessionKey = `${authSession.userId}:${authSession.requiresPasswordChange ? 'pw' : 'ok'}`;
    if (loadedSessionKeyRef.current === sessionKey) return;
    loadedSessionKeyRef.current = sessionKey;
    setDataLoading(true);
    setLoadError(null);
    Promise.all([
      fetchEngagements(),
      fetchIssues(),
      fetchUniverse(),
      fetchUserProfiles(),
      fetchFrequencies(),
      fetchAuditDivisionRiskScales(),
      fetchMasterData('app_roles', DEFAULT_ROLE_DEFINITIONS),
      fetchMasterData('role_permissions_matrix', DEFAULT_ROLE_PERMISSIONS_MATRIX),
      fetchActiveMasterData('entity_types', DEFAULT_ENTITY_TYPES),
      fetchActiveMasterData('audit_categories', DEFAULT_AUDIT_CATEGORIES),
      fetchMasterData<AuditorDivisionAssignment[]>('auditor_division_access', []),
      fetchMasterData<Array<{ id?: string; name?: string; email?: string }>>('access_users_registry', []),
      fetchSystemUsersMap(),
      fetchMasterData<NumberingConfig>('numbering_config', DEFAULT_NUMBERING_CONFIG),
      loadUsers(),
      fetchPasswordChangeRequests(),
    ]).then(([engs, iss, uni, profiles, freq, divisionScales, roles, matrix, entityTypes, auditCategories, divisionAccess, savedRegistry, sysMap, numberingCfg, sysUsersList, pwRequests]) => {
      if (numberingCfg) {
        setNumberingConfig(numberingCfg);
      }
      if (Array.isArray(roles) && roles.length > 0) {
        try {
          localStorage.setItem('ams_master_app_roles', JSON.stringify(roles));
        } catch {
          // ignore
        }
      }

      const emailByProfileId: Record<string, string> = {};
      if (Array.isArray(savedRegistry)) {
        savedRegistry.forEach((entry) => {
          if (entry?.id && entry?.email) emailByProfileId[entry.id] = entry.email;
          if (entry?.name && entry?.email) emailByProfileId[`name:${entry.name.toLowerCase()}`] = entry.email;
        });
      }

      const mergedProfiles = profiles.map((p) => {
        const regEmail = emailByProfileId[p.id] || emailByProfileId[`name:${p.name.toLowerCase()}`];
        const cleanEmail = (p.email || regEmail || '').trim().toLowerCase();
        const sys =
          sysMap[p.id] ||
          (cleanEmail ? sysMap[cleanEmail] : undefined) ||
          sysMap[`name:${p.name.trim().toLowerCase()}`];
        const role = resolveAuditRoleLabel(p.headerSubtitle, p.roleTitle);
        const legacyRole = p.headerSubtitle.replace(/\s*\(Internal Audit\)\s*$/i, '').trim().toLowerCase();
        const normalizedProfile = legacyRole === 'auditee'
          ? { ...p, headerSubtitle: role }
          : p;
        if (!sys) {
          return {
            ...normalizedProfile,
            ...(regEmail && !p.email ? { email: regEmail } : {}),
          };
        }
        return {
          ...normalizedProfile,
          email: p.email || sys.email || regEmail,
          accountStatus: (sys.isActive ? 'Active' : 'Inactive') as UserProfile['accountStatus'],
          isLocked: sys.isLocked,
          failedLoginCount: sys.failedLoginCount,
          requiresPasswordChange: sys.requiresPasswordChange,
          lastLoginDate: sys.lastLogin || p.lastLoginDate,
          isPrivileged: p.isPrivileged || isSystemAdminRole(sys.role),
        };
      });

      const unifiedProfiles = reconcileSystemAndProfileUsers(mergedProfiles, sysUsersList);
      const existingProfileIds = new Set(mergedProfiles.map((p) => p.id));
      unifiedProfiles
        .filter((p) => !existingProfileIds.has(p.id))
        .forEach((missingProfile) => {
          void upsertUserProfile(missingProfile);
        });

      // Merge all 11 built-in system roles with active roles saved in user_profiles (+ custom roles)
      const profileRoleNames: string[] = [];
      const seenRoleLower = new Set<string>();
      unifiedProfiles.forEach((p) => {
        const raw = resolveAuditRoleLabel(p.headerSubtitle, p.roleTitle);
        raw.split(',').map((part) => part.trim()).filter(Boolean).forEach((roleName) => {
          const lower = roleName.toLowerCase();
          if (!seenRoleLower.has(lower)) {
            seenRoleLower.add(lower);
            profileRoleNames.push(roleName);
          }
        });
      });
      const customRoles = Array.isArray(roles)
        ? roles
            .filter((r) => r.custom && r.name?.trim())
            .map((r) => ({
              ...r,
              name: r.name.trim().toLowerCase() === 'auditee' ? 'Issue Owner (auditee)' : r.name,
            }))
        : [];
      const syncedRoles = mergeWithDefaultRoles(profileRoleNames, customRoles);
      if (syncedRoles.length > 0) {
        try {
          localStorage.setItem('ams_master_app_roles', JSON.stringify(syncedRoles));
        } catch {
          // ignore
        }
      }

      void ensureSystemUsersForProfiles(unifiedProfiles, emailByProfileId);

      const mergedMatrix = mergeMatrixWithDefaultRows(matrix, DEFAULT_ROLE_PERMISSIONS_MATRIX);
      if (Array.isArray(matrix) && mergedMatrix.length !== matrix.length) {
        void saveMasterData('role_permissions_matrix', mergedMatrix);
      }

      setEngagements(engs.map(hydrateEngagementWorkflow));
      setIssues(iss);
      setUniverse(uni);
      setUserProfiles(unifiedProfiles);
      setAuditDivisionRiskScales(divisionScales);
      setPermissionMatrix(mergedMatrix);
      setPasswordChangeRequests(Array.isArray(pwRequests) ? pwRequests : []);
      if (Array.isArray(divisionAccess)) {
        setAuditorDivisionAssignments(divisionAccess);
      }
      if (Array.isArray(entityTypes) && entityTypes.length > 0) {
        setMasterEntityTypes(entityTypes);
      }
      if (Array.isArray(auditCategories) && auditCategories.length > 0) {
        setMasterAuditCategories(auditCategories);
      }
      if (authSession) {
        const matched = unifiedProfiles.find(
          (p) =>
            p.id === authSession.userId ||
            (authSession.email && p.email && p.email.toLowerCase() === authSession.email.toLowerCase()) ||
            p.name.toLowerCase() === authSession.fullName.toLowerCase() ||
            (authSession.username && p.email && p.email.toLowerCase().startsWith(authSession.username.toLowerCase())) ||
            (authSession.username && p.fullLabel && p.fullLabel.toLowerCase().includes(authSession.username.toLowerCase())) ||
            (authSession.username && p.employeeNumber && p.employeeNumber.toLowerCase() === authSession.username.toLowerCase())
        );
        if (matched && (authSession.role === 'admin' || authSession.role === 'user')) {
          const actualRole = resolveAuditRoleLabel(matched.headerSubtitle, matched.roleTitle);
          if (actualRole && actualRole !== authSession.role) {
            saveSession({ ...authSession, role: actualRole });
          }
        }
        const adminFallback =
          unifiedProfiles.find((p) => isSystemAdminRole(p.headerSubtitle || p.roleTitle, p.isPrivileged)) ??
          USERS.find((p) => normalizeRole(p.headerSubtitle || p.roleTitle) === 'System administrator') ??
          USERS[0] ??
          FALLBACK_USER;
        setCurrentUser(
          matched ??
          (isSystemAdminRole(authSession.role) ? adminFallback : unifiedProfiles[0] ?? USERS[0] ?? FALLBACK_USER)
        );
      } else {
        setCurrentUser(unifiedProfiles[0] ?? USERS[0] ?? FALLBACK_USER);
      }
      setFrequenciesState(freq);
    }).catch((err) => {
      console.error('Failed to load data from Supabase:', err);
      // Allow a retry to run the load again.
      loadedSessionKeyRef.current = '';
      setLoadError(err instanceof Error ? err.message : 'Could not reach the server.');
    }).finally(() => {
      setDataLoading(false);
    });
  }, [authSession, reloadCounter]);

  const handleUpdateIssue = (issue: IssueRegisterItem) => {
    setIssues((prev) => prev.map((i) => i.id === issue.id ? issue : i));
    upsertIssue(issue);
  };

  const handleBulkImport = async (
    target: BulkImportTarget,
    rows: BulkImportRow[]
  ): Promise<BulkImportResult> => {
    const failures: BulkImportResult['failures'] = [];
    const importedUniverse: UniverseEntity[] = [];
    const importedProfiles: UserProfile[] = [];
    const importedEngagements: AuditEngagement[] = [];
    const importedIssues: IssueRegisterItem[] = [];
    const engagementUpdates = new Map(engagements.map((engagement) => [engagement.id, engagement]));
    const actor = currentUser?.name ?? authSession?.fullName ?? 'System User';
    const actorEmail = getCurrentAccountEmail();

    const getText = (row: BulkImportRow, key: string): string => row.values[key]?.trim() ?? '';
    const requireNumber = (row: BulkImportRow, key: string): number => {
      const value = Number(getText(row, key));
      if (!Number.isFinite(value)) throw new Error(`${key} is not a valid number.`);
      return value;
    };
    const requireDate = (row: BulkImportRow, key: string): string => {
      const value = normalizeImportDate(getText(row, key));
      if (!value) throw new Error(`${key} is not a valid date.`);
      return value;
    };
    const findScale = (value: string) => auditDivisionRiskScales.find(
      (scale) => scale.id.toLowerCase() === value.toLowerCase() ||
        scale.name.toLowerCase() === value.toLowerCase()
    );
    const addMonths = (date: string, months: number): string => {
      const due = new Date(`${date}T00:00:00.000Z`);
      const day = due.getUTCDate();
      due.setUTCDate(1);
      due.setUTCMonth(due.getUTCMonth() + months);
      const finalDay = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth() + 1, 0)).getUTCDate();
      due.setUTCDate(Math.min(day, finalDay));
      return due.toISOString().slice(0, 10);
    };

    for (const row of rows) {
      try {
        const values = row.values;
        if (target === 'universe') {
          const scale = findScale(getText(row, 'audit_division'));
          if (!scale) throw new Error('Configured audit division could not be resolved.');
          const likelihood = requireNumber(row, 'likelihood');
          const impact = requireNumber(row, 'impact');
          const score = getText(row, 'risk_score')
            ? requireNumber(row, 'risk_score')
            : likelihood * impact;
          const riskLevel = getAuditRiskLevel(score, scale.id, auditDivisionRiskScales);
          const requestedCycle = getText(row, 'cycle_months');
          const cycleMonths = requestedCycle
            ? requireNumber(row, 'cycle_months')
            : getAuditCycleMonths(riskLevel, scale.id, auditDivisionRiskScales, frequencies);
          const lastAuditedIso = requireDate(row, 'last_audited');
          const code = getText(row, 'code') || formatIdentifier(
            'AU',
            nextIdentifierSequence([...universe, ...importedUniverse], 'AU')
          );
          const entity: UniverseEntity = {
            id: code.toLowerCase(),
            code,
            name: getText(row, 'name'),
            division: getText(row, 'division'),
            auditDivisionId: scale.id,
            category: getText(row, 'entity_type'),
            likelihood,
            impact,
            riskScore: score,
            riskLevel,
            lastAudited: formatDateForDisplay(lastAuditedIso),
            nextDue: formatDateForDisplay(addMonths(lastAuditedIso, cycleMonths)),
            cycleMonths,
            defaultLead: getText(row, 'default_lead'),
            riskNotes: getText(row, 'risk_notes'),
            addedBy: actorEmail,
            modifiedBy: actorEmail,
            modifiedAt: new Date().toISOString(),
          };
          const error = await upsertUniverseEntity(entity);
          if (error) throw new Error(error);
          importedUniverse.push(entity);
        } else if (target === 'profiles') {
          const name = getText(row, 'name');
          const roleTitle = getText(row, 'role_title');
          const id = formatIdentifier(
            'IA',
            nextIdentifierSequence([...userProfiles, ...importedProfiles], 'IA')
          ).toLowerCase();
          const profile: UserProfile = {
            id,
            name,
            email: getText(row, 'email').toLowerCase(),
            roleTitle,
            fullLabel: `${name} – ${roleTitle}`,
            headerSubtitle: getText(row, 'header_subtitle') || roleTitle,
            department: getText(row, 'department'),
            canApproveHead: parseImportBoolean(getText(row, 'can_approve_head')),
            canApproveIndependent: parseImportBoolean(getText(row, 'can_approve_independent')),
            canApproveCAE: parseImportBoolean(getText(row, 'can_approve_cae')),
            employeeNumber: getText(row, 'employee_number'),
            accountStatus: 'Active',
            failedLoginCount: 0,
            isLocked: false,
            requiresPasswordChange: false,
            passwordHistory: [],
            mfaEnabled: false,
            isPrivileged: false,
          };
          const error = await upsertUserProfile(profile);
          if (error) throw new Error(error);
          const username = getText(row, 'username');
          if (username) {
            if (!authSession || !isSystemAdminRole(authSession.role)) {
              const rollbackError = await deleteUserProfile(profile.id);
              if (rollbackError) importedProfiles.push(profile);
              throw new Error(
                rollbackError
                  ? `Login creation requires an admin; profile rollback also failed: ${rollbackError}`
                  : 'Login creation requires an admin. The imported profile was rolled back.'
              );
            }
            const accountResult = await adminAddUser(authSession, {
              id: profile.id,
              username,
              fullName: profile.name,
              email: profile.email ?? '',
              role: resolveAuditRoleLabel(profile.headerSubtitle, profile.roleTitle),
              password: getText(row, 'initial_password'),
            });
            if (!accountResult.success) {
              const rollbackError = await deleteUserProfile(profile.id);
              if (rollbackError) importedProfiles.push(profile);
              throw new Error(
                rollbackError
                  ? `Login creation failed (${accountResult.error ?? 'unknown error'}); profile rollback also failed: ${rollbackError}`
                  : `Login creation failed: ${accountResult.error ?? 'unknown error'}. The imported profile was rolled back.`
              );
            }
          }
          importedProfiles.push(profile);
        } else if (target === 'annual_plan') {
          const entity = universe.find(
            (item) => item.code.toLowerCase() === getText(row, 'entity_code').toLowerCase()
          );
          const scale = findScale(getText(row, 'audit_division'));
          if (!entity) throw new Error('Audit Universe entity could not be resolved.');
          if (!scale) throw new Error('Configured audit division could not be resolved.');
          const startDate = requireDate(row, 'start_date');
          const endDate = requireDate(row, 'end_date');
          const year = getText(row, 'year') ? requireNumber(row, 'year') : Number(startDate.slice(0, 4));
          const allKnownEngagements = [...engagements, ...importedEngagements];
          const rawRef = getText(row, 'ref');
          const ref = rawRef || nextUniqueYearIdentifier(allKnownEngagements, 'AE', year);
          const matchedExisting = allKnownEngagements.find(
            (item) => item.ref.trim().toLowerCase() === ref.trim().toLowerCase()
          );
          const likelihood = requireNumber(row, 'likelihood');
          const impact = requireNumber(row, 'impact');
          const riskScore = likelihood * impact;
          const riskLevel = getAuditRiskLevel(riskScore, scale.id, auditDivisionRiskScales);
          const fieldworkWeeks = getAuditFieldworkWeeks(riskLevel, scale.id, auditDivisionRiskScales);
          const budgetedHours = requireNumber(row, 'budgeted_hours');
          const title = getText(row, 'title');
          const engagement: AuditEngagement = {
            id: matchedExisting?.id || ref.toLowerCase(),
            ref,
            year,
            title,
            category: getText(row, 'audit_type'),
            department: entity.division,
            auditDivisionId: scale.id,
            entityName: entity.name,
            likelihood,
            impact,
            riskScore,
            riskLevel,
            lead: getText(row, 'lead'),
            headReviewer: getText(row, 'head_reviewer'),
            independentReviewer: getText(row, 'independent_reviewer') || 'Not needed',
            startDate,
            endDate,
            objectives: getText(row, 'objectives'),
            scope: getText(row, 'scope'),
            criteria: getText(row, 'criteria'),
            addresseeName: getText(row, 'addressee_name'),
            addresseeTitle: getText(row, 'addressee_title'),
            copyFurnished: getText(row, 'copy_furnished'),
            durationDays: Math.floor((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1,
            budgetedHours,
            status: getText(row, 'status'),
            readyRatio: '0/9 ready',
            lifecycleStage: 1,
            fieldworkPct: 0,
            fieldworkDayCurrent: 0,
            fieldworkDayTotal: fieldworkWeeks * 5,
            reportStatus: 'Draft',
            reportRef: ref.replace(/^AE-/i, 'IA-') + '-RPT',
            executiveSummary: getText(row, 'executive_summary') || getText(row, 'objectives'),
            addedBy: actorEmail,
            modifiedBy: actorEmail,
            modifiedAt: new Date().toISOString(),
            workingNotes: [],
            findings: [],
            timelineActivities: [],
            files: [],
            activityLog: [{
              id: createActivityLogId(),
              timestamp: new Date().toLocaleString('en-GB'),
              actor,
              action: `${ref} imported into the Annual Audit Plan`,
            }],
          };
          const error = await upsertEngagement(engagement);
          if (error) throw new Error(error);
          importedEngagements.push(engagement);
        } else if (target === 'working_notes') {
          const engagement = [...engagementUpdates.values()].find(
            (item) => item.ref.toLowerCase() === getText(row, 'audit_ref').toLowerCase() ||
              item.id.toLowerCase() === getText(row, 'audit_ref').toLowerCase()
          );
          if (!engagement) throw new Error('Engagement could not be resolved.');
          const ref = getText(row, 'ref') || formatIdentifier(
            'WP',
            nextIdentifierSequence(engagement.workingNotes, 'WP')
          );
          const conclusion = getText(row, 'conclusion');
          const note: WorkingNote = {
            id: ref.toLowerCase(),
            ref,
            title: getText(row, 'title'),
            controlArea: getText(row, 'control_area'),
            author: getText(row, 'author') || actor,
            status: (getText(row, 'status') || 'Draft') as WorkingNote['status'],
            hasException: conclusion === 'Exception noted',
            updatedAt: new Date().toISOString(),
            testingProcedure: getText(row, 'testing_procedure'),
            observations: getText(row, 'observations'),
            conclusion,
            addedBy: actorEmail,
            modifiedBy: actorEmail,
            modifiedAt: new Date().toISOString(),
          };
          const error = await upsertWorkingNote(engagement.id, note);
          if (error) throw new Error(error);
          engagementUpdates.set(engagement.id, {
            ...engagement,
            workingNotes: [...engagement.workingNotes, note],
          });
        } else if (target === 'findings') {
          const engagement = [...engagementUpdates.values()].find(
            (item) => item.ref.toLowerCase() === getText(row, 'audit_ref').toLowerCase() ||
              item.id.toLowerCase() === getText(row, 'audit_ref').toLowerCase()
          );
          if (!engagement) throw new Error('Engagement could not be resolved.');
          const ref = getText(row, 'ref') || formatIdentifier(
            'FN',
            nextIdentifierSequence(engagement.findings, 'FN')
          );
          const finding: AuditFinding = {
            id: ref.toLowerCase(),
            ref,
            title: getText(row, 'title'),
            severity: getText(row, 'severity'),
            category: getText(row, 'category'),
            condition: getText(row, 'condition'),
            criteria: getText(row, 'criteria'),
            cause: getText(row, 'cause'),
            effect: getText(row, 'effect'),
            recommendation: getText(row, 'recommendation'),
            owner: getText(row, 'owner'),
            targetDate: formatDateForDisplay(requireDate(row, 'target_date')),
            status: 'Open',
            linkedNoteRef: getText(row, 'linked_note_ref'),
            addedBy: actorEmail,
            modifiedBy: actorEmail,
            modifiedAt: new Date().toISOString(),
          };
          const error = await upsertFinding(engagement.id, finding);
          if (error) throw new Error(error);
          engagementUpdates.set(engagement.id, {
            ...engagement,
            findings: [...engagement.findings, finding],
          });
        } else {
          const engagement = [...engagementUpdates.values()].find(
            (item) => item.ref.toLowerCase() === getText(row, 'audit_ref').toLowerCase() ||
              item.id.toLowerCase() === getText(row, 'audit_ref').toLowerCase()
          );
          if (!engagement) throw new Error('Engagement could not be resolved.');
          const originalDueIso = requireDate(row, 'original_due');
          const currentDueIso = getText(row, 'current_due')
            ? requireDate(row, 'current_due')
            : originalDueIso;
          const status = (getText(row, 'status') || 'Open') as IssueRegisterItem['status'];
          const today = new Date().toISOString().slice(0, 10);
          const dayDifference = Math.ceil(
            (Date.parse(`${currentDueIso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000
          );
          const ref = getText(row, 'ref') || formatIdentifier(
            'IS',
            nextIdentifierSequence([...issues, ...importedIssues], 'IS')
          );
          const issue: IssueRegisterItem = {
            id: ref.toLowerCase(),
            ref,
            title: getText(row, 'title'),
            auditRef: engagement.ref,
            auditTitle: engagement.title,
            severity: getText(row, 'severity'),
            owner: getText(row, 'owner'),
            ownerUnit: getText(row, 'owner_unit'),
            originalDue: formatDateForDisplay(originalDueIso),
            currentDue: formatDateForDisplay(currentDueIso),
            extensionCount: getText(row, 'extension_count') ? requireNumber(row, 'extension_count') : 0,
            daysStatus: status === 'Closed'
              ? `Closed ${formatDateForDisplay(today)}`
              : dayDifference < 0
                ? `${Math.abs(dayDifference)} days overdue`
                : `${dayDifference} days remaining`,
            isOverdue: status !== 'Closed' && dayDifference < 0,
            isDueSoon: status !== 'Closed' && dayDifference >= 0 && dayDifference <= 30,
            status,
            actionPlanSummary: getText(row, 'action_plan_summary'),
            evidenceNote: getText(row, 'evidence_note') || undefined,
            addedBy: actorEmail,
            modifiedBy: actorEmail,
            modifiedAt: new Date().toISOString(),
          };
          const error = await upsertIssue(issue);
          if (error) throw new Error(error);
          importedIssues.push(issue);
        }
      } catch (error) {
        failures.push({
          line: row.line,
          message: error instanceof Error ? error.message : 'Row could not be imported.',
        });
      }
    }

    if (importedUniverse.length) setUniverse((previous) => [...importedUniverse, ...previous]);
    if (importedProfiles.length) setUserProfiles((previous) => [...importedProfiles, ...previous]);
    if (importedEngagements.length) setEngagements((previous) => [...importedEngagements, ...previous]);
    if (target === 'working_notes' || target === 'findings') {
      setEngagements((previous) => previous.map((engagement) => engagementUpdates.get(engagement.id) ?? engagement));
    }
    if (importedIssues.length) setIssues((previous) => [...importedIssues, ...previous]);

    return { imported: rows.length - failures.length, failures };
  };

  const handleAddUniverseEntity = (entity: UniverseEntity) => {
    const actorEmail = getCurrentAccountEmail();
    const prepared: UniverseEntity = {
      ...entity,
      addedBy: entity.addedBy || actorEmail,
      modifiedBy: entity.modifiedBy || actorEmail,
      modifiedAt: entity.modifiedAt || new Date().toISOString(),
    };
    setUniverse((prev) => [prepared, ...prev]);
    upsertUniverseEntity(prepared);
  };

  const handleUpdateUniverseEntity = (entity: UniverseEntity) => {
    setUniverse((prev) => prev.map((item) => item.id === entity.id ? entity : item));
    upsertUniverseEntity(entity);
  };

  const handleUpdateEngagement = (engagement: AuditEngagement) => {
    const hydrated = hydrateEngagementWorkflow(engagement);
    // Save activity-log entries that were added by this update (they live in their own table).
    const previous = engagements.find((item) => item.id === hydrated.id);
    const knownLogIds = new Set((previous?.activityLog ?? []).map((entry) => entry.id));
    hydrated.activityLog
      .filter((entry) => entry.id && !knownLogIds.has(entry.id))
      .forEach((entry) => void insertActivityLog(hydrated.id, entry));
    setEngagements((prev) => prev.map((item) => item.id === hydrated.id ? hydrated : item));
    upsertEngagement(hydrated);
  };

  const handleDeleteEngagement = (engagementId: string) => {
    const removed = engagements.find((item) => item.id === engagementId);
    if (!removed) return;
    setEngagements((prev) => prev.filter((item) => item.id !== engagementId));
    if (selectedEngagementId === engagementId) setSelectedEngagementId(null);
    void deleteEngagement(engagementId).then((error) => {
      // Restore the record if the server refused, so the screen matches what is stored.
      if (error) setEngagements((prev) => (prev.some((item) => item.id === engagementId) ? prev : [removed, ...prev]));
    });
  };

  const handleBulkReplaceEngagements = (updatedList: AuditEngagement[]) => {
    const byId = new Map(updatedList.map((e) => [e.id, hydrateEngagementWorkflow(e)]));
    setEngagements((prev) =>
      prev.map((item) => {
        const next = byId.get(item.id);
        if (next && next !== item) {
          upsertEngagement(next);
          return next;
        }
        return item;
      })
    );
  };

  const handleUpdateWorkingNote = (engagementId: string, updatedNote: WorkingNote) => {
    upsertWorkingNote(engagementId, updatedNote);
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        const nextNotes = eng.workingNotes.map((w) => (w.id === updatedNote.id ? updatedNote : w));
        const logEntry = {
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
          actor: currentUser?.name ?? '',
          action: `${updatedNote.ref} updated (${updatedNote.status})`,
        };
        const nextEng = hydrateEngagementWorkflow({
          ...eng,
          workingNotes: nextNotes,
          activityLog: [logEntry, ...eng.activityLog],
        });
        upsertEngagement(nextEng);
        insertActivityLog(engagementId, logEntry);
        return nextEng;
      })
    );
  };

  const handleRescheduleEngagement = (
    engagementId: string,
    newStartIso: string,
    newEndIso: string,
    reason: string,
    newStatus: string
  ) => {
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        const rescheduled = hydrateEngagementWorkflow(
          rescheduleEngagementData(eng, newStartIso, newEndIso, reason, newStatus, currentUser?.name ?? 'Internal Audit')
        );
        upsertEngagement(rescheduled);
        if (rescheduled.activityLog[0]) {
          insertActivityLog(engagementId, rescheduled.activityLog[0]);
        }
        return rescheduled;
      })
    );
  };

  const handleScheduleNextCycle = (engagementId: string, cycleMonths: number) => {
    const source = engagements.find((e) => e.id === engagementId);
    if (!source) return;
    const nextEng = buildNextCycleEngagement(
      source,
      cycleMonths,
      engagements,
      currentUser?.name ?? getCurrentAccountEmail()
    );
    setEngagements((prev) => [nextEng, ...prev]);
    upsertEngagement(nextEng);
  };

  const handleReleaseIssuesFromReport = (engagement: AuditEngagement, includedFindingIds: string[]) => {
    const includedSet = new Set(includedFindingIds);
    const created: IssueRegisterItem[] = [];
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayLabel = formatDateForDisplay(todayIso);

    engagement.findings.forEach((f) => {
      if (!includedSet.has(f.id)) return;
      const alreadyExists = issues.some(
        (iss) =>
          iss.linkedFindingId === f.id ||
          (iss.auditRef.trim().toLowerCase() === engagement.ref.trim().toLowerCase() &&
            iss.title.trim().toLowerCase() === f.title.trim().toLowerCase())
      );
      if (alreadyExists) return;

      const nextIssSeq = nextIdentifierSequence([...issues, ...created], 'IS');
      const ref = formatConfiguredIdentifier('issue', nextIssSeq, engagement.year);
      const targetIso = toDateInputValue(f.targetDate) || todayIso;
      const diffDays = Math.ceil((Date.parse(`${targetIso}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000);
      const newIssue: IssueRegisterItem = {
        id: ref.toLowerCase(),
        ref,
        title: f.title,
        auditRef: engagement.ref,
        auditTitle: engagement.title,
        severity: f.severity,
        owner: f.owner || engagement.addresseeName || 'Management',
        ownerUnit: engagement.department || 'Business Unit',
        originalDue: f.targetDate || todayLabel,
        currentDue: f.targetDate || todayLabel,
        extensionCount: 0,
        daysStatus: diffDays < 0 ? `${Math.abs(diffDays)} days overdue` : `${diffDays} days remaining`,
        isOverdue: diffDays < 0,
        isDueSoon: diffDays >= 0 && diffDays <= 30,
        status: 'Open',
        progress: 0,
        monitor: engagement.lead,
        approver: engagement.headReviewer,
        escalation: engagement.independentReviewer,
        auditeeHead: engagement.addresseeName,
        linkedFindingId: f.id,
        actionPlanSummary: f.recommendation,
        updates: [
          {
            id: `iu-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            at: todayLabel,
            by: currentUser?.name ?? 'Chief Audit Executive',
            role: 'Chief Audit Executive',
            kind: 'decision',
            note: `Released from approved audit report ${engagement.reportRef} (${f.ref}).`,
            progressPct: 0,
          },
        ],
        addedBy: getCurrentAccountEmail(),
        modifiedBy: getCurrentAccountEmail(),
        modifiedAt: new Date().toISOString(),
      };
      created.push(newIssue);
      upsertIssue(newIssue);
    });

    if (created.length > 0) {
      setIssues((prev) => [...created, ...prev]);
    }
  };

  const handleRespondDocumentRequest = (
    engagementId: string,
    requestId: string,
    payload: {
      message?: string;
      uploadedFile?: { name: string; size: string };
      markSubmitted?: boolean;
    }
  ) => {
    const todayStr = formatDateForDisplay(new Date().toISOString().slice(0, 10));
    const actorName = currentUser?.name ?? 'Auditee';
    const actorRole = currentUser?.headerSubtitle || currentUser?.roleTitle || 'Auditee';

    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        let addedFile: AuditFile | null = null;
        if (payload.uploadedFile) {
          addedFile = {
            id: `af-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            name: payload.uploadedFile.name,
            folder: 'Working paper evidence',
            size: payload.uploadedFile.size,
            uploadedBy: actorName,
            uploadedAt: todayStr,
          };
          insertFile(engagementId, addedFile);
        }

        const nextReqs = (eng.documentRequests ?? []).map((req) => {
          if (req.id !== requestId) return req;
          const nextMsgs = payload.message?.trim()
            ? [
                ...req.messages,
                {
                  id: `drm-${Date.now()}`,
                  at: todayStr,
                  by: actorName,
                  role: actorRole,
                  text: payload.message.trim(),
                },
              ]
            : req.messages;
          return {
            ...req,
            status: payload.markSubmitted || addedFile ? ('Submitted' as const) : req.status,
            fileIds: addedFile ? [...req.fileIds, addedFile.id] : req.fileIds,
            messages: nextMsgs,
          };
        });

        const logEntry = {
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: todayStr,
          actor: actorName,
          action: addedFile ? `Auditee uploaded PBC evidence (${addedFile.name})` : 'Auditee posted PBC response',
        };
        const nextEng = hydrateEngagementWorkflow({
          ...eng,
          documentRequests: nextReqs,
          files: addedFile ? [addedFile, ...eng.files] : eng.files,
          activityLog: [logEntry, ...eng.activityLog],
        });
        upsertEngagement(nextEng);
        insertActivityLog(engagementId, logEntry);
        return nextEng;
      })
    );
  };

  const handleReplySharedNote = (engagementId: string, noteId: string, message: string) => {
    const clean = message.trim();
    if (!clean) return;
    const todayStr = formatDateForDisplay(new Date().toISOString().slice(0, 10));
    const actorName = currentUser?.name ?? 'Auditee';
    const actorRole = currentUser?.headerSubtitle || currentUser?.roleTitle || 'Auditee';
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        const nextNotes = eng.workingNotes.map((wn) => {
          if (wn.id !== noteId) return wn;
          const updatedWn: WorkingNote = {
            ...wn,
            comments: [
              ...(wn.comments ?? []),
              {
                id: `wnc-${Date.now()}`,
                at: todayStr,
                by: actorName,
                role: actorRole,
                text: clean,
                visibility: 'Shared with auditee',
              },
            ],
          };
          upsertWorkingNote(engagementId, updatedWn);
          return updatedWn;
        });
        const nextEng = hydrateEngagementWorkflow({ ...eng, workingNotes: nextNotes });
        upsertEngagement(nextEng);
        return nextEng;
      })
    );
  };

  const handleDraftSelectedFromUniverse = (candidates: UniversePlanCandidate[], targetYear: number) => {
    const created: AuditEngagement[] = [];
    const actorEmail = getCurrentAccountEmail();

    candidates.forEach((cand) => {
      const fallbackSeq = engagements.length + created.length + 1;
      const customAuditRef = formatConfiguredIdentifier('audit', fallbackSeq, targetYear);
      const ref = customAuditRef.startsWith('AE-')
        ? nextUniqueYearIdentifier([...engagements, ...created], 'AE', targetYear)
        : customAuditRef;
      const seqNum = Number(ref.match(/(\d+)$/)?.[1] || fallbackSeq);
      const scale = auditDivisionRiskScales.find((s) => s.id === cand.entity.auditDivisionId);
      const riskLevel = getAuditRiskLevel(cand.entity.riskScore, cand.entity.auditDivisionId, auditDivisionRiskScales);
      const weeks = getAuditFieldworkWeeks(riskLevel, cand.entity.auditDivisionId, auditDivisionRiskScales);
      const baseEng: AuditEngagement = {
        id: ref.toLowerCase(),
        ref,
        year: targetYear,
        title: `${cand.entity.name} Audit`,
        category: cand.entity.category || 'Operational audit',
        department: cand.entity.division || scale?.name || 'Operations',
        auditDivisionId: cand.entity.auditDivisionId,
        entityName: cand.entity.name,
        likelihood: cand.entity.likelihood,
        impact: cand.entity.impact,
        riskScore: cand.entity.riskScore,
        riskLevel,
        lead: cand.entity.defaultLead || 'Unassigned',
        headReviewer: 'M. Santos',
        independentReviewer: riskLevel === 'High' ? 'A. Villanueva' : 'Not needed',
        startDate: formatDateForDisplay(cand.suggestedStartIso),
        endDate: formatDateForDisplay(cand.suggestedEndIso),
        objectives: `Assess design and operating effectiveness of controls for ${cand.entity.name}.`,
        scope: `End-to-end review of ${cand.entity.name} processes, governance, and compliance controls.`,
        criteria: cand.entity.riskNotes || 'Internal Bank Policies & BSP Regulatory Standards',
        durationDays: weeks * 5,
        budgetedHours: cand.suggestedHours,
        status: 'Planned',
        readyRatio: '0/9 ready',
        lifecycleStage: 1,
        fieldworkPct: 0,
        fieldworkDayCurrent: 0,
        fieldworkDayTotal: weeks * 5,
        reportStatus: 'Draft',
        reportRef: formatConfiguredIdentifier('report', seqNum, targetYear),
        executiveSummary: '',
        workingNotes: [],
        findings: [],
        timelineActivities: [],
        files: [],
        activityLog: [
          {
            id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: formatDateForDisplay(new Date().toISOString().slice(0, 10)),
            actor: currentUser?.name ?? actorEmail,
            action: `${ref} drafted from Audit Universe (${cand.reasonTag})`,
          },
        ],
        addedBy: actorEmail,
        modifiedBy: actorEmail,
        modifiedAt: new Date().toISOString(),
      };
      const hydrated = hydrateEngagementWorkflow({
        ...baseEng,
        workflowMilestones: buildDefaultMilestones(baseEng),
        preFieldworkDocs: buildDefaultPreFieldworkDocs(baseEng),
      });
      created.push(hydrated);
      upsertEngagement(hydrated);
    });

    if (created.length > 0) {
      setEngagements((prev) => [...created, ...prev]);
    }
    setPreselectedPlanEntityId(null);
  };

  const handleDeleteUniverseEntity = (id: string) => {
    const removed = universe.find((u) => u.id === id);
    setUniverse((prev) => prev.filter((u) => u.id !== id));
    void deleteUniverseEntity(id).then((error) => {
      // Put the record back so the screen matches what is actually stored.
      if (error && removed) setUniverse((prev) => (prev.some((u) => u.id === id) ? prev : [removed, ...prev]));
    });
  };

  const handleAddUserProfile = (profile: UserProfile) => {
    setUserProfiles((prev) => [...prev, profile]);
    upsertUserProfile(profile);
  };

  const handleUpdateUserProfile = (profile: UserProfile) => {
    const existing = userProfiles.find((p) => p.id === profile.id);
    const mergedProfile = existing ? { ...existing, ...profile } : profile;
    setUserProfiles((prev) => {
      const exists = prev.some((p) => p.id === profile.id);
      return exists
        ? prev.map((p) => (p.id === profile.id ? mergedProfile : p))
        : [...prev, mergedProfile];
    });
    setCurrentUser((prev) => (prev && prev.id === profile.id ? mergedProfile : prev));
    void upsertUserProfile(mergedProfile);
  };

  const handleDeleteUserProfile = (id: string) => {
    const target = userProfiles.find((p) => p.id === id);
    setUserProfiles((prev) => prev.filter((p) => p.id !== id));
    void deleteUserProfile(id).then((error) => {
      if (error && target) setUserProfiles((prev) => (prev.some((p) => p.id === id) ? prev : [...prev, target]));
      else void deleteUnifiedSystemUser(id, { email: target?.email, fullName: target?.name });
    });
  };

  const handleSaveSizing = (configs: SizingConfig[]) => {
    saveSizingConfigs(configs);
  };

  // Navigation & Lifecycle Progress State
  const [activeTab, setActiveTab] = useState<MainTabId>('overview');
  const [readmeInitialSection, setReadmeInitialSection] = useState<ReadmeSectionId>('overview');
  const [activeLifecycleStage, setActiveLifecycleStage] = useState<LifecycleStageId>(1);
  const [selectedEngagementId, setSelectedEngagementId] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<EngagementSubTabId>('dashboard');

  const accessRole = currentUser?.headerSubtitle || currentUser?.roleTitle || '';
  const normalizedAccessRole = normalizeRole(accessRole);
  const isAdminViewer = Boolean(
    authSession &&
      (isSystemAdminRole(authSession.role) ||
        isSystemAdminRole(accessRole, currentUser?.isPrivileged))
  );
  const currentUserEmailLower = (currentUser?.email || authSession?.email || '').trim().toLowerCase();
  const currentUserNameLower = (currentUser?.name || authSession?.fullName || '').trim().toLowerCase();
  const currentUserUsernameLower = (authSession?.username || '').trim().toLowerCase();
  const emailLocalPart = currentUserEmailLower.includes('@')
    ? currentUserEmailLower.split('@')[0].trim()
    : '';
  const userIdentityTokens = new Set(
    [
      currentUserEmailLower,
      (authSession?.email || '').trim().toLowerCase(),
      currentUserUsernameLower,
      emailLocalPart,
      currentUserNameLower,
      (authSession?.fullName || '').trim().toLowerCase(),
    ].filter((token) => token.length >= 2)
  );
  const matchesCurrentUser = (rawValue?: string | null): boolean => {
    if (!rawValue) return false;
    const normalizedRaw = rawValue.trim().toLowerCase();
    if (!normalizedRaw) return false;
    return normalizedRaw
      .split(/[,;]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .some((part) => {
        if (userIdentityTokens.has(part)) return true;
        const stripped = part.replace(/\s*\([^)]*\)\s*/g, '').replace(/\s*[–—-]\s.*$/, '').trim();
        if (stripped && userIdentityTokens.has(stripped)) return true;
        if (currentUserEmailLower && part.includes(currentUserEmailLower)) return true;
        return false;
      });
  };

  const isDivisionHead = normalizedAccessRole === 'Audit Division Head';
  const isAuditeeViewer = normalizedAccessRole.toLowerCase().includes('auditee');

  const divisionAssignment = auditorDivisionAssignments.find(
    (item) =>
      (currentUserEmailLower && item.auditorEmail.trim().toLowerCase() === currentUserEmailLower) ||
      (currentUserNameLower && item.auditorName.trim().toLowerCase() === currentUserNameLower)
  );
  const inferredDivisionIds = (() => {
    if (!isDivisionHead) return [] as string[];
    if (divisionAssignment?.divisionIds?.length) return divisionAssignment.divisionIds;
    const roleHint = `${currentUser?.department || ''} ${currentUser?.roleTitle || ''}`.toLowerCase();
    const byDept = auditDivisionRiskScales
      .filter((s) => {
        const divName = s.name.trim().toLowerCase();
        return divName.length > 2 && (roleHint.includes(divName) || divName.split(/\W+/).some((w) => w.length > 3 && roleHint.includes(w)));
      })
      .map((s) => s.id);
    if (byDept.length > 0) return byDept;
    const byEngs = [
      ...new Set(
        engagements
          .filter(
            (e) =>
              e.auditDivisionId &&
              (matchesCurrentUser(e.headReviewer) ||
                matchesCurrentUser(e.lead) ||
                matchesCurrentUser(e.independentReviewer) ||
                matchesCurrentUser(e.addedBy))
          )
          .map((e) => e.auditDivisionId!)
      ),
    ];
    return byEngs;
  })();

  const activeDivisionScopeIds =
    accessActive && !isAdminViewer
      ? isDivisionHead && inferredDivisionIds.length > 0
        ? inferredDivisionIds
        : divisionAssignment?.limitAccessToDivisions && divisionAssignment.divisionIds.length > 0
        ? divisionAssignment.divisionIds
        : null
      : null;

  const allowedDivisionNames = new Set(
    (activeDivisionScopeIds ?? [])
      .map((id) => auditDivisionRiskScales.find((s) => s.id === id)?.name.trim().toLowerCase())
      .filter((n): n is string => Boolean(n))
  );

  const matchesActiveDivision = (divId?: string, textFields: Array<string | undefined> = []): boolean => {
    if (!activeDivisionScopeIds) return true;
    if (divId && activeDivisionScopeIds.includes(divId)) return true;
    return textFields.some((val) => {
      const lower = (val || '').trim().toLowerCase();
      if (!lower) return false;
      if (allowedDivisionNames.has(lower)) return true;
      return [...allowedDivisionNames].some((name) => lower.includes(name) || name.includes(lower));
    });
  };

  const scopedEngagements = isAdminViewer
    ? engagements
    : engagements.filter((e) => {
        if (isAuditeeViewer) {
          const contacts = e.auditeeContacts ?? [];
          const inContacts = contacts.some((c) => matchesCurrentUser(c));
          const inFindings = e.findings.some((f) => matchesCurrentUser(f.owner));
          if (contacts.length > 0) {
            return inContacts || inFindings;
          }
          return (
            matchesCurrentUser(e.addresseeName) ||
            matchesCurrentUser(e.copyFurnished) ||
            inFindings
          );
        }
        if (isDivisionHead && activeDivisionScopeIds) {
          return (
            matchesActiveDivision(e.auditDivisionId, [e.department, e.category]) ||
            matchesCurrentUser(e.addedBy)
          );
        }
        const createdOrAssigned =
          matchesCurrentUser(e.addedBy) ||
          matchesCurrentUser(e.lead) ||
          matchesCurrentUser(e.headReviewer) ||
          matchesCurrentUser(e.independentReviewer) ||
          matchesCurrentUser(e.addresseeName) ||
          matchesCurrentUser(e.copyFurnished) ||
          (e.teamMembers ?? []).some((m) => matchesCurrentUser(m.name)) ||
          (e.auditeeContacts ?? []).some((c) => matchesCurrentUser(c)) ||
          e.workingNotes.some((wn) => matchesCurrentUser(wn.addedBy) || matchesCurrentUser(wn.author)) ||
          e.findings.some((f) => matchesCurrentUser(f.addedBy) || matchesCurrentUser(f.owner));
        if (!createdOrAssigned) return false;
        return matchesActiveDivision(e.auditDivisionId, [e.department, e.category]);
      });

  const scopedEngagementRefs = new Set(scopedEngagements.map((e) => e.ref.trim().toLowerCase()));
  const scopedEngagementEntities = new Set(scopedEngagements.map((e) => e.entityName.trim().toLowerCase()));

  const scopedUniverse = isAdminViewer
    ? universe
    : universe.filter((u) => {
        if (isDivisionHead && activeDivisionScopeIds) {
          return (
            matchesActiveDivision(u.auditDivisionId, [u.division, u.category]) ||
            scopedEngagementEntities.has(u.name.trim().toLowerCase()) ||
            matchesCurrentUser(u.addedBy)
          );
        }
        const createdOrAssigned =
          matchesCurrentUser(u.addedBy) ||
          matchesCurrentUser(u.defaultLead) ||
          scopedEngagementEntities.has(u.name.trim().toLowerCase());
        if (!createdOrAssigned) return false;
        return matchesActiveDivision(u.auditDivisionId, [u.division]);
      });

  const scopedIssues = isAdminViewer
    ? issues
    : issues.filter((iss) => {
        if (isDivisionHead && activeDivisionScopeIds) {
          return (
            scopedEngagementRefs.has((iss.auditRef || '').trim().toLowerCase()) ||
            matchesActiveDivision(undefined, [iss.ownerUnit]) ||
            matchesCurrentUser(iss.addedBy)
          );
        }
        const createdOrAssigned =
          matchesCurrentUser(iss.addedBy) ||
          matchesCurrentUser(iss.owner) ||
          matchesCurrentUser(iss.monitor) ||
          matchesCurrentUser(iss.approver) ||
          matchesCurrentUser(iss.escalation) ||
          matchesCurrentUser(iss.auditeeHead) ||
          scopedEngagementRefs.has((iss.auditRef || '').trim().toLowerCase());
        if (!createdOrAssigned) return false;
        if (!activeDivisionScopeIds) return true;
        return (
          scopedEngagementRefs.has((iss.auditRef || '').trim().toLowerCase()) ||
          matchesActiveDivision(undefined, [iss.ownerUnit])
        );
      });

  const scopedSelectedEngagement =
    scopedEngagements.find((e) => e.id === selectedEngagementId) || null;

  // Synchronize Main Tab selection with Audit Lifecycle Breadcrumb progress
  const handleSelectTab = (tab: MainTabId) => {
    setActiveTab(tab);
    switch (tab) {
      case 'overview':
      case 'universe':
      case 'annual-plan':
      case 'timeline':
      case 'readme':
        setActiveLifecycleStage(1);
        break;
      case 'my-audits':
        setActiveLifecycleStage(4);
        break;
      case 'fieldwork':
        if (scopedSelectedEngagement) {
          setActiveLifecycleStage(scopedSelectedEngagement.lifecycleStage);
        } else {
          setActiveLifecycleStage(2);
        }
        break;
      case 'issues':
        setActiveLifecycleStage(5);
        break;
      case 'settings':
      case 'master-data':
      case 'setup':
      case 'access':
      case 'profile':
        setActiveLifecycleStage(1);
        break;
    }
  };

  const handleSelectLifecycleStage = (stageId: LifecycleStageId) => {
    setActiveLifecycleStage(stageId);

    switch (stageId) {
      case 1:
        setActiveTab('annual-plan');
        break;
      case 2:
        setActiveTab('fieldwork');
        if (!scopedSelectedEngagement && scopedEngagements[0]) {
          setSelectedEngagementId(scopedEngagements[0].id);
        }
        setActiveSubTab('dashboard');
        break;
      case 3:
        setActiveTab('fieldwork');
        if (!scopedSelectedEngagement && scopedEngagements[0]) {
          setSelectedEngagementId(scopedEngagements[0].id);
        }
        setActiveSubTab('findings');
        break;
      case 4:
        setActiveTab('fieldwork');
        if (!scopedSelectedEngagement && scopedEngagements[0]) {
          setSelectedEngagementId(scopedEngagements[0].id);
        }
        setActiveSubTab('auditee');
        break;
      case 5:
        setActiveTab('issues');
        break;
      case 6:
        setActiveTab('issues');
        break;
      case 7:
        setActiveTab('universe');
        break;
    }
  };

  const handleSelectSubTab = (subTab: EngagementSubTabId) => {
    setActiveSubTab(subTab);
    if (subTab === 'working-notes' || subTab === 'review' || subTab === 'files') {
      setActiveLifecycleStage(2);
    } else if (subTab === 'findings' || subTab === 'report') {
      setActiveLifecycleStage(3);
    } else if (subTab === 'auditee') {
      setActiveLifecycleStage(4);
    } else if (subTab === 'dashboard' && scopedSelectedEngagement) {
      setActiveLifecycleStage(scopedSelectedEngagement.lifecycleStage);
    }
  };

  const handleSelectEngagement = (eng: AuditEngagement | null) => {
    if (!eng) {
      setSelectedEngagementId(null);
      setActiveLifecycleStage(2);
      return;
    }
    setSelectedEngagementId(eng.id);
    setActiveTab('fieldwork');
    setActiveSubTab('dashboard');
    setActiveLifecycleStage(eng.lifecycleStage);
  };

  const handleAdvanceEngagementStage = (nextStage: LifecycleStageId) => {
    if (!selectedEngagementId) return;
    setActiveLifecycleStage(nextStage);
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== selectedEngagementId) return eng;
        const nextStatus =
          nextStage === 1
            ? 'Planned'
            : nextStage === 2
            ? 'In progress'
            : nextStage >= 6
            ? 'Closed'
            : 'Reporting';
        const logEntry = {
          id: createActivityLogId(),
          timestamp: '4 Oct 2026, 14:10',
          actor: currentUser?.name ?? '',
          action: `Engagement lifecycle advanced to Stage 0${nextStage}`,
        };
        const updated: AuditEngagement = {
          ...eng,
          lifecycleStage: nextStage,
          status: nextStatus,
          fieldworkPct: nextStage >= 3 ? Math.max(eng.fieldworkPct, 75) : eng.fieldworkPct,
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(eng.id, logEntry);
        return updated;
      })
    );
  };

  const handleApproveWorkingNote = (
    engagementId: string,
    noteId: string,
    newStatus: WorkingNote['status'],
    comment?: string
  ) => {
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        const updatedNotes = eng.workingNotes.map((wn) =>
          wn.id === noteId
            ? {
                ...wn,
                status: newStatus,
                updatedAt: '4 Oct 2026, 14:15',
                reviewerComments: comment || wn.reviewerComments,
              }
            : wn
        );
        const noteObj = eng.workingNotes.find((w) => w.id === noteId);
        const updatedNote = updatedNotes.find((w) => w.id === noteId);
        if (updatedNote) upsertWorkingNote(engagementId, updatedNote);

        const logEntry = {
          id: createActivityLogId(),
          timestamp: '4 Oct 2026, 14:15',
          actor: currentUser?.name ?? '',
          action: `${noteObj?.ref || 'Working note'} marked as ${newStatus}`,
          detail: comment ? `Reviewer note: ${comment}` : undefined,
        };
        const updated: AuditEngagement = {
          ...eng,
          fieldworkPct: Math.min(100, eng.fieldworkPct + 12),
          workingNotes: updatedNotes,
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(engagementId, logEntry);
        return updated;
      })
    );
  };

  const handleCompleteActivity = (engagementId: string, activityId: string) => {
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        const actObj = eng.timelineActivities.find((a) => a.id === activityId);
        const updatedActivities = eng.timelineActivities.map((a) =>
          a.id === activityId
            ? { ...a, status: 'Completed' as const, completedDate: '4 Oct 2026' }
            : a
        );
        const updatedActivity = updatedActivities.find((a) => a.id === activityId);
        if (updatedActivity) upsertTimelineActivity(engagementId, updatedActivity);

        const logEntry = {
          id: createActivityLogId(),
          timestamp: '4 Oct 2026, 14:18',
          actor: currentUser?.name ?? '',
          action: `Timeline activity completed: ${actObj?.name || ''}`,
        };
        const updated: AuditEngagement = {
          ...eng,
          timelineActivities: updatedActivities,
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(engagementId, logEntry);
        return updated;
      })
    );
  };

  const handleAddWorkingNote = (
    engagementId: string,
    title: string,
    controlArea: string,
    procedure: string,
    observations: string,
    conclusion: WorkingNote['conclusion'],
    extraFields?: Partial<WorkingNote>
  ) => {
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        const nextNum = nextIdentifierSequence(eng.workingNotes, 'WP');
        const ref = formatConfiguredIdentifier('workingNote', nextNum, eng.year);
        const nowLabel = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        const incomingAttachments = (extraFields?.attachments ?? []).map((att, idx) => ({
          ...att,
          ref: att.ref || `${ref}-ATT-${String(idx + 1).padStart(2, '0')}`,
        }));
        const newFiles: AuditFile[] = incomingAttachments.map((att) => {
          const f: AuditFile = {
            id: att.fileId || createUniqueRecordId('af'),
            name: `${att.ref} · ${att.name}`,
            folder: 'Working papers',
            size: att.size || '—',
            uploadedBy: att.uploadedBy || currentUser?.name || getCurrentAccountEmail(),
            uploadedAt: att.uploadedAt || nowLabel,
          };
          att.fileId = f.id;
          insertFile(engagementId, f);
          return f;
        });
        const newNote: WorkingNote = {
          id: createUniqueRecordId('wp'),
          ref,
          title,
          controlArea,
          author: currentUser?.name ?? '',
          status: 'For head review',
          hasException: conclusion === 'Exception noted',
          updatedAt: nowLabel,
          testObjective: extraFields?.testObjective,
          scope: extraFields?.scope,
          sampling: extraFields?.sampling,
          dataSource: extraFields?.dataSource,
          policyReference: extraFields?.policyReference,
          auditeeComments: extraFields?.auditeeComments,
          testingProcedure: procedure,
          observations,
          conclusion,
          attachments: incomingAttachments.length > 0 ? incomingAttachments : undefined,
          addedBy: getCurrentAccountEmail(),
        };
        upsertWorkingNote(engagementId, newNote);

        const logEntry = {
          id: createActivityLogId(),
          timestamp: nowLabel,
          actor: currentUser?.name ?? '',
          action: `${ref} (${title}) created and submitted for review`,
        };
        const updated: AuditEngagement = {
          ...eng,
          workingNotes: [...eng.workingNotes, newNote],
          files: newFiles.length > 0 ? [...newFiles, ...eng.files] : eng.files,
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(engagementId, logEntry);
        return updated;
      })
    );
  };

  const handleValidateAndCloseFinding = (engagementId: string, findingId: string) => {
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        const fnd = eng.findings.find((f) => f.id === findingId);
        const updatedFindings = eng.findings.map((f) =>
          f.id === findingId ? { ...f, status: 'Validated & Closed' as const } : f
        );
        const updatedFinding = updatedFindings.find((f) => f.id === findingId);
        if (updatedFinding) upsertFinding(engagementId, updatedFinding);

        const logEntry = {
          id: createActivityLogId(),
          timestamp: '4 Oct 2026, 14:25',
          actor: currentUser?.name ?? '',
          action: `Finding ${fnd?.ref || ''} evidence validated & closed`,
        };
        const updated: AuditEngagement = {
          ...eng,
          findings: updatedFindings,
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(engagementId, logEntry);
        return updated;
      })
    );
    setActiveLifecycleStage(6);
  };

  const handleAddFinding = (engagementId: string, finding: AuditFinding) => {
    const stampedFinding: AuditFinding = {
      ...finding,
      addedBy: finding.addedBy || getCurrentAccountEmail(),
    };
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        upsertFinding(engagementId, stampedFinding);
        const logEntry = {
          id: createActivityLogId(),
          timestamp: '4 Oct 2026, 14:28',
          actor: currentUser?.name ?? '',
          action: `Finding ${stampedFinding.ref} (${stampedFinding.title}) drafted`,
          detail: `Severity: ${stampedFinding.severity} · Linked to ${stampedFinding.linkedNoteRef}`,
        };
        const updated: AuditEngagement = {
          ...eng,
          findings: [...eng.findings, stampedFinding],
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(engagementId, logEntry);
        return updated;
      })
    );
  };

  const handleUpdateFindingStatus = (
    engagementId: string,
    findingId: string,
    newStatus: AuditFinding['status'],
    owner?: string,
    targetDate?: string
  ) => {
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        const target = eng.findings.find((f) => f.id === findingId);
        const updatedFindings = eng.findings.map((f) =>
          f.id === findingId
            ? {
                ...f,
                status: newStatus,
                owner: owner || f.owner,
                targetDate: targetDate || f.targetDate,
              }
            : f
        );
        const updatedFinding = updatedFindings.find((f) => f.id === findingId);
        if (updatedFinding) upsertFinding(engagementId, updatedFinding);

        const logEntry = {
          id: createActivityLogId(),
          timestamp: '4 Oct 2026, 14:30',
          actor: currentUser?.name ?? '',
          action: `${target?.ref || 'Finding'} action plan updated (${newStatus})`,
          detail: owner && targetDate ? `Owner: ${owner} · Due ${targetDate}` : undefined,
        };
        const updated: AuditEngagement = {
          ...eng,
          findings: updatedFindings,
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(engagementId, logEntry);
        return updated;
      })
    );
  };

  const handleUpdateFinding = (engagementId: string, updatedFinding: AuditFinding) => {
    const stamped: AuditFinding = {
      ...updatedFinding,
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    };
    upsertFinding(engagementId, stamped);
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        const nextFindings = eng.findings.map((f) => (f.id === stamped.id ? stamped : f));
        const logEntry = {
          id: createActivityLogId(),
          timestamp: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
          actor: currentUser?.name ?? '',
          action: `${stamped.ref} action plan & details updated`,
        };
        const updated: AuditEngagement = {
          ...eng,
          findings: nextFindings,
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(engagementId, logEntry);
        return updated;
      })
    );
  };

  const handleUploadFile = (engagementId: string, file: AuditFile) => {
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        insertFile(engagementId, file);
        const logEntry = {
          id: createActivityLogId(),
          timestamp: file.uploadedAt,
          actor: currentUser?.name ?? '',
          action: 'File uploaded',
          detail: `${file.folder} / ${file.name} (${file.size})`,
        };
        const updated: AuditEngagement = {
          ...eng,
          files: [file, ...eng.files],
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(engagementId, logEntry);
        return updated;
      })
    );
  };

  const handleUpdateReport = (
    engagementId: string,
    newStatus: AuditEngagement['reportStatus'],
    executiveSummary: string,
    reportRating?: string
  ) => {
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId) return eng;
        const logEntry = {
          id: createActivityLogId(),
          timestamp: new Date().toLocaleString('en-GB'),
          actor: currentUser?.name ?? '',
          action: reportRating !== undefined && reportRating !== eng.reportRating && newStatus === eng.reportStatus
            ? `${eng.reportRef} overall rating updated to ${reportRating}`
            : `${eng.reportRef} report status updated to ${newStatus}`,
        };
        const updated: AuditEngagement = {
          ...eng,
          reportStatus: newStatus,
          executiveSummary,
          ...(reportRating !== undefined ? { reportRating } : {}),
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(engagementId, logEntry);
        return updated;
      })
    );
  };

  const handleUpdateEngagementStatus = (engagementId: string, status: string) => {
    setEngagements((prev) =>
      prev.map((eng) => {
        if (eng.id !== engagementId || eng.status === status) return eng;
        if (!canTransitionEngagementStatus(
          eng.status as EngagementStatus,
          status as EngagementStatus
        )) {
          console.warn(`Invalid engagement status transition: ${eng.status} -> ${status}`);
          return eng;
        }
        const logEntry = {
          id: createActivityLogId(),
          timestamp: new Date().toLocaleString('en-GB'),
          actor: currentUser?.name ?? '',
          action: `${eng.ref} audit status changed to ${status}`,
        };
        const updated = {
          ...eng,
          status,
          modifiedBy: getCurrentAccountEmail(),
          modifiedAt: new Date().toISOString(),
          activityLog: [logEntry, ...eng.activityLog],
        };
        upsertEngagement(updated);
        insertActivityLog(engagementId, logEntry);
        return updated;
      })
    );
  };

  const handleAutoAssignLeads = async () => {
    const masterAuditors = await fetchMasterData<Array<{ name: string; skills?: string; isActive?: boolean }>>('auditors', []);
    const auditorMap = new Map<string, { name: string; skills: string }>();

    if (Array.isArray(masterAuditors)) {
      masterAuditors
        .filter((a) => a && a.name && a.isActive !== false)
        .forEach((a) => {
          auditorMap.set(a.name.trim().toLowerCase(), {
            name: a.name.trim(),
            skills: (a.skills || '').toLowerCase(),
          });
        });
    }

    userProfiles
      .filter(
        (u) =>
          u.accountStatus !== 'Inactive' &&
          u.accountStatus !== 'Deactivated' &&
          !(u.headerSubtitle || u.roleTitle || '').toLowerCase().includes('auditee')
      )
      .forEach((u) => {
        const key = u.name.trim().toLowerCase();
        if (!auditorMap.has(key)) {
          auditorMap.set(key, { name: u.name.trim(), skills: '' });
        }
      });

    const pool = Array.from(auditorMap.values());
    if (pool.length === 0) return;

    setEngagements((prev) =>
      prev.map((eng, idx) => {
        if (eng.status !== 'Planned') return eng;
        const catKeyword = (eng.category || eng.department || '').toLowerCase();
        const specialized = catKeyword
          ? pool.filter((a) => a.skills.includes(catKeyword) || catKeyword.split(' ').some((w) => w.length > 3 && a.skills.includes(w)))
          : [];
        const candidates = specialized.length > 0 ? specialized : pool;
        const chosenLead = candidates[idx % candidates.length].name;
        const updated = {
          ...eng,
          lead: chosenLead,
          modifiedBy: getCurrentAccountEmail(),
          modifiedAt: new Date().toISOString(),
        };
        upsertEngagement(updated);
        return updated;
      })
    );
  };

  const handleDraftFromUniverse = () => {
    const exists = engagements.some(
      (e) =>
        e.ref.toUpperCase() === 'AUD-2026-011' ||
        e.ref.toUpperCase() === 'AE-2026-011' ||
        e.entityName.trim().toLowerCase() === 'fixed assets & head office procurement'
    );
    if (exists) return;
    const draftedRef = nextUniqueYearIdentifier(engagements, 'AE', 2026);
    const drafted: AuditEngagement = {
      id: draftedRef.toLowerCase(),
      ref: draftedRef,
      year: 2026,
      title: 'Fixed Assets & Head Office Procurement Audit',
      category: 'Operations',
      department: 'Administrative Services',
      entityName: 'Fixed assets & Head Office procurement',
      likelihood: 3,
      impact: 4,
      riskScore: 12,
      riskLevel: 'High',
      lead: 'K. Lim',
      headReviewer: 'M. Santos',
      independentReviewer: 'A. Villanueva',
      startDate: '23 Nov',
      endDate: '29 Dec 2026',
      durationDays: 25,
      budgetedHours: 200,
      status: 'Planned',
      readyRatio: '1/9 ready',
      lifecycleStage: 1,
      fieldworkPct: 0,
      fieldworkDayCurrent: 0,
      fieldworkDayTotal: 25,
      reportStatus: 'Draft',
      reportRef: 'IA-2026-011-RPT',
      executiveSummary: 'Drafted automatically from the Audit Universe based on risk cycle.',
      workingNotes: [],
      findings: [],
      timelineActivities: [],
      files: [],
      activityLog: [],
      addedBy: getCurrentAccountEmail(),
      modifiedBy: getCurrentAccountEmail(),
      modifiedAt: new Date().toISOString(),
    };
    upsertEngagement(drafted);
    setEngagements((prev) => [...prev, drafted]);
  };

  const handleSaveFrequencies = (freq: AuditFrequencies) => {
    setFrequenciesState(freq);
    saveFrequencies(freq);
  };

  const handleSaveAuditDivisionRiskScales = async (scales: AuditDivisionRiskScale[]) => {
    const retainedIds = new Set(scales.map((scale) => scale.id));
    const removedIds = auditDivisionRiskScales
      .filter((scale) => !retainedIds.has(scale.id))
      .map((scale) => scale.id);
    const inUse = [...universe, ...engagements].some((record) =>
      record.auditDivisionId && removedIds.includes(record.auditDivisionId)
    );
    if (inUse) {
      throw new Error('An audit division assigned to an Audit Universe entity or engagement cannot be removed.');
    }
    const scaleSettings: (keyof AuditDivisionRiskScale)[] = [
      'highMinScore',
      'mediumMinScore',
      'highCycleMonths',
      'mediumCycleMonths',
      'lowCycleMonths',
      'highFieldworkWeeks',
      'mediumFieldworkWeeks',
      'lowFieldworkWeeks',
    ];
    const changedScaleIds = new Set(
      scales
        .filter((scale) => {
          const previous = auditDivisionRiskScales.find((item) => item.id === scale.id);
          return previous && scaleSettings.some((key) => previous[key] !== scale[key]);
        })
        .map((scale) => scale.id)
    );
    await saveAuditDivisionRiskScales(scales, authSession?.token);
    const modifiedBy = getCurrentAccountEmail();
    const modifiedAt = new Date().toISOString();
    const updatedUniverse = universe.map((entity) => {
      if (!entity.auditDivisionId || !changedScaleIds.has(entity.auditDivisionId)) return entity;
      const riskLevel = getAuditRiskLevel(entity.riskScore, entity.auditDivisionId, scales);
      const cycleMonths = getAuditCycleMonths(riskLevel, entity.auditDivisionId, scales, frequencies);
      const lastAuditDate = new Date(entity.lastAudited);
      const nextDue = Number.isNaN(lastAuditDate.getTime())
        ? entity.nextDue
        : (() => {
            lastAuditDate.setMonth(lastAuditDate.getMonth() + cycleMonths);
            return lastAuditDate.toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            });
          })();
      const updated = { ...entity, riskLevel, cycleMonths, nextDue, modifiedBy, modifiedAt };
      upsertUniverseEntity(updated);
      return updated;
    });
    const updatedEngagements = engagements.map((engagement) => {
      if (!engagement.auditDivisionId || !changedScaleIds.has(engagement.auditDivisionId)) return engagement;
      const riskLevel = getAuditRiskLevel(engagement.riskScore, engagement.auditDivisionId, scales);
      const fieldworkWeeks = getAuditFieldworkWeeks(
        riskLevel,
        engagement.auditDivisionId,
        scales
      );
      const updated = {
        ...engagement,
        riskLevel,
        fieldworkDayTotal: fieldworkWeeks * 5,
        modifiedBy,
        modifiedAt,
      };
      upsertEngagement(updated);
      return updated;
    });
    setAuditDivisionRiskScales(scales);
    setUniverse(updatedUniverse);
    setEngagements(updatedEngagements);
  };

  const handleResetSystemForUAT = async () => {
    await resetSystemToBaseline();
    const resetChecklist = DEFAULT_SETUP_ITEMS.map((item) => ({
      ...item,
      status: 'To do' as const,
      note: '',
    }));
    await saveMasterData('setup_checklist', resetChecklist);
    window.location.reload();
  };

  // ── Auth gates ────────────────────────────────────────────────────────────

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="px-5 py-3 rounded-2xl bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-white/80 dark:border-purple-300/20 text-[#492785] dark:text-purple-200 font-medium text-sm shadow-sm">
          Loading workspace…
        </div>
      </div>
    );
  }

  if (!authSession) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} theme={theme} onToggleTheme={toggleTheme} />;
  }

  if (authSession.requiresPasswordChange) {
    return (
      <ForcePasswordChange
        session={authSession}
        onChanged={handlePasswordChanged}
        onLogout={handleLogout}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (dataLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="px-5 py-3 rounded-2xl bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-white/80 dark:border-purple-300/20 text-[#492785] dark:text-purple-200 font-medium text-sm shadow-sm">
          Loading audit workspace…
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div role="alert" className="max-w-md w-full px-6 py-5 rounded-2xl bg-white/85 dark:bg-[#1B1330]/85 border border-red-200 dark:border-red-400/30 shadow-sm text-sm text-gray-800 dark:text-purple-100">
          <p className="font-semibold text-red-700 dark:text-red-300">We could not load your audit data.</p>
          <p className="mt-2 break-words">{loadError}</p>
          <p className="mt-2 text-xs text-gray-500 dark:text-purple-200/70">Nothing was changed. Check your connection and try again.</p>
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={() => setReloadCounter((n) => n + 1)} className="px-4 py-2 rounded-lg bg-[#492785] text-white font-medium hover:bg-[#3a1f6b]">Try again</button>
            <button type="button" onClick={handleLogout} className="px-4 py-2 rounded-lg border border-gray-300 dark:border-purple-300/30">Sign out</button>
          </div>
        </div>
      </div>
    );
  }
  const computeUniverseDueStatus = (nextDue?: string): 'Overdue' | 'Due soon' | 'On track' => {
    if (!nextDue) return 'On track';
    if (nextDue.toLowerCase().includes('overdue')) return 'Overdue';
    const iso = toDateInputValue(nextDue);
    if (!iso) return 'On track';
    const todayIso = new Date().toISOString().slice(0, 10);
    const diffDays = Math.ceil(
      (Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000
    );
    if (diffDays < 0) return 'Overdue';
    if (diffDays <= 30) return 'Due soon';
    return 'On track';
  };

  const canImportTab = (tab: MainTabId) =>
    isSystemAdminRole(authSession.role) ||
    canAccessTab(accessRole, tab, accessActive, permissionMatrix).allowed;
  const bulkImportTargets: BulkImportTarget[] = [
    ...(canImportTab('universe') ? ['universe' as const] : []),
    ...(isSystemAdminRole(authSession.role) ? ['profiles' as const] : []),
    ...(canImportTab('annual-plan') ? ['annual_plan' as const] : []),
    ...(canImportTab('fieldwork') ? ['working_notes' as const, 'findings' as const] : []),
    ...(canImportTab('issues') ? ['issues' as const] : []),
  ];

  const PAGE_INTRO: Record<MainTabId, { title: string; subtitle: string }> = {
    overview: {
      title: 'Audit overview',
      subtitle: 'Executive snapshot of inherent risk, annual plan progress, open issues, and upcoming re-audits.',
    },
    universe: {
      title: 'Audit universe',
      subtitle: 'Register auditable units, review risk ratings and cycles, and track when each unit is next due.',
    },
    'annual-plan': {
      title: 'Annual audit plan',
      subtitle: 'Schedule engagements for the audit year, assign leads and reviewers, and launch fieldwork.',
    },
    timeline: {
      title: 'Timeline & milestones',
      subtitle: 'Track engagement schedules, target completion dates, and milestone status across the year.',
    },
    fieldwork: {
      title: 'Fieldwork workspace',
      subtitle: 'Review your action queue, prepare working notes and findings, manage PBC requests, and issue reports.',
    },
    'my-audits': {
      title: 'My audits',
      subtitle: 'Auditee collaboration portal to upload PBC document evidence, reply to shared working notes, and track requests.',
    },
    issues: {
      title: 'Issues & remediation',
      subtitle: 'Monitor management action plans, due-date extensions, evidence uploads, and issue closure.',
    },
    readme: {
      title: 'Readme & user guide',
      subtitle: 'Step-by-step system guide, Audit Universe vs. Annual Plan concepts, Annual Plan workflow, and role job cards.',
    },
    'master-data': {
      title: 'Master data',
      subtitle: 'Maintain shared reference lists, audit divisions, internal auditors, and auditee unit contacts.',
    },
    settings: {
      title: 'Settings',
      subtitle: 'Configure risk scales per division, auditor division access, engagement sizing, templates, and security.',
    },
    setup: {
      title: 'Setup checklist',
      subtitle: 'Step-by-step onboarding guide to prepare divisions, master lists, universe, and access controls.',
    },
    access: {
      title: 'Access & permissions',
      subtitle: 'Manage unified user accounts, roles, password approvals, and role permission matrix rules.',
    },
    profile: {
      title: 'My profile',
      subtitle: 'Update your photo and contact details, review active role permissions, and submit password change requests.',
    },
  };
  const pageMeta = PAGE_INTRO[activeTab];
  const pendingPwRequestsCount =
    isAdminViewer || !accessActive
      ? passwordChangeRequests.filter((req) => req.status === 'Pending').length
      : 0;

  // ── Authenticated app ─────────────────────────────────────────────────────
  return (
    <>
      {saveAlert && (
        <div role="alert" className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] max-w-lg w-[calc(100%-2rem)] px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/90 border border-red-300 dark:border-red-400/40 shadow-lg text-sm text-red-800 dark:text-red-100 flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <p className="font-semibold">Your last change may not have been saved.</p>
            <p className="mt-0.5 break-words text-xs">{saveAlert.message}</p>
          </div>
          <button type="button" aria-label="Dismiss" onClick={() => setSaveAlert(null)} className="text-red-700 dark:text-red-200 font-bold leading-none">×</button>
        </div>
      )}
      {showBulkImport && bulkImportTargets.length > 0 && (
        <BulkImportModal
          targets={bulkImportTargets}
          universe={scopedUniverse}
          engagements={scopedEngagements}
          userProfiles={userProfiles}
          issues={scopedIssues}
          riskScales={auditDivisionRiskScales}
          currentUser={currentUser ?? FALLBACK_USER}
          onImport={handleBulkImport}
          onClose={() => setShowBulkImport(false)}
        />
      )}

      <HeaderAndLifecycle
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        activeLifecycleStage={activeLifecycleStage}
        activeSubTab={activeSubTab}
        maxCompletedStage={
          scopedSelectedEngagement
            ? Math.max(scopedSelectedEngagement.lifecycleStage - 1, activeLifecycleStage - 1)
            : activeLifecycleStage - 1
        }
        onSelectLifecycleStage={handleSelectLifecycleStage}
        currentUser={currentUser ?? FALLBACK_USER}
        permissionMatrix={permissionMatrix}
        accessActive={accessActive}
        accessMode={accessMode}
        onChangeAccessMode={(mode) => {
          if (!isSystemAdminRole(authSession.role)) return;
          setAndPersistAccessMode(mode);
        }}
        selectedEngagement={activeTab === 'fieldwork' ? scopedSelectedEngagement : null}
        onAdvanceEngagementStage={handleAdvanceEngagementStage}
        authSession={authSession}
        onLogout={handleLogout}
        onOpenAdminPanel={() => handleSelectTab('access')}
        onResetSystemForUAT={handleResetSystemForUAT}
        pageTitle={pageMeta.title}
        pageSubtitle={pageMeta.subtitle}
        canBulkImport={bulkImportTargets.length > 0}
        onOpenBulkImport={() => setShowBulkImport(true)}
        theme={theme}
        onToggleTheme={toggleTheme}
        pendingPasswordRequestCount={pendingPwRequestsCount}
      >
        {activeDivisionScopeIds && (
          <div className="px-4 py-2.5 bg-white/65 dark:bg-purple-950/50 backdrop-blur-xl border border-purple-200/80 dark:border-purple-300/20 rounded-2xl text-xs text-[#492785] dark:text-purple-200 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <span>
              <strong>Division access scope active:</strong> Showing only records for{' '}
              {auditDivisionRiskScales
                .filter((s) => activeDivisionScopeIds.includes(s.id))
                .map((s) => s.name)
                .join(', ') || 'your assigned divisions'}.
            </span>
          </div>
        )}
        {(() => {
          const tabCheck = canAccessTab(
            currentUser?.headerSubtitle || currentUser?.roleTitle,
            activeTab,
            accessActive,
            permissionMatrix
          );
          const fieldworkCapability = activeTab === 'fieldwork'
            ? ({
              dashboard: activeLifecycleStage === 2
                ? 'Stage 02 Notification & Kickoff Memo'
                : 'Stage 03 Working Papers — Prepare & Submit',
                'working-notes': 'Stage 03 Working Papers — Prepare & Submit',
                findings: 'Stage 03 Working Papers — Prepare & Submit',
                review: 'Stage 03 Tier 1 Independent Quality Review',
                auditee: 'Stage 04 Exit Conference & Management Responses',
                files: 'Stage 03 Working Papers — Prepare & Submit',
                report: 'Stage 05 Final Audit Report Issuance',
                'audit-trail': 'Stage 03 Working Papers — Prepare & Submit',
              } satisfies Record<EngagementSubTabId, string>)[activeSubTab]
            : undefined;
          const fieldworkCheck = fieldworkCapability && accessActive &&
            !hasMatrixCapability(
              currentUser?.headerSubtitle || currentUser?.roleTitle,
              fieldworkCapability,
              permissionMatrix
            )
            ? {
                allowed: false,
                reason: `Your role does not have permission for "${fieldworkCapability}" in the active role permission matrix.`,
                requiredRole: 'A role granted this capability in the permission matrix',
              }
            : undefined;
          const accessCheck = !tabCheck.allowed ? tabCheck : fieldworkCheck ?? tabCheck;

          if (!accessCheck.allowed) {
            const tabNames: Record<MainTabId, string> = {
              overview: 'Overview',
              universe: 'Audit Universe',
              'annual-plan': 'Annual Audit Plan',
              timeline: 'Timeline & Calendar of Activities',
              fieldwork: 'Fieldwork',
              'my-audits': 'My Audits',
              issues: 'Issues & Remediation',
              readme: 'Readme & User Guide',
              'master-data': 'Master Data Configuration',
              settings: 'System Settings',
              setup: 'Setup Checklist',
              access: 'User Accounts & Access Control',
              profile: 'My Profile',
            };

            return (
              <AccessGuard
                tabName={tabNames[activeTab] || activeTab}
                tabId={activeTab}
                currentUser={currentUser ?? FALLBACK_USER}
                reason={accessCheck.reason}
                requiredRole={accessCheck.requiredRole}
                onGoToOverview={() => handleSelectTab('overview')}
                onBypassSimulation={isSystemAdminRole(authSession.role) ? () => setAndPersistAccessMode('off') : undefined}
              />
            );
          }

          return (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  engagements={scopedEngagements}
                  universe={scopedUniverse}
                  issues={scopedIssues}
                  onSelectLifecycleStage={handleSelectLifecycleStage}
                  onOpenEngagement={handleSelectEngagement}
                  onSelectTab={handleSelectTab}
                />
              )}

              {activeTab === 'universe' && (
                <AuditUniverseView
                  universe={scopedUniverse}
                  engagements={scopedEngagements}
                  universeRecords={scopedUniverse.map((u) => ({
                    id: u.id,
                    code: u.code,
                    name: u.name,
                    subtitle: u.division || u.category,
                    type: (u.category as UniverseRecord['type']) || 'Process',
                    auditDivisionId: u.auditDivisionId,
                    owner: u.defaultLead || 'Internal Audit',
                    likelihood: u.likelihood,
                    impact: u.impact,
                    riskScore: u.riskScore,
                    riskLevel: u.riskLevel,
                    riskCriteria: u.riskCriteria,
                    overridingFactor: u.overridingFactor,
                    attachments: u.attachments,
                    cycleMonths: u.cycleMonths,
                    riskNotes: u.riskNotes,
                    lastAudit: u.lastAudited || '—',
                    nextDue: u.nextDue || '—',
                    nextDueStatus: computeUniverseDueStatus(u.nextDue),
                    addedBy: u.addedBy,
                    modifiedBy: u.modifiedBy,
                    modifiedAt: u.modifiedAt,
                  }))}
                  frequencies={frequencies}
                  auditDivisionRiskScales={auditDivisionRiskScales}
                  entityTypes={masterEntityTypes}
                  auditCategories={masterAuditCategories}
                  isReauditMode={activeLifecycleStage === 7}
                  canEditUniverse={
                    canPerformAction(
                      currentUser ?? FALLBACK_USER,
                      'edit_universe',
                      accessActive,
                      permissionMatrix
                    ).allowed
                  }
                  initialSearchQuery={universeSearchSeed}
                  onClearInitialSearch={() => setUniverseSearchSeed(null)}
                  onAddUniverseEntity={handleAddUniverseEntity}
                  onUpdateUniverseEntity={handleUpdateUniverseEntity}
                  onDeleteUniverseEntity={handleDeleteUniverseEntity}
                  onPlanAuditFromUniverse={(entityId) => {
                    setPreselectedPlanEntityId(entityId);
                    handleSelectTab('annual-plan');
                  }}
                  onViewInAnnualPlan={(engagementRef) => {
                    if (engagementRef) setPlanSearchSeed(engagementRef);
                    handleSelectTab('annual-plan');
                  }}
                />
              )}

              {activeTab === 'annual-plan' && (
                <AnnualPlanView
                  engagements={scopedEngagements}
                  allEngagements={engagements}
                  universe={scopedUniverse}
                  userProfiles={userProfiles}
                  auditDivisionRiskScales={auditDivisionRiskScales}
                  canEditPlan={
                    canPerformAction(
                      currentUser ?? FALLBACK_USER,
                      'edit_annual_plan',
                      accessActive,
                      permissionMatrix
                    ).allowed
                  }
                  canApprovePlan={
                    canPerformAction(
                      currentUser ?? FALLBACK_USER,
                      'approve_annual_plan',
                      accessActive,
                      permissionMatrix
                    ).allowed
                  }
                  initialSearchQuery={planSearchSeed}
                  onClearInitialSearch={() => setPlanSearchSeed(null)}
                  onOpenUniverseEntity={(entityName) => {
                    if (entityName) setUniverseSearchSeed(entityName);
                    handleSelectTab('universe');
                  }}
                  onSelectEngagement={handleSelectEngagement}
                  onAddEngagement={(newEng) => {
                    const hasCollision = engagements.some(
                      (item) => item.ref.trim().toLowerCase() === newEng.ref.trim().toLowerCase()
                    );
                    const safeRef = hasCollision
                      ? nextUniqueYearIdentifier(engagements, 'AE', newEng.year)
                      : newEng.ref;
                    const prepared: AuditEngagement = {
                      ...newEng,
                      ref: safeRef,
                      reportRef: safeRef.replace(/^AE-/i, 'IA-') + '-RPT',
                      addedBy: newEng.addedBy || getCurrentAccountEmail(),
                    };
                    setEngagements((prev) => [prepared, ...prev]);
                    void upsertEngagement(prepared).then(() => {
                      if (prepared.ref !== safeRef) {
                        setEngagements((prev) =>
                          prev.map((item) =>
                            item.id === prepared.id
                              ? { ...item, ref: prepared.ref, reportRef: prepared.reportRef }
                              : item
                          )
                        );
                      }
                    });
                  }}
                  onUpdateEngagement={handleUpdateEngagement}
                  onDeleteEngagement={handleDeleteEngagement}
                  currentUserName={currentUser?.name ?? authSession?.fullName ?? 'Internal Audit'}
                  onOpenFieldwork={handleSelectEngagement}
                  onUpdateEngagementStatus={handleUpdateEngagementStatus}
                  onAutoAssignLeads={handleAutoAssignLeads}
                  onDraftFromUniverse={handleDraftFromUniverse}
                  onDraftSelectedFromUniverse={handleDraftSelectedFromUniverse}
                  onBulkReplaceEngagements={handleBulkReplaceEngagements}
                  preselectedEntityId={preselectedPlanEntityId}
                  onClearPreselectedEntity={() => setPreselectedPlanEntityId(null)}
                  onOpenReadme={() => {
                    setReadmeInitialSection('annual-plan');
                    handleSelectTab('readme');
                  }}
                />
              )}

              {activeTab === 'timeline' && (
                <TimelineView
                  engagements={scopedEngagements}
                  auditDivisionRiskScales={auditDivisionRiskScales}
                  onOpenEngagement={handleSelectEngagement}
                />
              )}

              {activeTab === 'readme' && (
                <ReadmeView
                  key={readmeInitialSection}
                  currentUser={currentUser ?? FALLBACK_USER}
                  initialSection={readmeInitialSection}
                  onSelectTab={handleSelectTab}
                  onSelectLifecycleStage={handleSelectLifecycleStage}
                />
              )}

              {activeTab === 'fieldwork' && (
                <FieldworkView
                  engagements={scopedEngagements}
                  selectedEngagement={scopedSelectedEngagement}
                  onSelectEngagement={handleSelectEngagement}
                  activeSubTab={activeSubTab}
                  onSelectSubTab={handleSelectSubTab}
                  currentUser={currentUser ?? FALLBACK_USER}
                  userProfiles={roleSimulationProfiles}
                  accessActive={accessActive}
                  onApproveWorkingNote={handleApproveWorkingNote}
                  onCompleteActivity={handleCompleteActivity}
                  onAddWorkingNote={handleAddWorkingNote}
                  onAddFinding={handleAddFinding}
                  onUpdateFinding={handleUpdateFinding}
                  onUpdateFindingStatus={handleUpdateFindingStatus}
                  onUploadFile={handleUploadFile}
                  onUpdateReport={handleUpdateReport}
                  onAdvanceEngagementStage={handleAdvanceEngagementStage}
                  onUpdateEngagement={handleUpdateEngagement}
                  onUpdateWorkingNote={handleUpdateWorkingNote}
                  onRescheduleEngagement={handleRescheduleEngagement}
                  onScheduleNextCycle={handleScheduleNextCycle}
                  onReleaseIssuesFromReport={handleReleaseIssuesFromReport}
                />
              )}

              {activeTab === 'my-audits' && (
                <MyAuditsPortalView
                  engagements={scopedEngagements}
                  currentUser={currentUser ?? FALLBACK_USER}
                  onRespondDocumentRequest={handleRespondDocumentRequest}
                  onReplySharedNote={handleReplySharedNote}
                  onOpenInFieldwork={
                    isAdminViewer || !normalizedAccessRole.toLowerCase().includes('auditee')
                      ? handleSelectEngagement
                      : undefined
                  }
                />
              )}

              {activeTab === 'issues' && (
                <IssuesView
                  engagements={scopedEngagements}
                  issues={scopedIssues}
                  onUpdateIssue={handleUpdateIssue}
                  activeLifecycleStage={activeLifecycleStage}
                  onValidateAndCloseFinding={handleValidateAndCloseFinding}
                  currentUser={currentUser ?? FALLBACK_USER}
                  canManageIssues={
                    canPerformAction(
                      currentUser ?? FALLBACK_USER,
                      'manage_issues',
                      accessActive,
                      permissionMatrix
                    ).allowed
                  }
                />
              )}

              {activeTab === 'profile' && (
                <ProfileView
                  currentUser={currentUser ?? FALLBACK_USER}
                  authSession={authSession}
                  permissionMatrix={permissionMatrix}
                  passwordRequests={passwordChangeRequests}
                  onUpdateProfile={handleUpdateUserProfile}
                  onRefreshAuthSession={(next) => setAuthSession(next)}
                  onRefreshPasswordRequests={refreshPasswordRequests}
                  onNavigateTab={handleSelectTab}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsView
                  frequencies={frequencies}
                  onSaveFrequencies={handleSaveFrequencies}
                  auditDivisionRiskScales={auditDivisionRiskScales}
                  assignedAuditDivisionIds={[
                    ...universe.map((entity) => entity.auditDivisionId),
                    ...engagements.map((engagement) => engagement.auditDivisionId),
                  ].filter((id): id is string => Boolean(id))}
                  onSaveAuditDivisionRiskScales={handleSaveAuditDivisionRiskScales}
                  auditorDivisionAssignments={auditorDivisionAssignments}
                  onSaveAuditorDivisionAssignments={setAuditorDivisionAssignments}
                  userProfiles={roleSimulationProfiles}
                  onSaveSizing={handleSaveSizing}
                  onResetSystemForUAT={handleResetSystemForUAT}
                  liveRecordCount={universe.length + engagements.length + issues.length + userProfiles.length}
                />
              )}

              {(activeTab === 'master-data' ||
                activeTab === 'setup' ||
                activeTab === 'access') && (
                <MasterDataSetupAccessView
                  tab={activeTab}
                  currentUser={currentUser ?? FALLBACK_USER}
                  userProfiles={userProfiles}
                  canSimulateAccess={isSystemAdminRole(authSession.role)}
                  accessActive={accessActive}
                  onToggleAccess={() => {
                    if (isSystemAdminRole(authSession.role)) {
                      setAndPersistAccessMode(accessMode === 'enforced' ? 'off' : 'enforced');
                    }
                  }}
                  onSelectTab={handleSelectTab}
                  onAddUserProfile={handleAddUserProfile}
                  onUpdateUserProfile={handleUpdateUserProfile}
                  onDeleteUserProfile={handleDeleteUserProfile}
                  onResetSystemForUAT={handleResetSystemForUAT}
                  onRolePermissionMatrixChange={setPermissionMatrix}
                  universe={scopedUniverse}
                  engagements={scopedEngagements}
                  issues={scopedIssues}
                  auditDivisionRiskScales={auditDivisionRiskScales}
                  onUpdateUniverseEntity={handleUpdateUniverseEntity}
                  onEntityTypesChange={setMasterEntityTypes}
                  onAuditCategoriesChange={setMasterAuditCategories}
                  passwordChangeRequests={passwordChangeRequests}
                  onRefreshPasswordRequests={refreshPasswordRequests}
                />
              )}
            </>
          );
        })()}
      </HeaderAndLifecycle>
    </>
  );
}
