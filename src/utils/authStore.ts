/**
 * authStore.ts — Unified Supabase Authentication & User Account Store
 *
 * Unifies `system_users` (credentials, lockout, password policy) and
 * `user_profiles` (audit roles, approvals, employee numbers) so there is
 * a single logical user record across login, Access management, and fieldwork.
 */

import { supabase } from './supabaseClient';
import { validatePasswordStrength } from './security';
import { normalizeRole } from './rbac';
import type { UserProfile } from '../data/auditData';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type SystemRole = string;

export interface SystemUser {
  id: string;
  username: string;
  fullName: string;
  email: string;
  role: SystemRole;
  passwordHash: string;
  isActive: boolean;
  isLocked: boolean;
  failedLoginCount: number;
  requiresPasswordChange: boolean;
  createdAt: string;
  lastLogin: string | null;
  modifiedAt: string;
}

export interface AuthSession {
  userId: string;
  username: string;
  email?: string;
  role: SystemRole;
  fullName: string;
  token: string;
  issuedAt: string;
  expiresAt: string;
  requiresPasswordChange: boolean;
}

export interface LoginResult {
  success: boolean;
  session?: AuthSession;
  error?: string;
  locked?: boolean;
  requiresPasswordChange?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const SESSION_KEY = 'csb_auth_session';
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;
const MAX_FAILED_LOGINS = 3;
const GENERIC_LOGIN_ERROR = 'Login failed. Invalid user ID or password.';
export const INITIAL_USER_PASSWORD = 'CsbAudit@2026!';

let dbRoleConstraintDetected = false;

export function hasDbRoleConstraintNotice(): boolean {
  return dbRoleConstraintDetected;
}

// ─────────────────────────────────────────────────────────────────────────────
// Crypto & Helper Utilities
// ─────────────────────────────────────────────────────────────────────────────

export async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function normalizeIdentifier(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '');
}

function normalizeEmail(raw: string, fallbackName: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.includes('@')) {
    const [local, domain] = trimmed.split('@');
    const cleanLocal = normalizeIdentifier(local.replace(/[^a-z0-9._-]/g, '.')) || 'user';
    return `${cleanLocal}@${domain}`;
  }
  const cleanName = normalizeIdentifier(fallbackName.toLowerCase().replace(/[^a-z0-9._-]/g, '.')) || 'user';
  return `${cleanName}@citysavings.com.ph`;
}

export function deriveUsername(email: string, fullName: string): string {
  const trimmed = email.trim().toLowerCase();
  if (trimmed.includes('@')) {
    return normalizeIdentifier(trimmed.split('@')[0].replace(/[^a-z0-9._-]/g, '.')) || 'user';
  }
  return normalizeIdentifier(fullName.toLowerCase().replace(/[^a-z0-9._-]/g, '.')) || `user.${Date.now()}`;
}

export function resolveAuditRoleLabel(headerSubtitle?: string | null, roleTitle?: string | null): string {
  const primary = (headerSubtitle ?? '').trim();
  if (primary) {
    const role = primary.replace(/\s*\(Internal Audit\)\s*$/i, '').trim();
    return role.toLowerCase() === 'auditee' ? 'Issue Owner (auditee)' : role;
  }
  const secondary = (roleTitle ?? '').trim();
  if (secondary) {
    const role = secondary.replace(/\s*\(Internal Audit\)\s*$/i, '').trim();
    return role.toLowerCase() === 'auditee' ? 'Issue Owner (auditee)' : role;
  }
  return 'Auditor';
}

export function isSystemAdminRole(role?: string | null, isPrivileged?: boolean): boolean {
  if (isPrivileged) return true;
  const trimmed = (role || '').trim().toLowerCase();
  if (!trimmed) return false;
  return trimmed === 'admin' || trimmed === 'system administrator' || trimmed.includes('system administrator');
}

export function isAdminAuditRole(roleName?: string, isPrivileged?: boolean): boolean {
  if (isSystemAdminRole(roleName, isPrivileged)) return true;
  if (!roleName) return false;
  return normalizeRole(roleName) === 'System administrator';
}

function toLegacySystemRole(roleName?: string): 'admin' | 'user' {
  return isAdminAuditRole(roleName) ? 'admin' : 'user';
}

function isRoleCheckConstraintError(error?: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '23514' || Boolean(error.message?.includes('system_users_role_check'));
}

// ─────────────────────────────────────────────────────────────────────────────
// Session Cache (sessionStorage — tab-scoped)
// ─────────────────────────────────────────────────────────────────────────────

export function loadSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as AuthSession;
    const expiresAt = new Date(session.expiresAt).getTime();
    if (!session.userId || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      clearSession();
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession): void {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  sessionStorage.removeItem(SESSION_KEY);
}

