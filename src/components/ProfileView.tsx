import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  Mail,
  Phone,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { MainTabId, UserProfile } from '../data/auditData';
import {
  approvePasswordChangeRequest,
  AuthSession,
  isAdminAuditRole,
  loadSession,
  PasswordChangeRequest,
  rejectPasswordChangeRequest,
  submitPasswordChangeRequest,
  updateOwnSystemUserProfile,
} from '../utils/authStore';
import { formatAuditDate } from '../utils/auditMetadata';
import {
  AppRoleDefinition,
  normalizeRole,
  RolePermissionMatrixRow,
} from '../utils/rbac';
import {
  PASSWORD_STRENGTH_COLORS,
  PASSWORD_STRENGTH_LABELS,
  scorePasswordStrength,
  validatePasswordStrength,
} from '../utils/security';

interface ProfileViewProps {
  currentUser: UserProfile;
  authSession: AuthSession;
  permissionMatrix: RolePermissionMatrixRow[];
  passwordRequests: PasswordChangeRequest[];
  onUpdateProfile: (profile: UserProfile) => void;
  onRefreshAuthSession: (next: AuthSession) => void;
  onRefreshPasswordRequests: () => Promise<void> | void;
  onNavigateTab?: (tab: MainTabId) => void;
}

const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

