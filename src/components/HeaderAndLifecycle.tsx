import React from 'react';
import {
  LIFECYCLE_STAGES,
  EngagementSubTabId,
  LifecycleStageId,
  MainTabId,
  UserProfile,
  AuditEngagement,
} from '../data/auditData';
import {
  AlertCircle,
  BookOpen,
  Building2,
  CalendarClock,
  CalendarRange,
  ChevronDown,
  ClipboardCheck,
  Database,
  Eye,
  Inbox,
  LayoutDashboard,
  ListChecks,
  Lock,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Upload,
  UserCircle2,
  X,
} from 'lucide-react';
import { AuthSession, isSystemAdminRole } from '../utils/authStore';
import { ThemeMode } from '../utils/theme';
import {
  canAccessTab,
  RolePermissionMatrixRow,
} from '../utils/rbac';

interface HeaderAndLifecycleProps {
  activeTab: MainTabId;
  onSelectTab: (tab: MainTabId) => void;
  activeLifecycleStage: LifecycleStageId;
  activeSubTab: EngagementSubTabId;
  maxCompletedStage: number;
  onSelectLifecycleStage: (stageId: LifecycleStageId) => void;
  currentUser: UserProfile;
  permissionMatrix: RolePermissionMatrixRow[];
  accessActive: boolean;
  accessMode: 'off' | 'enforced';
  onChangeAccessMode: (mode: 'off' | 'enforced') => void;
  selectedEngagement: AuditEngagement | null;
  onAdvanceEngagementStage?: (stageId: LifecycleStageId) => void;
  authSession?: AuthSession | null;
  onLogout?: () => void;
  onOpenAdminPanel?: () => void;
  onResetSystemForUAT?: () => Promise<void> | void;
  pageTitle?: string;
  pageSubtitle?: string;
  canBulkImport?: boolean;
  onOpenBulkImport?: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  pendingPasswordRequestCount?: number;
  children?: React.ReactNode;
}

interface NavItem {
  id: MainTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const WORKSPACE_TABS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'universe', label: 'Audit universe', icon: Building2 },
  { id: 'annual-plan', label: 'Annual plan', icon: CalendarRange },
  { id: 'timeline', label: 'Timeline', icon: CalendarClock },
  { id: 'fieldwork', label: 'Fieldwork', icon: ClipboardCheck },
  { id: 'my-audits', label: 'My audits', icon: Inbox },
  { id: 'issues', label: 'Issues', icon: AlertCircle },
];

const GUIDE_TABS: NavItem[] = [
  { id: 'readme', label: 'Readme & guide', icon: BookOpen },
];

const ADMIN_TABS: NavItem[] = [
  { id: 'master-data', label: 'Master data', icon: Database },
  { id: 'settings', label: 'Settings', icon: SlidersHorizontal },
  { id: 'setup', label: 'Setup', icon: ListChecks },
  { id: 'access', label: 'Access', icon: ShieldCheck },
];

const PROFILE_TABS: NavItem[] = [
  { id: 'profile', label: 'Profile', icon: UserCircle2 },
];

const ALL_TABS = [...WORKSPACE_TABS, ...GUIDE_TABS, ...ADMIN_TABS, ...PROFILE_TABS];