// ─────────────────────────────────────────────────────────────────────────────
// Row Mapper
// ─────────────────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToSystemUser(row: any): SystemUser {
  return {
    id: String(row.id),
    username: String(row.username),
    fullName: String(row.full_name ?? row.username),
    email: String(row.email ?? ''),
    role: String(row.role ?? 'Auditor').trim() || 'Auditor',
    passwordHash: '',
    isActive: row.is_active !== false,
    isLocked: Boolean(row.is_locked),
    failedLoginCount: Number(row.failed_login_count ?? 0),
    requiresPasswordChange: Boolean(row.requires_password_change),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    lastLogin: row.last_login ? String(row.last_login) : null,
    modifiedAt: String(row.modified_at ?? new Date().toISOString()),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Find matching system_user / user_profile helpers
// ─────────────────────────────────────────────────────────────────────────────

interface SystemUserDbRow {
  id: string;
  username: string;
  full_name: string | null;
  email: string | null;
  role: string;
  password_hash: string;
  is_active: boolean;
  is_locked: boolean;
  failed_login_count: number;
  requires_password_change: boolean;
}

async function findMatchingSystemUserId(params: {
  id?: string;
  email?: string;
  username?: string;
  fullName?: string;
}): Promise<string | null> {
  const { data } = await supabase
    .from('system_users')
    .select('id,username,full_name,email');
  if (!data) return null;

  const cleanEmail = params.email ? normalizeEmail(params.email, params.fullName || '') : '';
  const cleanUsername = params.username ? normalizeIdentifier(params.username) : '';
  const cleanName = params.fullName?.trim().toLowerCase() || '';

  const byId = params.id ? data.find((u) => u.id === params.id) : undefined;
  if (byId) return byId.id;

  const byEmail = cleanEmail
    ? data.find((u) => {
        const uEmail = u.email ? normalizeEmail(u.email, u.full_name || '') : '';
        return uEmail === cleanEmail || u.email?.toLowerCase() === params.email?.trim().toLowerCase();
      })
    : undefined;
  if (byEmail) return byEmail.id;

  const byUsername = cleanUsername
    ? data.find((u) => normalizeIdentifier(u.username) === cleanUsername)
    : undefined;
  if (byUsername) return byUsername.id;

  const byName = cleanName
    ? data.find((u) => (u.full_name || '').trim().toLowerCase() === cleanName)
    : undefined;
  return byName?.id ?? null;
}

async function syncMatchingUserProfileSecurity(
  targetUser: { id: string; email?: string | null; full_name?: string | null },
  fields: Record<string, unknown>
): Promise<void> {
  try {
    const { data: profiles } = await supabase
      .from('user_profiles')
      .select('id,name');
    if (!profiles) return;

    const cleanName = (targetUser.full_name || '').trim().toLowerCase();
    const matchedIds = profiles
      .filter((p) => p.id === targetUser.id || (cleanName && p.name.trim().toLowerCase() === cleanName))
      .map((p) => p.id);

    if (matchedIds.length > 0) {
      await supabase
        .from('user_profiles')
        .update({ ...fields, updated_at: new Date().toISOString() })
        .in('id', matchedIds);
    }
  } catch {
    // Non-fatal sync
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Seed / Unified Sync
// ─────────────────────────────────────────────────────────────────────────────

export async function seedDefaultAdmin(): Promise<void> {
  try {
    const { count, error } = await supabase
      .from('system_users')
      .select('id', { count: 'exact', head: true });
    if (error || (count ?? 0) > 0) return;

    const now = new Date().toISOString();
    const passwordHash = await hashPassword(INITIAL_USER_PASSWORD);
    const baseRow = {
      id: 'sys-admin-001',
      username: 'admin',
      full_name: 'System Administrator',
      email: 'admin@citysavings.com.ph',
      role: 'System administrator',
      password_hash: passwordHash,
      is_active: true,
      is_locked: false,
      failed_login_count: 0,
      requires_password_change: true,
      created_at: now,
      modified_at: now,
    };
    const { error: insertErr } = await supabase.from('system_users').insert(baseRow);
    if (isRoleCheckConstraintError(insertErr)) {
      dbRoleConstraintDetected = true;
      await supabase.from('system_users').insert({ ...baseRow, role: 'admin' });
    }
  } catch {
    // Ignore bootstrap errors if database is unreachable during offline start
  }
}

export async function fetchSystemUsersMap(): Promise<Record<string, SystemUser>> {
  const users = await loadUsers();
  const map: Record<string, SystemUser> = {};
  users.forEach((u) => {
    map[u.id] = u;
    if (u.email) map[u.email.toLowerCase()] = u;
    if (u.username) map[normalizeIdentifier(u.username)] = u;
    if (u.fullName) map[`name:${u.fullName.trim().toLowerCase()}`] = u;
  });
  return map;
}

export async function ensureSystemUsersForProfiles(
  profiles: UserProfile[],
  emailByProfileId: Record<string, string> = {}
): Promise<number> {
  if (!profiles.length) return 0;
  try {
    const { data: existingSys, error } = await supabase
      .from('system_users')
      .select('id,username,full_name,email,role');
    if (error || !existingSys) return 0;

    const existingIds = new Set(existingSys.map((u) => u.id));
    const usedUsernames = new Set(existingSys.map((u) => normalizeIdentifier(u.username)));
    const existingEmails = new Set(
      existingSys
        .filter((u) => Boolean(u.email))
        .map((u) => normalizeEmail(u.email as string, u.full_name || ''))
    );
    const existingNames = new Set(
      existingSys
        .filter((u) => Boolean(u.full_name))
        .map((u) => (u.full_name as string).trim().toLowerCase())
    );

    const missingRows: Array<Record<string, unknown>> = [];
    const defaultHash = await hashPassword(INITIAL_USER_PASSWORD);
    const now = new Date().toISOString();

    for (const p of profiles) {
      const rawEmail = p.email || emailByProfileId[p.id] || '';
      const cleanEmail = normalizeEmail(rawEmail, p.name);
      const baseUsername = deriveUsername(cleanEmail, p.name);
      const cleanName = p.name.trim().toLowerCase();
      const actualRole = resolveAuditRoleLabel(p.headerSubtitle, p.roleTitle);

      // Also upgrade legacy 'admin' / 'user' roles in system_users to the profile's actual role if possible
      const matchedExisting = existingSys.find(
        (u) =>
          u.id === p.id ||
          (u.email && normalizeEmail(u.email, u.full_name || '') === cleanEmail) ||
          (u.full_name && u.full_name.trim().toLowerCase() === cleanName)
      );
      if (matchedExisting) {
        const currentSysRole = String(matchedExisting.role || '').trim();
        if (
          (currentSysRole === 'admin' || currentSysRole === 'user') &&
          actualRole &&
          currentSysRole !== actualRole &&
          !dbRoleConstraintDetected
        ) {
          const { error: upgradeErr } = await supabase
            .from('system_users')
            .update({ role: actualRole, modified_at: now })
            .eq('id', matchedExisting.id);
          if (isRoleCheckConstraintError(upgradeErr)) {
            dbRoleConstraintDetected = true;
          }
        }
        continue;
      }

      const alreadyExists =
        existingIds.has(p.id) ||
        existingEmails.has(cleanEmail) ||
        existingNames.has(cleanName) ||
        usedUsernames.has(baseUsername);

      if (alreadyExists) continue;

      let username = baseUsername;
      let suffix = 2;
      while (usedUsernames.has(username)) {
        username = `${baseUsername}.${suffix}`;
        suffix += 1;
      }
      usedUsernames.add(username);

      missingRows.push({
        id: p.id,
        username,
        full_name: p.name,
        email: cleanEmail,
        role: actualRole,
        password_hash: defaultHash,
        is_active: (p.accountStatus ?? 'Active') === 'Active',
        is_locked: Boolean(p.isLocked),
        failed_login_count: Number(p.failedLoginCount ?? 0),
        requires_password_change: true,
        created_at: now,
        modified_at: now,
      });
    }

    if (missingRows.length > 0) {
      const { error: upsertErr } = await supabase.from('system_users').upsert(missingRows);
      if (isRoleCheckConstraintError(upsertErr)) {
        dbRoleConstraintDetected = true;
        await supabase.from('system_users').upsert(
          missingRows.map((row) => ({
            ...row,
            role: toLegacySystemRole(String(row.role)),
          }))
        );
      }
    }
    return missingRows.length;
  } catch {
    return 0;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Auth Actions (Supabase `system_users`)
// ─────────────────────────────────────────────────────────────────────────────

function matchesUserInput(user: SystemUserDbRow, cleanInput: string, emailPrefix: string): boolean {
  const username = user.username.toLowerCase();
  const normUsername = normalizeIdentifier(username);
  const normInput = normalizeIdentifier(cleanInput);
  const normPrefix = normalizeIdentifier(emailPrefix);
  const fullName = user.full_name?.toLowerCase();
  const userEmail = user.email?.toLowerCase() ?? '';
  const normUserEmail = userEmail ? normalizeEmail(userEmail, user.full_name || '') : '';
  const normInputEmail = cleanInput.includes('@') ? normalizeEmail(cleanInput, '') : '';

  return (
    username === cleanInput ||
    normUsername === normInput ||
    userEmail === cleanInput ||
    (Boolean(normInputEmail) && normUserEmail === normInputEmail) ||
    username === emailPrefix ||
    normUsername === normPrefix ||
    fullName === cleanInput ||
    fullName?.replace(/\s+/g, '') === cleanInput.replace(/\s+/g, '')
  );
}

export async function login(username: string, password: string): Promise<LoginResult> {
  if (!username.trim() || !password) {
    return { success: false, error: GENERIC_LOGIN_ERROR };
  }

  const cleanInput = username.trim().toLowerCase();
  const emailPrefix = cleanInput.includes('@') ? cleanInput.split('@')[0] : cleanInput;

  const [{ data: users, error: usersError }, { data: profiles }] = await Promise.all([
    supabase
      .from('system_users')
      .select('id,username,full_name,email,role,password_hash,is_active,is_locked,failed_login_count,requires_password_change'),
    supabase.from('user_profiles').select('id,employee_number,name,role_title,header_subtitle'),
  ]);

  if (usersError) {
    return {
      success: false,
      error: `Unable to reach authentication directory: ${usersError.message}`,
    };
  }

  const profileRows = (profiles ?? []) as Array<{
    id: string;
    employee_number: string | null;
    name: string | null;
    role_title: string | null;
    header_subtitle: string | null;
  }>;

  const profileByEmpNo = profileRows.find(
    (row) =>
      typeof row.employee_number === 'string' &&
      row.employee_number.trim().toLowerCase() === cleanInput
  );
  const profileName = profileByEmpNo?.name?.toLowerCase();
  const profileEmployeeNumber = profileByEmpNo?.employee_number?.toLowerCase();

  const candidates = ((users ?? []) as SystemUserDbRow[]).filter(
    (user) =>
      matchesUserInput(user, cleanInput, emailPrefix) ||
      (profileByEmpNo &&
        (user.id === profileByEmpNo.id ||
          user.full_name?.toLowerCase() === profileName ||
          user.username.toLowerCase() === profileName?.replace(/\s+/g, '.') ||
          (profileEmployeeNumber && user.username.toLowerCase().includes(profileEmployeeNumber))))
  );

  if (candidates.length === 0) {
    return { success: false, error: GENERIC_LOGIN_ERROR };
  }

  const attemptedHash = await hashPassword(password);
  const targetUser =
    candidates.find((candidate) => candidate.password_hash === attemptedHash) ?? candidates[0];

  if (!targetUser.is_active) {
    return { success: false, error: GENERIC_LOGIN_ERROR };
  }

  if (targetUser.is_locked) {
    return {
      success: false,
      locked: true,
      error:
        'Your account has been locked due to multiple failed login attempts. Please contact your system administrator to unlock your account.',
    };
  }

  const now = new Date();
  if (targetUser.password_hash !== attemptedHash) {
    const failedLoginCount = (targetUser.failed_login_count ?? 0) + 1;
    const shouldLock = failedLoginCount >= MAX_FAILED_LOGINS;
    await Promise.all([
      supabase
        .from('system_users')
        .update({
          failed_login_count: failedLoginCount,
          is_locked: shouldLock,
          modified_at: now.toISOString(),
        })
        .eq('id', targetUser.id),
      syncMatchingUserProfileSecurity(targetUser, {
        failed_login_count: failedLoginCount,
        is_locked: shouldLock,
        account_modified_at: now.toISOString(),
      }),
    ]);

    return {
      success: false,
      locked: shouldLock,
      error: shouldLock
        ? `${GENERIC_LOGIN_ERROR} Your account has been locked after ${MAX_FAILED_LOGINS} failed attempts. Contact an administrator to unlock.`
        : GENERIC_LOGIN_ERROR,
    };
  }

  await Promise.all([
    supabase
      .from('system_users')
      .update({
        failed_login_count: 0,
        is_locked: false,
        last_login: now.toISOString(),
        modified_at: now.toISOString(),
      })
      .eq('id', targetUser.id),
    syncMatchingUserProfileSecurity(targetUser, {
      failed_login_count: 0,
      is_locked: false,
      last_login_date: now.toISOString(),
    }),
  ]);

  const matchedProfile =
    profileByEmpNo ??
    profileRows.find(
      (p) =>
        p.id === targetUser.id ||
        (targetUser.full_name && p.name?.trim().toLowerCase() === targetUser.full_name.trim().toLowerCase())
    );

  const rawDbRole = String(targetUser.role || '').trim();
  const resolvedRole =
    rawDbRole && rawDbRole !== 'admin' && rawDbRole !== 'user'
      ? rawDbRole
      : matchedProfile
        ? resolveAuditRoleLabel(matchedProfile.header_subtitle, matchedProfile.role_title)
        : rawDbRole === 'admin'
          ? 'System administrator'
          : 'Auditor';

  const session: AuthSession = {
    userId: targetUser.id,
    username: targetUser.username,
    email: targetUser.email ?? undefined,
    role: resolvedRole,
    fullName: targetUser.full_name || targetUser.username,
    token: randomToken(),
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + SESSION_DURATION_MS).toISOString(),
    requiresPasswordChange: Boolean(targetUser.requires_password_change),
  };

  saveSession(session);
  return {
    success: true,
    session,
    requiresPasswordChange: session.requiresPasswordChange,
  };
}

export function logout(): void {
  clearSession();
}

// ─────────────────────────────────────────────────────────────────────────────
// Unified User Account Operations (Supabase `system_users` + `user_profiles`)
// ─────────────────────────────────────────────────────────────────────────────

export async function loadUsers(): Promise<SystemUser[]> {
  const { data, error } = await supabase
    .from('system_users')
    .select(
      'id,username,full_name,email,role,is_active,is_locked,failed_login_count,requires_password_change,created_at,last_login,modified_at'
    )
    .order('created_at');

  if (error || !data) {
    console.error('loadUsers:', error?.message);
    return [];
  }
  return data.map(rowToSystemUser);
}

export async function adminAddUser(
  session: AuthSession,
  data: { id?: string; username: string; fullName: string; email: string; role: SystemRole; password: string }
): Promise<{ success: boolean; error?: string }> {
  if (!isSystemAdminRole(session.role)) {
    return { success: false, error: 'Access denied. System administrator role required.' };
  }
  const cleanUsername = normalizeIdentifier(data.username.replace(/[^a-zA-Z0-9._-]/g, '.'));
  const cleanName = data.fullName.trim();
  const cleanEmail = normalizeEmail(data.email, cleanName);
  const cleanRole = data.role.trim() || 'Auditor';
  if (!cleanUsername || !cleanName || !cleanEmail) {
    return { success: false, error: 'Username, full name, and email are required.' };
  }

  const { data: existing } = await supabase
    .from('system_users')
    .select('id')
    .eq('username', cleanUsername)
    .maybeSingle();

  if (existing) {
    return { success: false, error: `Username "${cleanUsername}" already exists.` };
  }

  const rawPassword = data.password.trim() || INITIAL_USER_PASSWORD;
  const passwordHash = await hashPassword(rawPassword);
  const now = new Date().toISOString();

  const row = {
    id: data.id || `usr-${Date.now()}`,
    username: cleanUsername,
    full_name: cleanName,
    email: cleanEmail,
    role: cleanRole,
    password_hash: passwordHash,
    is_active: true,
    is_locked: false,
    failed_login_count: 0,
    requires_password_change: true,
    created_at: now,
    modified_at: now,
  };

  let { error } = await supabase.from('system_users').insert(row);
  if (isRoleCheckConstraintError(error)) {
    dbRoleConstraintDetected = true;
    const retry = await supabase.from('system_users').insert({
      ...row,
      role: toLegacySystemRole(cleanRole),
    });
    error = retry.error;
  }

  if (error) {
    return { success: false, error: error.message };
  }
  return { success: true };
}

export async function adminUnlockUser(
  _session: AuthSession | null,
  targetUserId: string,
  meta?: { email?: string; fullName?: string }
): Promise<{ success: boolean; error?: string }> {
  const matchedId =
    (await findMatchingSystemUserId({
      id: targetUserId,
      email: meta?.email,
      fullName: meta?.fullName,
    })) || targetUserId;

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('system_users')
    .update({
      is_locked: false,
      failed_login_count: 0,
      modified_at: now,
    })
    .eq('id', matchedId);

  await syncMatchingUserProfileSecurity(
    { id: targetUserId, email: meta?.email, full_name: meta?.fullName },
    { is_locked: false, failed_login_count: 0, account_modified_at: now }
  );

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function adminToggleActive(
  session: AuthSession | null,
  targetUserId: string,
  explicitActive?: boolean,
  meta?: { email?: string; fullName?: string }
): Promise<{ success: boolean; error?: string }> {
  if (session && targetUserId === session.userId) {
    return { success: false, error: 'You cannot deactivate your own account.' };
  }

  const matchedId =
    (await findMatchingSystemUserId({
      id: targetUserId,
      email: meta?.email,
      fullName: meta?.fullName,
    })) || targetUserId;

  let nextActive = explicitActive;
  if (nextActive === undefined) {
    const { data, error: fetchErr } = await supabase
      .from('system_users')
      .select('is_active')
      .eq('id', matchedId)
      .maybeSingle();

    if (fetchErr || !data) return { success: false, error: 'User account not found.' };
    nextActive = !data.is_active;
  }

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('system_users')
    .update({
      is_active: nextActive,
      modified_at: now,
    })
    .eq('id', matchedId);

  await syncMatchingUserProfileSecurity(
    { id: targetUserId, email: meta?.email, full_name: meta?.fullName },
    { account_status: nextActive ? 'Active' : 'Inactive', account_modified_at: now }
  );

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function adminResetPassword(
  _session: AuthSession | null,
  targetUserId: string,
  newPassword: string,
  meta?: { email?: string; fullName?: string; role?: SystemRole }
): Promise<{ success: boolean; error?: string }> {
  if (!newPassword || newPassword.length < 8) {
    return { success: false, error: 'Temporary password must be at least 8 characters.' };
  }

  const matchedId = await findMatchingSystemUserId({
    id: targetUserId,
    email: meta?.email,
    fullName: meta?.fullName,
  });

  const passwordHash = await hashPassword(newPassword);
  const now = new Date().toISOString();
  const cleanRole = (meta?.role || 'Auditor').trim() || 'Auditor';

  if (matchedId) {
    const { error } = await supabase
      .from('system_users')
      .update({
        password_hash: passwordHash,
        requires_password_change: true,
        is_locked: false,
        failed_login_count: 0,
        modified_at: now,
      })
      .eq('id', matchedId);

    if (error) return { success: false, error: error.message };
  } else if (meta?.fullName) {
    const cleanEmail = normalizeEmail(meta.email || '', meta.fullName);
    const row = {
      id: targetUserId,
      username: deriveUsername(cleanEmail, meta.fullName),
      full_name: meta.fullName,
      email: cleanEmail,
      role: cleanRole,
      password_hash: passwordHash,
      is_active: true,
      is_locked: false,
      failed_login_count: 0,
      requires_password_change: true,
      created_at: now,
      modified_at: now,
    };
    let { error } = await supabase.from('system_users').insert(row);
    if (isRoleCheckConstraintError(error)) {
      dbRoleConstraintDetected = true;
      const retry = await supabase.from('system_users').insert({
        ...row,
        role: toLegacySystemRole(cleanRole),
      });
      error = retry.error;
    }
    if (error) return { success: false, error: error.message };
  }

  await syncMatchingUserProfileSecurity(
    { id: targetUserId, email: meta?.email, full_name: meta?.fullName },
    {
      requires_password_change: true,
      is_locked: false,
      failed_login_count: 0,
      account_modified_at: now,
    }
  );

  return { success: true };
}

export async function changeOwnPassword(
  session: AuthSession,
  currentPassword: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  const { data, error: fetchErr } = await supabase
    .from('system_users')
    .select('id,password_hash,role,full_name,email')
    .eq('id', session.userId)
    .maybeSingle();

  if (fetchErr || !data) {
    return { success: false, error: 'User account not found.' };
  }

  const currentHash = await hashPassword(currentPassword);
  if (data.password_hash !== currentHash) {
    return { success: false, error: 'Current password is incorrect.' };
  }

  const strength = validatePasswordStrength(
    newPassword,
    isSystemAdminRole(data.role) || isSystemAdminRole(session.role)
  );
  if (!strength.valid) {
    return { success: false, error: strength.violations[0] || 'Password does not meet complexity policy.' };
  }

  const nextHash = await hashPassword(newPassword);
  if (nextHash === currentHash) {
    return { success: false, error: 'New password must differ from your current password.' };
  }

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('system_users')
    .update({
      password_hash: nextHash,
      requires_password_change: false,
      modified_at: now,
    })
    .eq('id', session.userId);

  if (error) return { success: false, error: error.message };

  await syncMatchingUserProfileSecurity(
    { id: data.id, email: data.email, full_name: data.full_name },
    {
      requires_password_change: false,
      password_last_changed: now,
      account_modified_at: now,
    }
  );

  const updatedSession: AuthSession = { ...session, requiresPasswordChange: false };
  saveSession(updatedSession);
  return { success: true };
}

export async function createOrSyncSystemUser(data: {
  id?: string;
  username: string;
  fullName: string;
  email: string;
  role: SystemRole;
  isActive?: boolean;
  isLocked?: boolean;
  password?: string;
}): Promise<{ success: boolean; error?: string }> {
  const cleanName = data.fullName.trim();
  const cleanEmail = normalizeEmail(data.email, cleanName);
  const cleanUsername =
    normalizeIdentifier(data.username.replace(/[^a-zA-Z0-9._-]/g, '.')) ||
    deriveUsername(cleanEmail, cleanName);
  const cleanRole = data.role.trim() || 'Auditor';

  if (!cleanUsername || !cleanName) {
    return { success: false, error: 'Username and full name are required.' };
  }

  const matchedId = await findMatchingSystemUserId({
    id: data.id,
    email: cleanEmail,
    username: cleanUsername,
    fullName: cleanName,
  });

  const now = new Date().toISOString();
  if (matchedId) {
    const updatePayload: Record<string, unknown> = {
      full_name: cleanName,
      email: cleanEmail,
      role: cleanRole,
      is_active: data.isActive ?? true,
      ...(data.isLocked !== undefined ? { is_locked: data.isLocked } : {}),
      modified_at: now,
    };
    if (data.password && data.password.trim()) {
      updatePayload.password_hash = await hashPassword(data.password.trim());
      updatePayload.requires_password_change = true;
    }
    let { error } = await supabase
      .from('system_users')
      .update(updatePayload)
      .eq('id', matchedId);
    if (isRoleCheckConstraintError(error)) {
      dbRoleConstraintDetected = true;
      const retry = await supabase
        .from('system_users')
        .update({
          ...updatePayload,
          role: toLegacySystemRole(cleanRole),
        })
        .eq('id', matchedId);
      error = retry.error;
    }
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  const rawPassword = data.password?.trim() || INITIAL_USER_PASSWORD;
  const passwordHash = await hashPassword(rawPassword);
  const row = {
    id: data.id || `usr-${Date.now()}`,
    username: cleanUsername,
    full_name: cleanName,
    email: cleanEmail,
    role: cleanRole,
    password_hash: passwordHash,
    is_active: data.isActive ?? true,
    is_locked: data.isLocked ?? false,
    failed_login_count: 0,
    requires_password_change: true,
    created_at: now,
    modified_at: now,
  };
  let { error } = await supabase.from('system_users').insert(row);
  if (isRoleCheckConstraintError(error)) {
    dbRoleConstraintDetected = true;
    const retry = await supabase.from('system_users').insert({
      ...row,
      role: toLegacySystemRole(cleanRole),
    });
    error = retry.error;
  }

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function deleteUnifiedSystemUser(
  id: string,
  meta?: { email?: string; fullName?: string }
): Promise<void> {
  const matchedId = await findMatchingSystemUserId({
    id,
    email: meta?.email,
    fullName: meta?.fullName,
  });
  if (matchedId) {
    await supabase.from('system_users').delete().eq('id', matchedId);
  }
}

export function syncProfileChangesToSession(
  targetUserId: string,
  patch: { fullName?: string; email?: string; role?: SystemRole }
): AuthSession | null {
  const current = loadSession();
  if (!current) return null;
  const sameId = current.userId === targetUserId;
  const sameEmail =
    patch.email &&
    current.email &&
    patch.email.trim().toLowerCase() === current.email.trim().toLowerCase();
  if (!sameId && !sameEmail) return current;

  const next: AuthSession = {
    ...current,
    ...(patch.fullName?.trim() ? { fullName: patch.fullName.trim() } : {}),
    ...(patch.email?.trim() ? { email: patch.email.trim().toLowerCase() } : {}),
    ...(patch.role?.trim() ? { role: patch.role.trim() } : {}),
  };
  saveSession(next);
  return next;
}

export async function updateOwnSystemUserProfile(
  session: AuthSession,
  patch: { fullName: string }
): Promise<{ success: boolean; error?: string }> {
  const cleanName = patch.fullName.trim();
  if (!cleanName) {
    return { success: false, error: 'Full name cannot be empty.' };
  }
  const now = new Date().toISOString();
  const matchedId =
    (await findMatchingSystemUserId({
      id: session.userId,
      email: session.email,
      username: session.username,
      fullName: session.fullName,
    })) || session.userId;

  const { error } = await supabase
    .from('system_users')
    .update({ full_name: cleanName, modified_at: now })
    .eq('id', matchedId);

  if (error) {
    return { success: false, error: error.message };
  }
  syncProfileChangesToSession(session.userId, { fullName: cleanName });
  return { success: true };
}

export function reconcileSystemAndProfileUsers(
  profiles: UserProfile[],
  sysUsers: SystemUser[]
): UserProfile[] {
  const merged: UserProfile[] = [];
  const matchedSysIds = new Set<string>();

  for (const profile of profiles) {
    const cleanEmail = (profile.email || '').trim().toLowerCase();
    const cleanName = profile.name.trim().toLowerCase();
    const matchedSys = sysUsers.find(
      (sys) =>
        sys.id === profile.id ||
        (cleanEmail && sys.email.trim().toLowerCase() === cleanEmail) ||
        (cleanName && sys.fullName.trim().toLowerCase() === cleanName)
    );
    if (matchedSys) {
      matchedSysIds.add(matchedSys.id);
    }
    const resolvedRole =
      profile.headerSubtitle?.trim() ||
      (matchedSys && matchedSys.role !== 'admin' && matchedSys.role !== 'user'
        ? matchedSys.role
        : profile.roleTitle);

    merged.push({
      ...profile,
      email: profile.email || matchedSys?.email || '',
      headerSubtitle: resolvedRole,
      accountStatus: matchedSys
        ? matchedSys.isActive
          ? 'Active'
          : 'Inactive'
        : profile.accountStatus ?? 'Active',
      isLocked: matchedSys ? matchedSys.isLocked : Boolean(profile.isLocked),
      failedLoginCount: matchedSys
        ? matchedSys.failedLoginCount
        : profile.failedLoginCount ?? 0,
      lastLoginDate: matchedSys?.lastLogin || profile.lastLoginDate,
      requiresPasswordChange: matchedSys
        ? matchedSys.requiresPasswordChange
        : profile.requiresPasswordChange,
    });
  }

  for (const sys of sysUsers) {
    if (matchedSysIds.has(sys.id)) continue;
    const roleLabel =
      sys.role === 'admin'
        ? 'System administrator'
        : sys.role === 'user'
          ? 'Auditor'
          : sys.role || 'Auditor';
    const isAdmin = isAdminAuditRole(roleLabel);
    const displayName = sys.fullName || sys.username;
    const isCAE = roleLabel.toLowerCase().includes('chief audit executive');
    const isDivHead = roleLabel.toLowerCase().includes('division head') || roleLabel.toLowerCase().includes('supervisor');

    merged.push({
      id: sys.id,
      name: displayName,
      email: sys.email || `${sys.username}@citysavings.com.ph`,
      roleTitle: roleLabel,
      fullLabel: `${displayName} – ${roleLabel}`,
      headerSubtitle: roleLabel,
      department: roleLabel.toLowerCase().includes('auditee') ? 'Business Unit' : 'Internal Audit',
      canApproveHead: isAdmin || isCAE || isDivHead,
      canApproveIndependent: isAdmin || isCAE || isDivHead,
      canApproveCAE: isAdmin || isCAE,
      isPrivileged: isAdmin,
      accountStatus: sys.isActive ? 'Active' : 'Inactive',
      isLocked: sys.isLocked,
      failedLoginCount: sys.failedLoginCount,
      lastLoginDate: sys.lastLogin ?? undefined,
      requiresPasswordChange: sys.requiresPasswordChange,
      accountModifiedAt: sys.modifiedAt,
    });
  }

  return merged;
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin-Approved Password Change Requests (`master_data['password_change_requests']`)
// ─────────────────────────────────────────────────────────────────────────────

export interface PasswordChangeRequest {
  id: string;
  userId: string;
  username: string;
  fullName: string;
  email: string;
  role: string;
  newPasswordHash: string;
  reason?: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  requestedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

const PASSWORD_REQUESTS_MASTER_ID = 'password_change_requests';
const PASSWORD_REQUESTS_LOCAL_KEY = `ams_master_${PASSWORD_REQUESTS_MASTER_ID}`;

async function savePasswordChangeRequestsList(requests: PasswordChangeRequest[]): Promise<boolean> {
  try {
    localStorage.setItem(PASSWORD_REQUESTS_LOCAL_KEY, JSON.stringify(requests));
  } catch {
    // ignore storage quota errors
  }
  const { error } = await supabase
    .from('master_data')
    .upsert({ id: PASSWORD_REQUESTS_MASTER_ID, data: requests });
  if (error) {
    console.error('savePasswordChangeRequestsList:', error.message);
    return false;
  }
  return true;
}

export async function fetchPasswordChangeRequests(): Promise<PasswordChangeRequest[]> {
  try {
    const { data, error } = await supabase
      .from('master_data')
      .select('data')
      .eq('id', PASSWORD_REQUESTS_MASTER_ID)
      .maybeSingle();
    if (!error && data && Array.isArray(data.data)) {
      const list = data.data as PasswordChangeRequest[];
      try {
        localStorage.setItem(PASSWORD_REQUESTS_LOCAL_KEY, JSON.stringify(list));
      } catch {
        // ignore
      }
      return list;
    }
  } catch {
    // fallback below
  }
  try {
    const cached = localStorage.getItem(PASSWORD_REQUESTS_LOCAL_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) return parsed as PasswordChangeRequest[];
    }
  } catch {
    // ignore
  }
  return [];
}

export async function submitPasswordChangeRequest(
  session: AuthSession,
  currentPassword: string,
  newPassword: string,
  reason?: string
): Promise<{ success: boolean; error?: string; request?: PasswordChangeRequest }> {
  if (!currentPassword || !newPassword) {
    return { success: false, error: 'Current password and new password are required.' };
  }

  const matchedId =
    (await findMatchingSystemUserId({
      id: session.userId,
      email: session.email,
      username: session.username,
      fullName: session.fullName,
    })) || session.userId;

  const { data, error: fetchErr } = await supabase
    .from('system_users')
    .select('id,username,password_hash,role,full_name,email')
    .eq('id', matchedId)
    .maybeSingle();

  if (fetchErr || !data) {
    return { success: false, error: 'Unable to locate your user account for password verification.' };
  }

  const currentHash = await hashPassword(currentPassword);
  if (data.password_hash !== currentHash) {
    return { success: false, error: 'Current password is incorrect.' };
  }

  const isPrivileged = isAdminAuditRole(data.role) || isAdminAuditRole(session.role);
  const strength = validatePasswordStrength(newPassword, isPrivileged);
  if (!strength.valid) {
    return { success: false, error: strength.violations[0] || 'New password does not meet complexity policy.' };
  }

  const nextHash = await hashPassword(newPassword);
  if (nextHash === currentHash) {
    return { success: false, error: 'New password must differ from your current password.' };
  }

  const existing = await fetchPasswordChangeRequests();
  const hasPending = existing.some(
    (req) =>
      req.status === 'Pending' &&
      (req.userId === data.id ||
        req.userId === session.userId ||
        (req.email && data.email && req.email.toLowerCase() === String(data.email).toLowerCase()))
  );
  if (hasPending) {
    return {
      success: false,
      error: 'You already have a pending password change request awaiting System Administrator approval.',
    };
  }

  const now = new Date().toISOString();
  const newReq: PasswordChangeRequest = {
    id: `pwr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: data.id,
    username: String(data.username || session.username),
    fullName: String(data.full_name || session.fullName),
    email: String(data.email || session.email || ''),
    role: session.role || String(data.role || 'Auditor'),
    newPasswordHash: nextHash,
    reason: reason?.trim() || undefined,
    status: 'Pending',
    requestedAt: now,
  };

  const ok = await savePasswordChangeRequestsList([newReq, ...existing]);
  if (!ok) {
    return { success: false, error: 'Failed to submit password change request to the database.' };
  }
  return { success: true, request: newReq };
}

export async function approvePasswordChangeRequest(
  adminSession: AuthSession | null,
  requestId: string,
  reviewNote?: string
): Promise<{ success: boolean; error?: string }> {
  if (!adminSession || !isAdminAuditRole(adminSession.role)) {
    return { success: false, error: 'Only a System administrator can approve password change requests.' };
  }

  const existing = await fetchPasswordChangeRequests();
  const target = existing.find((req) => req.id === requestId);
  if (!target) {
    return { success: false, error: 'Password change request not found.' };
  }
  if (target.status !== 'Pending') {
    return { success: false, error: `Request has already been ${target.status.toLowerCase()}.` };
  }

  const matchedId =
    (await findMatchingSystemUserId({
      id: target.userId,
      email: target.email,
      username: target.username,
      fullName: target.fullName,
    })) || target.userId;

  const now = new Date().toISOString();
  const { error: updateErr } = await supabase
    .from('system_users')
    .update({
      password_hash: target.newPasswordHash,
      requires_password_change: false,
      is_locked: false,
      failed_login_count: 0,
      modified_at: now,
    })
    .eq('id', matchedId);

  if (updateErr) {
    return { success: false, error: `Unable to update password: ${updateErr.message}` };
  }

  await syncMatchingUserProfileSecurity(
    { id: target.userId, email: target.email, full_name: target.fullName },
    {
      requires_password_change: false,
      is_locked: false,
      failed_login_count: 0,
      password_last_changed: now,
      account_modified_at: now,
    }
  );

  const updatedList = existing.map((req) =>
    req.id === requestId
      ? {
          ...req,
          status: 'Approved' as const,
          reviewedBy: adminSession.fullName,
          reviewedAt: now,
          reviewNote: reviewNote?.trim() || 'Approved by System administrator',
        }
      : req
  );
  await savePasswordChangeRequestsList(updatedList);
  return { success: true };
}

export async function rejectPasswordChangeRequest(
  adminSession: AuthSession | null,
  requestId: string,
  reviewNote?: string
): Promise<{ success: boolean; error?: string }> {
  if (!adminSession || !isAdminAuditRole(adminSession.role)) {
    return { success: false, error: 'Only a System administrator can reject password change requests.' };
  }

  const existing = await fetchPasswordChangeRequests();
  const target = existing.find((req) => req.id === requestId);
  if (!target) {
    return { success: false, error: 'Password change request not found.' };
  }
  if (target.status !== 'Pending') {
    return { success: false, error: `Request has already been ${target.status.toLowerCase()}.` };
  }

  const now = new Date().toISOString();
  const updatedList = existing.map((req) =>
    req.id === requestId
      ? {
          ...req,
          status: 'Rejected' as const,
          reviewedBy: adminSession.fullName,
          reviewedAt: now,
          reviewNote: reviewNote?.trim() || 'Rejected by System administrator',
        }
      : req
  );
  const ok = await savePasswordChangeRequestsList(updatedList);
  if (!ok) {
    return { success: false, error: 'Unable to record rejection.' };
  }
  return { success: true };
}

