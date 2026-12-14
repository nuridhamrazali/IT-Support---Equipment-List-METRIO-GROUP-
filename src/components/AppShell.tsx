import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  FileDown,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  RefreshCw,
  ScrollText,
  Settings,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import forestBackdrop from '../assets/images/forest_mountain_backdrop_1796778890027.jpg';
import type { PortalSettings, PortalUser } from '../types/portal.ts';
import { BrandMark } from './BrandMark.tsx';

export type PortalTab =
  | 'dashboard'
  | 'equipment'
  | 'add-equipment'
  | 'edit-equipment'
  | 'warranty-maintenance'
  | 'reports'
  | 'users'
  | 'audit-logs'
  | 'settings';

interface AppShellProps {
  activeTab: PortalTab;
  onSelectTab: (tab: PortalTab) => void;
  user: PortalUser;
  settings: PortalSettings;
  spreadsheetUrl: string | null;
  pendingUsersCount?: number;
  syncing: boolean;
  onSync: () => void;
  onSignOut: () => void;
  children: ReactNode;
}

export function AppShell({
  activeTab,
  onSelectTab,
  user,
  settings,
  spreadsheetUrl,
  pendingUsersCount = 0,
  syncing,
  onSync,
  onSignOut,
  children,
}: AppShellProps) {
  const prefersReducedMotion = useReducedMotion();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [backdropError, setBackdropError] = useState(false);
  const isAdmin = user.role === 'ADMIN';

  const navItems: Array<{
    id: PortalTab;
    label: string;
    icon: typeof LayoutDashboard;
    adminOnly?: boolean;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'equipment', label: 'Equipment Master List', icon: ClipboardList },
    { id: 'add-equipment', label: 'Add New Equipment', icon: PlusCircle },
    { id: 'warranty-maintenance', label: 'Warranty / Maintenance', icon: Wrench },
    { id: 'reports', label: 'Reports & Export', icon: FileDown },
    { id: 'users', label: 'User Management', icon: Users, adminOnly: true },
    { id: 'audit-logs', label: 'Maintenance Logs', icon: ScrollText, adminOnly: true },
    { id: 'settings', label: 'Settings', icon: Settings, adminOnly: true },
  ];

  const visibleNav = navItems.filter((item) => !item.adminOnly || isAdmin);

  const activeLabel =
    activeTab === 'edit-equipment'
      ? 'Edit Equipment'
      : navItems.find((n) => n.id === activeTab)?.label || 'Dashboard';

  const userInitials = (user.name || user.email || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const handleNavClick = (tab: PortalTab) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = (isMobile = false) => {
    const expanded = isMobile || sidebarExpanded;

    return (
      <motion.div
        initial={
          isMobile || prefersReducedMotion
            ? false
            : { opacity: 0, x: -18, scale: 0.96 }
        }
        animate={{ opacity: 1, x: 0, scale: 1 }}
        transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
        onClick={() => {
          if (!isMobile && !sidebarExpanded) {
            setSidebarExpanded(true);
          }
        }}
        className={`relative flex flex-col h-full text-white transition-[border-radius] duration-200 ${
          isMobile
            ? 'bg-gradient-to-b from-[#082F12] to-[#0C4319] rounded-r-[32px] overflow-hidden'
            : expanded
            ? 'forest-glass-dock rounded-[34px] overflow-hidden'
            : 'forest-glass-dock rounded-[40px] overflow-visible cursor-pointer'
        }`}
      >
        {/* Brand Lockup + Expand/Collapse Trigger */}
        <div
          className={`border-b border-white/12 flex items-center transition-all duration-200 ${
            expanded ? 'px-4 py-5 justify-between gap-3' : 'px-2 pt-4 pb-3 flex-col gap-2.5'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              if (!isMobile) {
                e.stopPropagation();
                setSidebarExpanded((prev) => !prev);
              }
            }}
            title={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
            className={`flex items-center min-w-0 text-left focus-visible:outline-2 focus-visible:outline-[#DFC48C] rounded-full ${
              expanded ? 'gap-3 flex-1' : 'justify-center'
            }`}
          >
            <BrandMark
              logoDataUrl={settings.logoDataUrl}
              companyName={settings.companyName}
              size={expanded ? 'md' : 'sm'}
              variant="light"
            />
            {expanded && (
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold tracking-[0.16em] text-[#DFC48C] truncate">
                  {settings.companyName || 'METRIO GROUP'}
                </p>
                <p className="font-display text-xs font-bold text-white truncate mt-0.5">
                  {settings.appTitle || 'IT EQUIPMENT MASTER LIST'}
                </p>
              </div>
            )}
          </button>

          {!isMobile && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSidebarExpanded((prev) => !prev);
              }}
              aria-label={expanded ? 'Collapse sidebar' : 'Expand full sidebar'}
              title={expanded ? 'Collapse sidebar' : 'Expand full sidebar'}
              className="h-7 w-7 rounded-full border border-[#DFC48C]/45 bg-white/10 hover:bg-white/20 text-[#DFC48C] flex items-center justify-center transition-colors shrink-0"
            >
              {expanded ? (
                <ChevronLeft className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          )}

          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1.5 rounded-full text-white/70 hover:text-white hover:bg-white/10"
              aria-label="Close sidebar"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav
          className={`flex-1 ${
            expanded
              ? 'px-3 py-4 space-y-1.5 overflow-y-auto forest-scroll'
              : 'px-2 py-3 space-y-1.5 flex flex-col items-center overflow-visible'
          }`}
        >
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const isActive =
              activeTab === item.id ||
              (item.id === 'equipment' && activeTab === 'edit-equipment');

            return (
              <motion.button
                key={item.id}
                type="button"
                whileHover={prefersReducedMotion ? undefined : { scale: 1.03 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                onClick={(e) => {
                  e.stopPropagation();
                  handleNavClick(item.id);
                }}
                title={!expanded ? item.label : undefined}
                aria-label={item.label}
                className={`group relative flex items-center transition-colors whitespace-nowrap ${
                  expanded
                    ? 'w-full gap-3 px-4 py-2.5 rounded-2xl text-sm font-medium text-left'
                    : 'h-10 w-10 justify-center rounded-full'
                } ${
                  isActive
                    ? 'text-white'
                    : 'text-white/75 hover:text-white hover:bg-white/12 border border-transparent'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId={isMobile ? 'nav-pill-mobile' : 'nav-pill-desktop'}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }
                    }
                    className={`pointer-events-none absolute inset-0 bg-white/18 border border-[#DFC48C]/60 shadow-sm ${
                      expanded ? 'rounded-2xl' : 'rounded-full'
                    }`}
                  />
                )}

                <Icon
                  className={`relative z-10 h-4 w-4 shrink-0 transition-colors ${
                    isActive ? 'text-[#DFC48C]' : 'text-white/70 group-hover:text-white'
                  }`}
                />
                {expanded && <span className="relative z-10 truncate flex-1">{item.label}</span>}

                {item.id === 'users' && pendingUsersCount > 0 && (
                  <span
                    className={
                      expanded
                        ? 'relative z-10 ml-auto inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#DFC48C] text-[#082F12] text-[11px] font-bold tabular-nums'
                        : 'absolute z-10 -top-1 -right-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#DFC48C] text-[#082F12] text-[10px] font-bold tabular-nums shadow'
                    }
                  >
                    {pendingUsersCount}
                  </span>
                )}

                {!expanded && (
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-full ml-3 px-3 py-1.5 rounded-xl bg-[#082F12]/95 border border-[#DFC48C]/35 text-xs font-medium text-white shadow-lg whitespace-nowrap z-50">
                    {item.label}
                  </span>
                )}
              </motion.button>
            );
          })}
        </nav>

        {/* Signed-in User Summary & Sign Out */}
        <div
          className={`border-t border-white/12 ${
            expanded ? 'p-4 space-y-3' : 'py-3.5 px-2 flex flex-col items-center gap-2'
          }`}
        >
          {expanded ? (
            <>
              <div className="px-2">
                <p className="text-sm font-semibold text-white truncate">{user.name}</p>
                <p className="text-xs text-white/65 truncate">{user.email}</p>
                <p className="text-[11px] font-semibold text-[#DFC48C] mt-1">{user.role}</p>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSignOut();
                }}
                className="w-full h-10 px-3 rounded-2xl bg-white/10 hover:bg-white/18 border border-white/12 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSidebarExpanded(true);
                }}
                title={`${user.name} (${user.role}) — Click to expand`}
                aria-label="Expand sidebar to view profile"
                className="h-9 w-9 rounded-full bg-white/12 hover:bg-white/20 border border-[#DFC48C]/40 text-xs font-bold text-[#DFC48C] flex items-center justify-center transition-colors"
              >
                {userInitials}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSignOut();
                }}
                title="Sign Out"
                aria-label="Sign Out"
                className="group relative h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 border border-white/12 text-white flex items-center justify-center transition-colors"
              >
                <LogOut className="h-4 w-4" />
                <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-full ml-3 px-3 py-1.5 rounded-xl bg-[#082F12]/95 border border-[#DFC48C]/35 text-xs font-medium text-white shadow-lg whitespace-nowrap z-50">
                  Sign Out
                </span>
              </button>
            </>
          )}
        </div>
      </motion.div>
    );
  };

  return (
    <div className="relative min-h-screen w-full bg-[#082F12] text-[#082F12] flex overflow-x-clip">
      {/* Fixed Scenic Forestscape Background */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        {!backdropError && (
          <img
            src={forestBackdrop}
            alt="Scenic pine forest and mountain landscape"
            referrerPolicy="no-referrer"
            onError={() => setBackdropError(true)}
            className="h-full w-full object-cover object-center"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(155deg, rgba(6, 26, 12, 0.56) 0%, rgba(8, 36, 16, 0.44) 46%, rgba(4, 18, 8, 0.74) 100%)',
          }}
        />
      </div>

      {/* Desktop Floating Curved Glass Sidebar */}
      <aside
        className={`hidden lg:block relative z-30 shrink-0 sticky top-0 h-screen p-4 pr-0 transition-[width] duration-200 ease-out ${
          sidebarExpanded ? 'w-72' : 'w-[96px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-[#041408]/65 backdrop-blur-sm"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={prefersReducedMotion ? { opacity: 0 } : { x: '-100%' }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { x: '-100%' }}
              transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl"
            >
              {renderSidebarContent(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Workspace Area */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Floating Frosted Glass Top Bar */}
        <div className="sticky top-0 z-20 px-4 pt-4 lg:px-6">
          <motion.header
            initial={prefersReducedMotion ? false : { opacity: 0, y: -14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.36, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
            className="h-16 rounded-2xl forest-glass-dock px-4 sm:px-5 flex items-center justify-between gap-4 text-white"
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden h-10 w-10 rounded-xl border border-white/20 bg-white/10 flex items-center justify-center text-white hover:bg-white/20 transition-colors shrink-0"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="hidden sm:inline text-white/65 font-medium whitespace-nowrap">
                  {settings.companyName || 'METRIO GROUP'}
                </span>
                <span className="hidden sm:inline text-[#DFC48C]/70">/</span>
                <AnimatePresence mode="wait">
                  <motion.h1
                    key={activeLabel}
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="font-display font-bold text-white truncate"
                  >
                    {activeLabel}
                  </motion.h1>
                </AnimatePresence>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {spreadsheetUrl && (
                <a
                  href={spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-white/18 bg-white/8 hover:bg-white/16 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[#DFC48C]" />
                  Google Sheet
                </a>
              )}
              <button
                type="button"
                onClick={onSync}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[#DFC48C] ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing...' : 'Sync Sheet'}</span>
              </button>
            </div>
          </motion.header>
        </div>

        {/* Viewport Body */}
        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