export const HeaderAndLifecycle: React.FC<HeaderAndLifecycleProps> = ({
  activeTab,
  onSelectTab,
  activeLifecycleStage,
  onSelectLifecycleStage,
  currentUser,
  permissionMatrix,
  accessActive,
  accessMode,
  onChangeAccessMode,
  selectedEngagement,
  authSession,
  onLogout,
  onOpenAdminPanel,
  pageTitle,
  pageSubtitle,
  canBulkImport = false,
  onOpenBulkImport,
  theme = 'light',
  onToggleTheme,
  pendingPasswordRequestCount = 0,
  children,
}) => {
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [showAccessModeMenu, setShowAccessModeMenu] = React.useState(false);
  const [draftAccessMode, setDraftAccessMode] = React.useState(accessMode);
  const accessModeMenuRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (accessModeMenuRef.current && !accessModeMenuRef.current.contains(target)) {
        setShowAccessModeMenu(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowAccessModeMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const isAdminAccount = Boolean(authSession && isSystemAdminRole(authSession.role));
  const currentTabMeta = ALL_TABS.find((t) => t.id === activeTab);

  const getTabAccessState = (tabId: MainTabId) => {
    return canAccessTab(
      currentUser.headerSubtitle || currentUser.roleTitle,
      tabId,
      accessActive,
      permissionMatrix
    );
  };

  const renderSidebarLink = (tab: NavItem, collapsed: boolean) => {
    const Icon = tab.icon;
    const isActive = activeTab === tab.id;
    const accessCheck = getTabAccessState(tab.id);
    const isRestricted = !accessCheck.allowed;

    return (
      <button
        key={tab.id}
        type="button"
        onClick={() => {
          onSelectTab(tab.id);
          setMobileMenuOpen(false);
        }}
        title={isRestricted ? accessCheck.reason : collapsed ? tab.label : undefined}
        className={`w-full flex items-center ${
          collapsed ? 'justify-center px-2' : 'justify-between px-3'
        } py-2.5 rounded-xl text-[13px] transition-all cursor-pointer select-none ${
          isActive
            ? 'bg-white/18 text-white font-semibold shadow-[0_4px_16px_rgba(0,0,0,0.16)] ring-1 ring-white/25 backdrop-blur-md'
            : isRestricted
            ? 'text-purple-200/45 hover:bg-white/5 hover:text-purple-100/75 font-medium'
            : 'text-purple-100/85 hover:bg-white/10 hover:text-white font-medium'
        }`}
      >
        <span className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5'} min-w-0`}>
          {tab.id === 'profile' && currentUser.avatarUrl ? (
            <img
              src={currentUser.avatarUrl}
              alt={currentUser.name}
              className={`w-[18px] h-[18px] rounded-full object-cover shrink-0 ring-1 ${
                isActive ? 'ring-[#F7A81B]' : 'ring-white/40'
              }`}
            />
          ) : (
            <Icon
              className={`w-[18px] h-[18px] shrink-0 ${
                isActive ? 'text-[#F7A81B]' : isRestricted ? 'text-purple-200/45' : 'text-purple-200/85'
              }`}
            />
          )}
          {!collapsed && <span className="truncate">{tab.label}</span>}
        </span>
        {!collapsed && tab.id === 'profile' && isAdminAccount && pendingPasswordRequestCount > 0 ? (
          <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-[#27104A] text-[10px] font-bold font-mono-tabular shrink-0">
            {pendingPasswordRequestCount}
          </span>
        ) : !collapsed && tab.id === 'access' && isAdminAccount && pendingPasswordRequestCount > 0 ? (
          <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-[#27104A] text-[10px] font-bold font-mono-tabular shrink-0">
            {pendingPasswordRequestCount}
          </span>
        ) : (
          !collapsed && isRestricted && <Lock className="w-3.5 h-3.5 text-purple-200/50 shrink-0" />
        )}
      </button>
    );
  };

  const sidebarContent = (collapsed: boolean, isMobile = false) => (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#3A1A6E]/95 via-[#492785]/92 to-[#27104A]/95 dark:from-[#160D2A]/90 dark:via-[#1F123A]/90 dark:to-[#110820]/95 backdrop-blur-2xl text-white border-r border-white/20 dark:border-purple-300/15 shadow-[4px_0_28px_rgba(43,18,82,0.16)] dark:shadow-[4px_0_32px_rgba(0,0,0,0.45)]">
      {/* Brand Lockup */}
      <div className={`h-16 px-4 border-b border-white/15 dark:border-purple-300/10 flex items-center ${collapsed ? 'justify-center' : 'justify-between'} shrink-0`}>
        {!collapsed ? (
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="bg-white/95 rounded-lg px-2 py-1 shadow-xs shrink-0 flex items-baseline leading-none">
              <span className="text-[#F37021] font-serif font-bold text-[15px]">City</span>
              <span className="text-[#512B81] font-serif font-bold text-[15px]">Savings</span>
            </div>
            <div className="min-w-0 leading-tight">
              <div className="text-[11px] font-semibold text-purple-50 truncate">
                Audit Management
              </div>
              <div className="text-[10px] text-purple-200/70 truncate">
                Internal Audit
              </div>
            </div>
          </div>
        ) : (
          <div
            title="CitySavings Audit Management"
            className="w-8 h-8 rounded-lg bg-white/95 text-[#492785] flex items-center justify-center font-serif font-bold text-sm shrink-0 shadow-xs"
          >
            C
          </div>
        )}

        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-lg text-purple-200 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : !collapsed ? (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
            className="p-1.5 rounded-lg text-purple-200/75 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      {/* Navigation Links */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        <div>
          {!collapsed && (
            <div className="px-3 mb-1.5 text-[11px] font-semibold text-purple-200/65">
              Workspace
            </div>
          )}
          <nav aria-label="Workspace navigation" className="space-y-1">
            {WORKSPACE_TABS.map((tab) => renderSidebarLink(tab, collapsed))}
          </nav>
        </div>

        <div className="pt-3 border-t border-white/12 dark:border-purple-300/10">
          {!collapsed && (
            <div className="px-3 mb-1.5 text-[11px] font-semibold text-purple-200/65">
              Guide
            </div>
          )}
          <nav aria-label="Guide navigation" className="space-y-1">
            {GUIDE_TABS.map((tab) => renderSidebarLink(tab, collapsed))}
          </nav>
        </div>

        <div className="pt-3 border-t border-white/12 dark:border-purple-300/10">
          {!collapsed && (
            <div className="px-3 mb-1.5 text-[11px] font-semibold text-purple-200/65">
              Administration
            </div>
          )}
          <nav aria-label="Administration navigation" className="space-y-1">
            {ADMIN_TABS.map((tab) => renderSidebarLink(tab, collapsed))}
          </nav>
        </div>

        <div className="pt-3 border-t border-white/12 dark:border-purple-300/10">
          {!collapsed && (
            <div className="px-3 mb-1.5 text-[11px] font-semibold text-purple-200/65">
              Account
            </div>
          )}
          <nav aria-label="Account navigation" className="space-y-1">
            {PROFILE_TABS.map((tab) => renderSidebarLink(tab, collapsed))}
          </nav>
        </div>
      </div>

      {/* Sidebar Footer */}
      <div className="p-3 border-t border-white/12 dark:border-purple-300/10 shrink-0">
        {collapsed ? (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            title="Expand sidebar"
            aria-label="Expand sidebar"
            className="w-full py-2 flex items-center justify-center rounded-xl text-purple-200/80 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        ) : selectedEngagement ? (
          <button
            type="button"
            onClick={() => {
              onSelectTab('fieldwork');
              setMobileMenuOpen(false);
            }}
            className="w-full text-left px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 backdrop-blur-md transition-colors cursor-pointer"
          >
            <div className="text-[11px] font-medium text-purple-200/75">Active engagement</div>
            <div className="text-xs font-bold text-[#F7A81B] truncate mt-0.5 font-mono-tabular">
              {selectedEngagement.ref}
            </div>
            <div className="text-[11px] text-purple-100/90 truncate">
              {selectedEngagement.title}
            </div>
          </button>
        ) : (
          <div className="px-3 py-2.5 rounded-xl bg-white/10 border border-white/15 backdrop-blur-md">
            <div className="text-[11px] font-medium text-purple-200/75">Internal Audit Division</div>
            <div className="text-xs font-semibold text-white mt-0.5 truncate">
              Stage {String(activeLifecycleStage).padStart(2, '0')} · {LIFECYCLE_STAGES.find((s) => s.id === activeLifecycleStage)?.title}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen text-slate-900 dark:text-purple-50 flex relative">
      {/* Desktop Fixed Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[252px]'
        }`}
      >
        <div
          className={`fixed top-0 left-0 bottom-0 z-30 transition-[width] duration-200 ${
            sidebarCollapsed ? 'w-[72px]' : 'w-[252px]'
          }`}
        >
          {sidebarContent(sidebarCollapsed, false)}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-[264px] max-w-[85vw] h-full z-10 shadow-2xl">
            {sidebarContent(false, true)}
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Frosted Glass Sticky Top Utility Bar */}
        <header className="sticky top-0 z-40 h-16 bg-white/65 dark:bg-[#160F28]/75 backdrop-blur-xl border-b border-white/75 dark:border-purple-300/15 shadow-[0_2px_16px_rgba(73,39,133,0.06)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.35)] px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-700 dark:text-purple-100 hover:bg-white/70 dark:hover:bg-white/10 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-purple-200/75 min-w-0">
              <span className="hidden sm:inline font-medium whitespace-nowrap">
                Audit Management
              </span>
              <span className="hidden sm:inline text-slate-400 dark:text-purple-300/40">/</span>
              <span className="font-semibold text-slate-900 dark:text-purple-50 text-[13px] truncate">
                {currentTabMeta?.label || pageTitle || 'Workspace'}
              </span>
              {activeTab === 'fieldwork' && selectedEngagement && (
                <>
                  <span className="text-slate-400 dark:text-purple-300/40">/</span>
                  <span className="font-mono-tabular font-semibold text-[#492785] dark:text-purple-300 truncate">
                    {selectedEngagement.ref}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canBulkImport && onOpenBulkImport && (
              <button
                type="button"
                onClick={onOpenBulkImport}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/75 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 text-slate-700 dark:text-purple-100 border border-white/80 dark:border-purple-300/20 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap backdrop-blur-md shadow-2xs"
              >
                <Upload className="w-3.5 h-3.5 text-[#492785] dark:text-purple-300" />
                <span>Bulk import CSV</span>
              </button>
            )}

            {/* Dark / Light Mode Toggle */}
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white/75 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 text-slate-700 dark:text-purple-100 border border-white/80 dark:border-purple-300/20 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap backdrop-blur-md shadow-2xs"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-300" />
                    <span className="hidden sm:inline">Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-[#492785]" />
                    <span className="hidden sm:inline">Dark</span>
                  </>
                )}
              </button>
            )}

            {isAdminAccount && (
              <div ref={accessModeMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setDraftAccessMode(accessMode);
                    setShowAccessModeMenu((prev) => !prev);
                  }}
                  aria-expanded={showAccessModeMenu}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/75 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-xl border border-white/80 dark:border-purple-300/20 transition-colors cursor-pointer whitespace-nowrap backdrop-blur-md shadow-2xs"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#492785] dark:text-purple-300" />
                  <span>
                    Access: {accessMode === 'enforced' ? 'Enforced' : 'Off'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-purple-300/60" />
                </button>

                {showAccessModeMenu && (
                  <div className="absolute right-0 mt-2 w-[320px] bg-white/95 dark:bg-[#1C1433]/95 backdrop-blur-2xl rounded-2xl shadow-2xl border border-[#DDD3F2] dark:border-purple-300/20 p-4 z-50">
                    <div className="pb-2.5 border-b border-slate-200/80 dark:border-purple-300/15 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-purple-50">Access control mode</div>
                        <div className="text-[11px] text-slate-500 dark:text-purple-300/75">Choose how role permissions behave</div>
                      </div>
                      {onOpenAdminPanel && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowAccessModeMenu(false);
                            onOpenAdminPanel();
                          }}
                          className="text-[11px] font-semibold text-[#492785] dark:text-purple-300 hover:underline cursor-pointer"
                        >
                          Manage users →
                        </button>
                      )}
                    </div>

                    <div className="space-y-2.5 py-3">
                      {([
                        {
                          value: 'enforced',
                          label: 'Enforced (recommended)',
                          description: 'Each user only sees and performs actions allowed for their signed-in role.',
                        },
                        {
                          value: 'off',
                          label: 'Off (unrestricted)',
                          description: 'Disables role restrictions across all tabs during initial setup.',
                        },
                      ] as const).map((option) => (
                        <label
                          key={option.value}
                          className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                            draftAccessMode === option.value
                              ? 'border-[#492785] dark:border-purple-400 bg-purple-50/70 dark:bg-purple-500/15'
                              : 'border-slate-200/80 dark:border-purple-300/15 hover:bg-slate-50/80 dark:hover:bg-white/5'
                          }`}
                        >
                          <input
                            type="radio"
                            name="access-control-mode"
                            value={option.value}
                            checked={draftAccessMode === option.value}
                            onChange={() => setDraftAccessMode(option.value)}
                            className="mt-0.5 h-4 w-4 accent-[#5B32A3]"
                          />
                          <span>
                            <span className="block text-xs font-bold text-slate-900 dark:text-purple-50">{option.label}</span>
                            <span className="block text-[11px] leading-relaxed text-slate-500 dark:text-purple-200/75 mt-0.5">
                              {option.description}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onChangeAccessMode(draftAccessMode);
                        setShowAccessModeMenu(false);
                      }}
                      className="w-full px-3 py-2 bg-gradient-to-r from-[#5B32A3] to-[#492785] hover:from-[#693BB8] hover:to-[#562E9B] text-white text-xs font-semibold rounded-xl cursor-pointer shadow-sm"
                    >
                      Apply mode
                    </button>
                  </div>
                )}
              </div>
            )}

            {authSession && (
              <div className="flex items-center gap-2 pl-2 border-l border-slate-300/70 dark:border-purple-300/20">
                <button
                  type="button"
                  onClick={() => onSelectTab('profile')}
                  title="Open Profile & Password Settings"
                  className="flex items-center gap-2.5 px-2 py-1 rounded-xl hover:bg-purple-50/70 dark:hover:bg-white/10 transition-colors cursor-pointer text-left"
                >
                  {currentUser.avatarUrl ? (
                    <img
                      src={currentUser.avatarUrl}
                      alt={authSession.fullName}
                      className="w-7 h-7 rounded-full object-cover shrink-0 shadow-xs ring-1 ring-[#492785]/25 dark:ring-purple-300/30"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#6B3AC2] to-[#492785] flex items-center justify-center text-white text-xs font-bold select-none shrink-0 shadow-xs">
                      {authSession.fullName.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="hidden md:block leading-tight max-w-[160px] min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-purple-50 truncate">
                      {authSession.fullName}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-purple-300/80 truncate">
                      {authSession.role}
                    </div>
                  </div>
                </button>

                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    title="Sign out"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white/75 dark:bg-white/10 hover:bg-rose-50 dark:hover:bg-rose-500/20 text-slate-700 dark:text-purple-100 hover:text-rose-700 dark:hover:text-rose-200 text-xs font-semibold rounded-xl border border-white/80 dark:border-purple-300/20 hover:border-rose-200 dark:hover:border-rose-400/30 transition-colors cursor-pointer whitespace-nowrap backdrop-blur-md"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Sign out</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-8 py-6 space-y-6">
          {/* Unrestricted Setup Banner — shown ONLY when admin turns access restrictions off */}
          {isAdminAccount && accessMode === 'off' && (
            <div className="relative z-30 px-4 py-2.5 bg-amber-50/85 dark:bg-amber-950/50 border border-amber-200/90 dark:border-amber-400/25 backdrop-blur-xl rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs">
              <div className="flex flex-wrap items-center gap-2 text-amber-950 dark:text-amber-100">
                <Eye className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300 shrink-0" />
                <span>
                  <strong>Access restrictions are off.</strong> All workspace and admin tabs are unlocked for setup.
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onChangeAccessMode('enforced')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-gradient-to-r from-[#5B32A3] to-[#492785] hover:from-[#693BB8] hover:to-[#562E9B] text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap shadow-xs"
                >
                  <Shield className="w-3 h-3" />
                  <span>Enforce permissions</span>
                </button>
              </div>
            </div>
          )}

          {/* Page Title & Slim Glassmorphic Workflow Stepper */}
          <div className="space-y-3.5">
            {pageTitle && (
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-[22px] sm:text-[24px] font-bold text-slate-900 dark:text-purple-50 tracking-tight leading-snug">
                    {pageTitle}
                  </h1>
                  {pageSubtitle && (
                    <p className="text-[13px] text-slate-600 dark:text-purple-200/80 mt-0.5 max-w-2xl">
                      {pageSubtitle}
                    </p>
                  )}
                </div>

                {canBulkImport && onOpenBulkImport && (
                  <button
                    type="button"
                    onClick={onOpenBulkImport}
                    className="sm:hidden inline-flex items-center gap-1.5 px-3 py-2 bg-white/75 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 text-slate-700 dark:text-purple-100 border border-white/80 dark:border-purple-300/20 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap backdrop-blur-md"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#492785] dark:text-purple-300" />
                    <span>Bulk import CSV</span>
                  </button>
                )}
              </div>
            )}

            {/* Sleek Glassmorphic 7-Stage Audit Lifecycle Stepper */}
            <div className="bg-white/70 dark:bg-[#1C1433]/70 backdrop-blur-xl rounded-2xl border border-white/80 dark:border-purple-300/15 px-4 py-3 shadow-[0_8px_28px_rgba(73,39,133,0.06)] dark:shadow-[0_8px_28px_rgba(0,0,0,0.3)] flex flex-col lg:flex-row lg:items-center gap-2.5">
              <span className="text-[11px] font-semibold text-[#5E438E] dark:text-purple-300/80 whitespace-nowrap shrink-0 pr-2">
                Audit lifecycle
              </span>
              <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
                {LIFECYCLE_STAGES.map((stage, idx) => {
                  const isCurrent = stage.id === activeLifecycleStage;
                  return (
                    <React.Fragment key={stage.id}>
                      <button
                        type="button"
                        onClick={() => onSelectLifecycleStage(stage.id)}
                        title={`${stage.code} ${stage.title}: ${stage.subtitle}`}
                        className={`px-2.5 py-1.5 rounded-xl text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer flex items-center gap-2 ${
                          isCurrent
                            ? 'bg-gradient-to-r from-[#5B32A3]/15 to-[#492785]/10 dark:from-purple-500/30 dark:to-violet-500/20 text-[#492785] dark:text-purple-100 font-semibold ring-1 ring-[#492785]/20 dark:ring-purple-300/25'
                            : 'text-slate-600 dark:text-purple-200/75 hover:bg-white/60 dark:hover:bg-white/10 hover:text-[#492785] dark:hover:text-white font-medium'
                        }`}
                      >
                        <span
                          className={`w-5 h-5 rounded-full text-[10px] font-mono-tabular font-semibold inline-flex items-center justify-center shrink-0 ${
                            isCurrent
                              ? 'bg-gradient-to-br from-[#6238AD] to-[#492785] text-white shadow-2xs'
                              : 'bg-[#EDE5FA] dark:bg-purple-950/70 text-[#5E438E] dark:text-purple-300'
                          }`}
                        >
                          {stage.id}
                        </span>
                        <span>{stage.title}</span>
                      </button>
                      {idx < LIFECYCLE_STAGES.length - 1 && (
                        <span aria-hidden="true" className="hidden xl:inline text-slate-300 dark:text-purple-300/30 text-xs shrink-0 select-none">
                          ›
                        </span>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Active Workspace Content */}
          {children}
        </main>
      </div>
    </div>
  );
};