function resolveRolePermissionValue(
  row: RolePermissionMatrixRow,
  roleName: string
): string {
  if (row.rolePermissions) {
    const exactKey = Object.keys(row.rolePermissions).find(
      (k) => k.trim().toLowerCase() === roleName.trim().toLowerCase()
    );
    if (exactKey !== undefined) {
      return row.rolePermissions[exactKey];
    }
  }
  const lower = normalizeRole(roleName).toLowerCase();
  const capLower = row.capability.toLowerCase();
  if (lower.includes('system administrator') || lower === 'admin') {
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
    if (
      capLower.includes('annual audit plan') ||
      capLower.includes('audit universe') ||
      capLower.includes('final audit report') ||
      capLower.includes('overview') ||
      capLower.includes('timeline')
    ) {
      return 'View';
    }
    return typeof row.supervising === 'string' ? row.supervising : '—';
  }
  if (lower.includes('audit supervisor') || lower.includes('supervising auditor')) {
    return typeof row.supervising === 'string' ? row.supervising : '—';
  }
  if (lower.includes('audit committee member')) {
    if (
      capLower.includes('overview') ||
      capLower.includes('timeline') ||
      capLower.includes('annual audit plan') ||
      capLower.includes('final audit report') ||
      capLower.includes('follow-up')
    ) {
      return 'View';
    }
    return '—';
  }
  if (lower.includes('executive viewer')) {
    if (
      capLower.includes('overview') ||
      capLower.includes('timeline') ||
      capLower.includes('annual audit plan') ||
      capLower.includes('final audit report')
    ) {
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
  if (lower.includes('auditee')) {
    return typeof row.auditee === 'string' ? row.auditee : '—';
  }
  return '—';
}

async function processAvatarFile(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_MIME.has(file.type)) {
    throw new Error('Please upload a PNG, JPG, or WebP image file.');
  }
  if (file.size > MAX_AVATAR_BYTES) {
    throw new Error('Image file must be 5 MB or smaller.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not decode selected image.'));
      image.src = objectUrl;
    });

    const targetSize = 256;
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas image processing is unavailable in this browser.');
    }

    const minSide = Math.min(img.naturalWidth || targetSize, img.naturalHeight || targetSize);
    const sx = Math.max(0, ((img.naturalWidth || minSide) - minSide) / 2);
    const sy = Math.max(0, ((img.naturalHeight || minSide) - minSide) / 2);

    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);
    return canvas.toDataURL('image/webp', 0.88);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  authSession,
  permissionMatrix,
  passwordRequests,
  onUpdateProfile,
  onRefreshAuthSession,
  onRefreshPasswordRequests,
  onNavigateTab,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const effectiveRole =
    currentUser.headerSubtitle || currentUser.roleTitle || authSession.role || 'Auditor';
  const isAdmin = isAdminAuditRole(authSession.role) || isAdminAuditRole(effectiveRole, currentUser.isPrivileged);

  // Profile fields state
  const [displayName, setDisplayName] = useState(currentUser.name || authSession.fullName);
  const [phone, setPhone] = useState(currentUser.phone || '');
  const [scope, setScope] = useState(currentUser.scope || currentUser.department || 'Internal Audit');
  const [bio, setBio] = useState(currentUser.bio || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Password change request state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwReason, setPwReason] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [submittingPw, setSubmittingPw] = useState(false);
  const [pwNotice, setPwNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Admin review state
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [adminNotesById, setAdminNotesById] = useState<Record<string, string>>({});
  const [adminNotice, setAdminNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  React.useEffect(() => {
    setDisplayName(currentUser.name || authSession.fullName);
    setPhone(currentUser.phone || '');
    setScope(currentUser.scope || currentUser.department || 'Internal Audit');
    setBio(currentUser.bio || '');
  }, [currentUser.id, currentUser.name, currentUser.phone, currentUser.scope, currentUser.department, currentUser.bio, authSession.fullName]);

  const userInitials = (displayName || authSession.fullName || 'AU')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'AU';

  const myRequests = passwordRequests.filter(
    (req) =>
      req.userId === authSession.userId ||
      req.userId === currentUser.id ||
      (req.email &&
        (currentUser.email || authSession.email) &&
        req.email.toLowerCase() === (currentUser.email || authSession.email || '').toLowerCase())
  );
  const myPendingRequest = myRequests.find((req) => req.status === 'Pending');
  const pendingAdminQueue = passwordRequests.filter((req) => req.status === 'Pending');

  const handleAvatarSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setProfileNotice(null);
    setUploadingAvatar(true);
    try {
      const dataUrl = await processAvatarFile(file);
      onUpdateProfile({
        ...currentUser,
        avatarUrl: dataUrl,
        accountModifiedAt: new Date().toISOString(),
      });
      setProfileNotice({ type: 'success', text: 'Profile picture updated and saved.' });
    } catch (err) {
      setProfileNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process image.',
      });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = () => {
    setProfileNotice(null);
    onUpdateProfile({
      ...currentUser,
      avatarUrl: undefined,
      accountModifiedAt: new Date().toISOString(),
    });
    setProfileNotice({ type: 'success', text: 'Profile picture removed.' });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileNotice(null);
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setProfileNotice({ type: 'error', text: 'Display name is required.' });
      return;
    }

    setSavingProfile(true);
    try {
      const updatedUser: UserProfile = {
        ...currentUser,
        name: trimmedName,
        fullLabel: `${trimmedName} – ${effectiveRole}`,
        phone: phone.trim() || undefined,
        scope: scope.trim() || undefined,
        bio: bio.trim() || undefined,
        accountModifiedAt: new Date().toISOString(),
      };
      onUpdateProfile(updatedUser);

      const sysRes = await updateOwnSystemUserProfile(authSession, { fullName: trimmedName });
      const refreshedSession = loadSession();
      if (refreshedSession) {
        onRefreshAuthSession(refreshedSession);
      }
      if (!sysRes.success) {
        setProfileNotice({
          type: 'success',
          text: `Profile details updated locally (${sysRes.error}).`,
        });
      } else {
        setProfileNotice({
          type: 'success',
          text: 'Your unified profile details have been saved.',
        });
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSubmitPasswordRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwNotice(null);
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPwNotice({ type: 'error', text: 'Complete current password, new password, and confirmation.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwNotice({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }

    setSubmittingPw(true);
    try {
      const res = await submitPasswordChangeRequest(
        authSession,
        currentPassword,
        newPassword,
        pwReason
      );
      if (!res.success) {
        setPwNotice({ type: 'error', text: res.error || 'Could not submit password change request.' });
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwReason('');
      await onRefreshPasswordRequests();
      setPwNotice({
        type: 'success',
        text: 'Password change request submitted. It will take effect once approved by a System Administrator.',
      });
    } finally {
      setSubmittingPw(false);
    }
  };

  const handleAdminDecision = async (requestId: string, approve: boolean) => {
    setAdminNotice(null);
    setReviewingId(requestId);
    try {
      const note = adminNotesById[requestId] || '';
      const result = approve
        ? await approvePasswordChangeRequest(authSession, requestId, note)
        : await rejectPasswordChangeRequest(authSession, requestId, note);
      if (!result.success) {
        setAdminNotice({ type: 'error', text: result.error || 'Decision failed.' });
        return;
      }
      await onRefreshPasswordRequests();
      setAdminNotice({
        type: 'success',
        text: approve
          ? 'Password change request approved and applied to the user account.'
          : 'Password change request rejected. Existing password remains unchanged.',
      });
    } finally {
      setReviewingId(null);
    }
  };

  const pwScore = scorePasswordStrength(newPassword);
  const pwValidation = validatePasswordStrength(newPassword, isAdmin);

  return (
    <div className="space-y-5">
      {/* Top Hero Card: Avatar + Identity Summary */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="relative group shrink-0">
              {currentUser.avatarUrl ? (
                <img
                  src={currentUser.avatarUrl}
                  alt={displayName}
                  className="w-20 h-20 rounded-2xl object-cover border-2 border-[#492785]/25 dark:border-purple-300/30 shadow-sm"
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-[#6B3AC2] to-[#492785] flex items-center justify-center text-white text-2xl font-bold shadow-sm select-none">
                  {userInitials}
                </div>
              )}
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileInputRef.current?.click()}
                title="Upload profile picture (PNG, JPG, or WebP)"
                aria-label="Upload profile picture"
                className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-full bg-[#492785] hover:bg-[#3b1f6b] text-white border-2 border-white dark:border-[#1B1330] flex items-center justify-center shadow-sm cursor-pointer disabled:opacity-60"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleAvatarSelected}
                className="hidden"
              />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[20px] font-bold text-slate-900 dark:text-purple-50 tracking-tight truncate">
                  {currentUser.name || authSession.fullName}
                </h2>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-200 text-[11px] font-semibold">
                  <Shield className="w-3 h-3" />
                  {effectiveRole}
                </span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                    (currentUser.accountStatus ?? 'Active') === 'Active'
                      ? 'bg-[#DCEFE2] text-[#1E6339] dark:bg-emerald-500/20 dark:text-emerald-200'
                      : 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-purple-200'
                  }`}
                >
                  {currentUser.accountStatus ?? 'Active'}
                </span>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-purple-200/80">
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-400 dark:text-purple-300/60" />
                  {currentUser.email || authSession.email || `${authSession.username}@citysavings.com.ph`}
                </span>
                {currentUser.employeeNumber && (
                  <span className="font-mono-tabular text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-purple-200">
                    {currentUser.employeeNumber}
                  </span>
                )}
                {currentUser.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-slate-400 dark:text-purple-300/60" />
                    {currentUser.phone}
                  </span>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-md bg-white/85 dark:bg-white/10 hover:bg-purple-50 dark:hover:bg-white/15 border border-slate-300/90 dark:border-purple-300/25 text-xs font-semibold text-slate-800 dark:text-purple-100 cursor-pointer disabled:opacity-60"
                >
                  {uploadingAvatar ? 'Processing photo…' : currentUser.avatarUrl ? 'Change photo' : 'Upload photo'}
                </button>
                {currentUser.avatarUrl && (
                  <button
                    type="button"
                    onClick={handleRemoveAvatar}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-200 dark:border-rose-400/30 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                )}
                <span className="text-[11px] text-slate-500 dark:text-purple-300/70">
                  PNG, JPG or WebP · resized to 256×256
                </span>
              </div>
            </div>
          </div>

          <div className="text-xs text-slate-600 dark:text-purple-200/80 sm:text-right space-y-1 shrink-0">
            <div>
              Username: <span className="font-mono-tabular font-semibold text-slate-900 dark:text-purple-50">{authSession.username}</span>
            </div>
            <div>
              Last login:{' '}
              <span className="font-mono-tabular">
                {currentUser.lastLoginDate ? formatAuditDate(currentUser.lastLoginDate) : 'Current session'}
              </span>
            </div>
            <div>
              Last updated:{' '}
              <span className="font-mono-tabular">
                {currentUser.accountModifiedAt ? formatAuditDate(currentUser.accountModifiedAt) : '—'}
              </span>
            </div>
          </div>
        </div>

        {profileNotice && (
          <div
            role="status"
            className={`mt-4 px-3.5 py-2.5 rounded-lg border text-xs font-medium flex items-center gap-2 ${
              profileNotice.type === 'success'
                ? 'bg-emerald-50/90 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-400/30 text-emerald-900 dark:text-emerald-100'
                : 'bg-rose-50/90 dark:bg-rose-500/15 border-rose-200 dark:border-rose-400/30 text-rose-900 dark:text-rose-100'
            }`}
          >
            {profileNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{profileNotice.text}</span>
          </div>
        )}
      </div>

      {/* Main 2-Column Workspace: Unified Account Details + Password Change Request */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Left: Personal Info & Unified Profile */}
        <form
          onSubmit={handleSaveProfile}
          className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-4"
        >
          <div>
            <h3 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Account &amp; Profile Details
            </h3>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
              Your System User login and Audit Profile are unified into one record. Role assignments govern your module access.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Assigned Role <span className="font-normal text-slate-400">(Admin managed)</span>
              </label>
              <div className="px-3 py-2 bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200 dark:border-purple-300/15 rounded-md text-xs font-semibold text-slate-700 dark:text-purple-200 flex items-center justify-between gap-2">
                <span className="truncate">{effectiveRole}</span>
                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Corporate Email / UPN
              </label>
              <input
                type="text"
                disabled
                value={currentUser.email || authSession.email || `${authSession.username}@citysavings.com.ph`}
                className="w-full px-3 py-2 bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200 dark:border-purple-300/15 rounded-md text-xs text-slate-600 dark:text-purple-300/80"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Contact Number / Local Ext.
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. +63 917 000 0000 · loc. 412"
                className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Department / Operational Scope
              </label>
              <input
                type="text"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                placeholder="e.g. Internal Audit · Information Technology Audits"
                className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Bio / Audit Specialization Notes
              </label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Optional specializations, certifications (CIA, CISA, CPA), or unit focus..."
                className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-500 dark:text-purple-300/75">
              Changes sync to both your active session and user directory.
            </span>
            <button
              type="submit"
              disabled={savingProfile}
              className="px-4 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-60"
            >
              {savingProfile ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </form>

        {/* Right: Password Change Request (Admin Approval Workflow) */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#492785] dark:text-purple-300" />
                <h3 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                  Request Password Change
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Password updates require <strong>System Administrator approval</strong> before your login credential is changed.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/30 text-[11px] font-semibold text-amber-800 dark:text-amber-200 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              Admin approval
            </span>
          </div>

          {myPendingRequest && (
            <div className="p-3 rounded-lg bg-amber-50/90 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/30 text-xs text-amber-900 dark:text-amber-100 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>Pending password change request awaiting System Administrator review</span>
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-200">
                Submitted {formatAuditDate(myPendingRequest.requestedAt)}
                {myPendingRequest.reason ? ` · Reason: "${myPendingRequest.reason}"` : ''}
              </div>
            </div>
          )}

          {pwNotice && (
            <div
              role="status"
              className={`px-3.5 py-2.5 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                pwNotice.type === 'success'
                  ? 'bg-emerald-50/90 dark:bg-emerald-500/15 border-emerald-200 text-emerald-900 dark:text-emerald-100'
                  : 'bg-rose-50/90 dark:bg-rose-500/15 border-rose-200 text-rose-900 dark:text-rose-100'
              }`}
            >
              {pwNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{pwNotice.text}</span>
            </div>
          )}

          <form onSubmit={handleSubmitPasswordRequest} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Current Password *
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={Boolean(myPendingRequest)}
                placeholder="Verify your current password"
                className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785] disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  New Password *
                </label>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={Boolean(myPendingRequest)}
                  placeholder={isAdmin ? 'Min 12 chars + symbol' : 'Min 8 chars + symbol'}
                  className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                  Confirm New Password *
                </label>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={Boolean(myPendingRequest)}
                  placeholder="Re-enter new password"
                  className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785] disabled:opacity-60"
                />
              </div>
            </div>

            {newPassword && (
              <div className="space-y-1">
                <div className="flex gap-1">
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <div
                      key={idx}
                      className={`h-1.5 flex-1 rounded-full ${
                        idx <= pwScore ? PASSWORD_STRENGTH_COLORS[pwScore] : 'bg-slate-200 dark:bg-white/10'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-600 dark:text-purple-200/80">
                    Strength: <strong>{PASSWORD_STRENGTH_LABELS[pwScore]}</strong>
                  </span>
                  <span
                    className={
                      pwValidation.valid
                        ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                        : 'text-rose-700 dark:text-rose-300'
                    }
                  >
                    {pwValidation.valid ? '✓ Meets policy' : pwValidation.violations[0]}
                  </span>
                </div>
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-700 dark:text-purple-200 mb-1">
                Reason for Request <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                type="text"
                value={pwReason}
                onChange={(e) => setPwReason(e.target.value)}
                disabled={Boolean(myPendingRequest)}
                placeholder="e.g. Scheduled quarterly credential rotation"
                className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785] disabled:opacity-60"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-purple-200/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPasswords}
                  onChange={(e) => setShowPasswords(e.target.checked)}
                  className="accent-[#492785]"
                />
                <span>Show passwords</span>
              </label>

              <button
                type="submit"
                disabled={submittingPw || Boolean(myPendingRequest)}
                className="px-4 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submittingPw ? 'Submitting…' : 'Submit for Admin Approval'}
              </button>
            </div>
          </form>

          {myRequests.length > 0 && (
            <div className="pt-3 border-t border-slate-200/80 dark:border-purple-300/15 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-purple-300/75">
                My Password Request History
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {myRequests.slice(0, 5).map((req) => (
                  <div
                    key={req.id}
                    className="px-3 py-2 rounded-lg bg-white/60 dark:bg-white/[0.04] border border-slate-200/80 dark:border-purple-300/15 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 dark:text-purple-100 truncate">
                        Requested {formatAuditDate(req.requestedAt)}
                        {req.reason ? ` · ${req.reason}` : ''}
                      </div>
                      {req.reviewedBy && (
                        <div className="text-slate-500 dark:text-purple-300/75 truncate">
                          {req.status} by {req.reviewedBy}
                          {req.reviewNote ? ` — ${req.reviewNote}` : ''}
                        </div>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10.5px] font-semibold shrink-0 ${
                        req.status === 'Approved'
                          ? 'bg-[#DCEFE2] text-[#1E6339]'
                          : req.status === 'Rejected'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'
                            : 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200'
                      }`}
                    >
                      {req.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* System Administrator Pending Password Change Approvals Queue */}
      {isAdmin && (
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                Admin Queue: Pending Password Change Requests ({pendingAdminQueue.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                Review and approve user password change requests submitted from Profile. You can also manage all accounts in Access Control.
              </p>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('access')}
                className="px-3 py-1.5 rounded-md bg-white/85 dark:bg-white/10 hover:bg-purple-50 dark:hover:bg-white/15 border border-slate-300/90 dark:border-purple-300/25 text-xs font-semibold text-[#492785] dark:text-purple-200 cursor-pointer"
              >
                Open Access Control →
              </button>
            )}
          </div>

          {adminNotice && (
            <div
              role="status"
              className={`px-3.5 py-2.5 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                adminNotice.type === 'success'
                  ? 'bg-emerald-50/90 dark:bg-emerald-500/15 border-emerald-200 text-emerald-900 dark:text-emerald-100'
                  : 'bg-rose-50/90 dark:bg-rose-500/15 border-rose-200 text-rose-900 dark:text-rose-100'
              }`}
            >
              <span>{adminNotice.text}</span>
            </div>
          )}

          {pendingAdminQueue.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-purple-300/75 py-2">
              No pending password change requests at this time.
            </p>
          ) : (
            <div className="divide-y divide-slate-200/75 dark:divide-purple-300/10">
              {pendingAdminQueue.map((req) => (
                <div
                  key={req.id}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="font-bold text-slate-900 dark:text-purple-50">
                      {req.fullName}{' '}
                      <span className="font-normal text-slate-500 dark:text-purple-300/75">
                        ({req.email || req.username}) · {req.role}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-purple-300/75">
                      Requested {formatAuditDate(req.requestedAt)}
                      {req.reason ? ` · Reason: ${req.reason}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <input
                      type="text"
                      value={adminNotesById[req.id] || ''}
                      onChange={(e) =>
                        setAdminNotesById((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      placeholder="Optional note..."
                      className="px-2.5 py-1.5 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/25 rounded text-[11px] w-full sm:w-48"
                    />
                    <button
                      type="button"
                      disabled={reviewingId === req.id}
                      onClick={() => handleAdminDecision(req.id, true)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      disabled={reviewingId === req.id}
                      onClick={() => handleAdminDecision(req.id, false)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-rose-300 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Role Permissions Matrix Breakdown for Current User */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 shadow-2xs p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[16px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Your Active Role Permissions ({effectiveRole})
            </h3>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
              Access rights are enforced directly from the Role Permission Matrix configured by System Administrators.
            </p>
          </div>
          {isAdmin && onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('access')}
              className="text-xs font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
            >
              Configure Role Matrix →
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {permissionMatrix.map((row) => {
            const val = resolveRolePermissionValue(row, effectiveRole);
            const granted = Boolean(val && val.trim() !== '' && val.trim() !== '—');
            return (
              <div
                key={row.capability}
                className="px-3.5 py-2.5 rounded-lg bg-white/60 dark:bg-white/[0.04] border border-slate-200/80 dark:border-purple-300/15 flex items-center justify-between gap-3"
              >
                <span className="font-medium text-slate-800 dark:text-purple-100">
                  {row.capability}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold shrink-0 ${
                    granted
                      ? 'bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-200'
                      : 'bg-slate-100 dark:bg-white/[0.06] text-slate-400 dark:text-purple-300/45'
                  }`}
                >
                  {granted ? val : 'Restricted'}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// Re-export type hint cleanly if needed by consumers
export type { AppRoleDefinition };
