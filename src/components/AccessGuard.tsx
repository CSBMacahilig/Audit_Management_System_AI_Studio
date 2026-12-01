import React from 'react';
import { MainTabId, UserProfile } from '../data/auditData';
import { getRoleAuthorityInfo } from '../utils/rbac';
import { ShieldAlert, ArrowLeft, Users } from 'lucide-react';

interface AccessGuardProps {
  tabName: string;
  tabId: MainTabId;
  currentUser: UserProfile;
  reason?: string;
  requiredRole?: string;
  onGoToOverview: () => void;
  onSwitchRole?: () => void;
  onBypassSimulation?: () => void;
}

export const AccessGuard: React.FC<AccessGuardProps> = ({
  tabName,
  currentUser,
  reason,
  requiredRole,
  onGoToOverview,
  onSwitchRole,
  onBypassSimulation,
}) => {
  const roleInfo = getRoleAuthorityInfo(currentUser.headerSubtitle || currentUser.roleTitle);

  return (
    <div className="w-full my-8 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-rose-200/90 dark:border-rose-400/25 rounded-2xl shadow-[0_8px_32px_rgba(73,39,133,0.08)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.4)] p-8 max-w-2xl mx-auto text-center">
      <div className="w-14 h-14 mx-auto rounded-full bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/30 flex items-center justify-center text-rose-600 dark:text-rose-300 mb-4">
        <ShieldAlert className="w-7 h-7" />
      </div>

      <span className="inline-block px-3 py-1 bg-rose-100/80 dark:bg-rose-500/20 text-rose-800 dark:text-rose-200 text-[11px] font-semibold rounded-full border border-rose-200 dark:border-rose-400/25">
        Access restricted
      </span>

      <h2 className="text-xl font-bold text-slate-900 dark:text-purple-50 mt-3">
        Access to &ldquo;{tabName}&rdquo; is restricted
      </h2>

      <p className="text-sm text-slate-600 dark:text-purple-200/80 mt-2 max-w-lg mx-auto">
        {reason || 'Your assigned user role does not possess the required privilege level to access this internal audit module.'}
      </p>

      <div className="my-6 p-4 bg-white/60 dark:bg-white/[0.04] border border-slate-200/80 dark:border-purple-300/15 rounded-xl text-left max-w-md mx-auto space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-500 dark:text-purple-300/75 font-medium">Active profile:</span>
          <span className="font-bold text-slate-900 dark:text-purple-50">{currentUser.name}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500 dark:text-purple-300/75 font-medium">Assigned role:</span>
          <span className={`px-2 py-0.5 rounded font-semibold text-[11px] ${roleInfo.bg} ${roleInfo.text} border ${roleInfo.border}`}>
            {roleInfo.shortRole}
          </span>
        </div>
        {requiredRole && (
          <div className="flex items-center justify-between pt-1 border-t border-slate-200/80 dark:border-purple-300/15">
            <span className="text-slate-500 dark:text-purple-300/75 font-medium">Required authority:</span>
            <span className="font-semibold text-slate-800 dark:text-purple-100">{requiredRole}</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onGoToOverview}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-[#5B32A3] to-[#492785] hover:from-[#693BB8] hover:to-[#562E9B] text-white text-xs font-semibold rounded-xl shadow-sm transition-all cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Return to Overview
        </button>

        {onSwitchRole && (
          <button
            type="button"
            onClick={onSwitchRole}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white/80 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-xl border border-slate-300 dark:border-purple-300/20 shadow-2xs transition-colors cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-[#492785] dark:text-purple-300" />
            Switch Audit Role
          </button>
        )}

        {onBypassSimulation && (
          <button
            type="button"
            onClick={onBypassSimulation}
            className="px-3.5 py-2 bg-amber-50/90 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-amber-800 dark:text-amber-200 border border-amber-300/80 dark:border-amber-400/30 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
          >
            Switch to Unrestricted Mode
          </button>
        )}
      </div>
    </div>
  );
};
