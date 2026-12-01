import React, { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { login, changeOwnPassword, isSystemAdminRole, AuthSession } from '../utils/authStore';
import { applyTheme, getSavedTheme, ThemeMode } from '../utils/theme';

// ─────────────────────────────────────────────────────────────────────────────
// LoginPage (Supabase System User Sign-In)
// ─────────────────────────────────────────────────────────────────────────────

interface LoginPageProps {
  onLoginSuccess: (session: AuthSession) => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  onLoginSuccess,
  theme: controlledTheme,
  onToggleTheme,
}) => {
  const [localTheme, setLocalTheme] = useState<ThemeMode>(() => getSavedTheme());
  const theme = controlledTheme ?? localTheme;
  const handleToggleTheme = () => {
    if (onToggleTheme) {
      onToggleTheme();
    } else {
      const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      setLocalTheme(next);
    }
  };

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLocked(false);

    if (!username.trim() || !password) {
      setError('Please enter your user ID and password.');
      return;
    }

    setLoading(true);
    const result = await login(username.trim(), password);
    setLoading(false);

    if (result.success && result.session) {
      onLoginSuccess(result.session);
    } else {
      setLocked(Boolean(result.locked));
      setError(result.error ?? 'Login failed. Invalid user ID or password.');
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden flex items-center justify-center p-4">
      {/* Ambient purple gradient orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -left-20 w-96 h-96 rounded-full bg-purple-500/25 dark:bg-purple-600/30 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -right-20 w-[28rem] h-[28rem] rounded-full bg-fuchsia-400/20 dark:bg-violet-500/25 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/3 right-1/4 w-64 h-64 rounded-full bg-amber-300/15 dark:bg-indigo-500/20 blur-3xl"
      />

      {/* Top-right Dark / Light Toggle */}
      <div className="absolute top-5 right-5 z-20">
        <button
          type="button"
          onClick={handleToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/75 dark:bg-[#1E1535]/80 hover:bg-white dark:hover:bg-[#2A1E48] text-slate-700 dark:text-purple-100 border border-white/80 dark:border-purple-300/20 backdrop-blur-xl text-xs font-semibold shadow-sm transition-colors cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-300" />
              <span>Light mode</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-[#492785]" />
              <span>Dark mode</span>
            </>
          )}
        </button>
      </div>

      <div className="relative z-10 w-full max-w-md">
        {/* Brand header */}
        <div className="flex flex-col items-center mb-7">
          <div className="bg-white/85 dark:bg-white/95 backdrop-blur-xl rounded-xl px-5 py-3.5 shadow-[0_8px_24px_rgba(73,39,133,0.12)] border border-white/80 flex items-center mb-5">
            <div className="relative flex items-baseline tracking-tight leading-none pt-1">
              <span className="text-[#F37021] font-serif font-bold text-[26px]">City</span>
              <div className="relative inline-flex flex-col ml-0.5">
                <span className="text-[6.5px] font-bold tracking-wider uppercase text-[#512B81] -mb-1">
                  a UNIONBANK subsidiary
                </span>
                <span className="text-[#512B81] font-serif font-bold text-[26px]">Savings</span>
              </div>
            </div>
          </div>
          <h1 className="text-[22px] font-bold text-slate-900 dark:text-purple-50 tracking-tight text-center">
            Audit Management System
          </h1>
          <p className="text-sm text-slate-600 dark:text-purple-200/80 mt-1 text-center">
            Internal Audit Division Workspace
          </p>
        </div>

        {/* Frosted glass login card */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-2xl rounded-2xl shadow-[0_20px_50px_rgba(73,39,133,0.14)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.5)] border border-white/80 dark:border-purple-300/20 p-7 sm:p-8">
          <h2 className="text-[17px] font-bold text-slate-900 dark:text-purple-50 mb-1">Sign in to your account</h2>
          <p className="text-xs text-slate-600 dark:text-purple-200/75 mb-6 leading-relaxed">
            Enter your username, corporate email, or employee number to continue.
          </p>

          {error && (
            <div
              className={`mb-4 flex items-start gap-2.5 px-4 py-3 rounded-lg text-sm border backdrop-blur-md ${
                locked
                  ? 'bg-red-50/90 dark:bg-rose-950/60 border-red-200 dark:border-rose-400/30 text-red-900 dark:text-rose-200'
                  : 'bg-amber-50/90 dark:bg-amber-950/60 border-amber-200 dark:border-amber-400/30 text-amber-800 dark:text-amber-200'
              }`}
            >
              <svg className="w-4 h-4 mt-0.5 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                <path
                  fillRule="evenodd"
                  d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm-1-8a1 1 0 0 0-1 1v3a1 1 0 0 0 2 0V6a1 1 0 0 0-1-1z"
                  clipRule="evenodd"
                />
              </svg>
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100 mb-1.5" htmlFor="login-username">
                User ID or Email
              </label>
              <input
                id="login-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError('');
                }}
                placeholder="e.g. christian.macahilig or email"
                className="w-full px-3.5 py-2.5 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/20 rounded-xl text-sm text-slate-900 dark:text-purple-50 placeholder:text-slate-400 dark:placeholder:text-purple-300/45 focus:outline-none focus:border-[#5D33A6] focus:ring-2 focus:ring-[#7C3AED]/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100 mb-1.5" htmlFor="login-password">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Enter your password"
                  className="w-full px-3.5 py-2.5 pr-16 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/20 rounded-xl text-sm text-slate-900 dark:text-purple-50 placeholder:text-slate-400 dark:placeholder:text-purple-300/45 focus:outline-none focus:border-[#5D33A6] focus:ring-2 focus:ring-[#7C3AED]/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-500 dark:text-purple-300 hover:text-slate-800 dark:hover:text-white px-1.5 py-0.5 cursor-pointer"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-gradient-to-r from-[#5B32A3] to-[#492785] hover:from-[#693BB8] hover:to-[#562E9B] disabled:from-slate-300 disabled:to-slate-300 dark:disabled:from-purple-950 dark:disabled:to-purple-950 text-white text-sm font-semibold rounded-xl transition-all cursor-pointer disabled:cursor-not-allowed shadow-[0_6px_20px_rgba(73,39,133,0.28)]"
            >
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="mt-6 text-center text-[11px] text-slate-500 dark:text-purple-300/65">
            Accounts lock automatically after 3 consecutive failed sign-in attempts.
          </p>
        </div>

        {/* Security notice */}
        <p className="mt-4 text-center text-[11px] text-slate-500 dark:text-purple-300/70">
          CitySavings Internal Audit · 8-hour secure session
        </p>
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// ForcePasswordChange
// ─────────────────────────────────────────────────────────────────────────────

interface ForcePasswordChangeProps {
  session: AuthSession;
  onChanged: (updatedSession: AuthSession) => void;
  onLogout: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

export const ForcePasswordChange: React.FC<ForcePasswordChangeProps> = ({
  session,
  onChanged,
  onLogout,
  theme: controlledTheme,
  onToggleTheme,
}) => {
  const [localTheme, setLocalTheme] = useState<ThemeMode>(() => getSavedTheme());
  const theme = controlledTheme ?? localTheme;
  const handleToggleTheme = () => {
    if (onToggleTheme) {
      onToggleTheme();
    } else {
      const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      setLocalTheme(next);
    }
  };

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError('All password fields are required.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setLoading(true);
    const result = await changeOwnPassword(session, currentPassword, newPassword);
    setLoading(false);

    if (result.success) {
      onChanged({ ...session, requiresPasswordChange: false });
    } else {
      setError(result.error ?? 'Failed to update password.');
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-20 w-96 h-96 rounded-full bg-purple-500/25 dark:bg-purple-600/30 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-20 w-96 h-96 rounded-full bg-violet-400/20 dark:bg-indigo-500/25 blur-3xl"
      />

      <div className="absolute top-5 right-5 z-20">
        <button
          type="button"
          onClick={handleToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/75 dark:bg-[#1E1535]/80 hover:bg-white dark:hover:bg-[#2A1E48] text-slate-700 dark:text-purple-100 border border-white/80 dark:border-purple-300/20 backdrop-blur-xl text-xs font-semibold shadow-sm transition-colors cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-300" />
              <span>Light mode</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-[#492785]" />
              <span>Dark mode</span>
            </>
          )}
        </button>
      </div>

      <div className="relative z-10 w-full max-w-md bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-2xl rounded-2xl shadow-[0_20px_50px_rgba(73,39,133,0.14)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.5)] border border-white/80 dark:border-purple-300/20 p-8">
        <div className="text-xs font-semibold text-[#492785] dark:text-purple-300 mb-1">
          First login security check
        </div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-purple-50">Update your password</h2>
        <p className="text-xs text-slate-600 dark:text-purple-200/80 mt-1 mb-5 leading-relaxed">
          Signed in as <strong>{session.fullName}</strong> (@{session.username}). Please replace your temporary password before continuing.
        </p>

        {error && (
          <div className="mb-4 px-3.5 py-2.5 bg-red-50/90 dark:bg-rose-950/60 border border-red-200 dark:border-rose-400/30 rounded-lg text-xs text-red-800 dark:text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100 mb-1">Current password</label>
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/20 rounded-xl text-sm text-slate-900 dark:text-purple-50"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100 mb-1">New password</label>
            <input
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/20 rounded-xl text-sm text-slate-900 dark:text-purple-50"
            />
            <p className="text-[11px] text-slate-500 dark:text-purple-300/65 mt-1">
              Minimum {isSystemAdminRole(session.role) ? 12 : 8} characters with uppercase, lowercase, number, and symbol.
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100 mb-1">Confirm new password</label>
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 bg-white/85 dark:bg-[#24193E]/85 border border-slate-300/90 dark:border-purple-300/20 rounded-xl text-sm text-slate-900 dark:text-purple-50"
            />
          </div>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 px-4 bg-gradient-to-r from-[#5B32A3] to-[#492785] hover:from-[#693BB8] hover:to-[#562E9B] disabled:from-slate-300 disabled:to-slate-300 text-white text-xs font-semibold rounded-xl cursor-pointer shadow-sm"
            >
              {loading ? 'Updating…' : 'Update password'}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="py-2.5 px-4 bg-white/80 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 text-slate-700 dark:text-purple-100 border border-slate-300 dark:border-purple-300/20 text-xs font-semibold rounded-xl cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
