import React from 'react';
import { useData } from '../../context/DataContext';
import { isPayrollTab, payrollTabs } from '../payroll/model';
import type { PayrollTab } from '../payroll/model';
import {
  LayoutDashboard,
  Users,
  Briefcase,
  GitBranch,
  Globe,
  DollarSign,
  Building2,
  ArrowRightLeft,
  Receipt,
  Wallet,
  TrendingUp,
  FileText,
  Settings,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';

export type NavTab =
  | 'dashboard'
  | 'clients'
  | 'projects'
  | 'pipeline'
  | 'fiverr_accounts'
  | 'payoneer_accounts'
  | 'bank_cash'
  | 'transfers'
  | 'expenses'
  | 'analytics'
  | 'reports'
  | 'settings'
  | PayrollTab;

interface SidebarProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  isOpenMobile,
  onCloseMobile,
}) => {
  const { user } = useData();
  const [payrollExpanded, setPayrollExpanded] = React.useState(false);
  const navigationRef = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (!isOpenMobile) return;
    const navigation = navigationRef.current;
    const activeItem = navigation?.querySelector<HTMLButtonElement>('[aria-current="page"]');
    const expandedItem = navigation?.querySelector<HTMLButtonElement>('[aria-expanded="true"]');
    (activeItem ?? expandedItem ?? navigation?.querySelector('button'))?.focus();
  }, [isOpenMobile]);
  const navItems: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'clients', label: 'Clients', icon: Users },
    { id: 'projects', label: 'Projects', icon: Briefcase },
    { id: 'pipeline', label: 'Business Pipeline', icon: GitBranch },
    { id: 'fiverr_accounts', label: 'Fiverr Accounts', icon: Globe },
    { id: 'payoneer_accounts', label: 'Payoneer Accounts', icon: DollarSign },
    { id: 'bank_cash', label: 'Bank & Cash', icon: Building2 },
    { id: 'transfers', label: 'Fund Transfers', icon: ArrowRightLeft },
    { id: 'expenses', label: 'Expenses', icon: Receipt },
    ...(user.role === 'admin' ? [{ id: 'payroll' as const, label: 'Payroll', icon: Wallet }] : []),
    { id: 'analytics', label: 'Analytics & Graphs', icon: TrendingUp },
    { id: 'reports', label: 'Reports', icon: FileText },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <>
      {/* Mobile backdrop */}
      {isOpenMobile && (
        <div
          className="fixed inset-0 z-40 bg-navy-deep/60 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        id="workspace-sidebar"
        onKeyDown={event => {
          if (isOpenMobile && event.key === 'Escape') onCloseMobile();
        }}
        className={`fixed top-0 left-0 bottom-0 z-50 w-64 workspace-sidebar bg-navy text-nav-muted flex flex-col duration-200 lg:visible lg:translate-x-0 border-r border-nav-line ${
          isOpenMobile
            ? 'visible translate-x-0 motion-safe:transition-transform'
            : 'invisible -translate-x-full motion-safe:transition-[translate,visibility]'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 shrink-0 flex items-center px-5 border-b border-nav-line gap-3 bg-navy-deep">
          <div className="w-8 h-8 rounded-lg workspace-logo flex items-center justify-center text-white font-black text-base ring-2">
            X
          </div>
          <div>
            <div className="font-extrabold text-white text-sm tracking-tight flex items-center gap-1.5">
              XAVINEX
              <span className="text-[10px] font-bold text-orange-400 bg-orange-950/80 px-1.5 py-0.2 rounded border border-orange-800/60 uppercase">
                {user.role}
              </span>
            </div>
            <div className="text-[10px] text-nav-muted font-medium tracking-wide">
              Management System
            </div>
          </div>
        </div>

        {/* Navigation list */}
        <nav ref={navigationRef} aria-label="Main navigation" className="workspace-sidebar-scroll min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-y-contain px-3 py-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isPayroll = item.id === 'payroll';
            const isActive = isPayroll ? isPayrollTab(currentTab) : currentTab === item.id;
            return (
              <React.Fragment key={item.id}>
                <button
                  aria-expanded={isPayroll ? payrollExpanded : undefined}
                  aria-controls={isPayroll ? 'payroll-navigation' : undefined}
                  aria-current={!isPayroll && isActive ? 'page' : undefined}
                  onClick={() => {
                    if (isPayroll) {
                      setPayrollExpanded(isActive ? !payrollExpanded : true);
                      if (!isActive) onSelectTab('payroll');
                      return;
                    }
                    onSelectTab(item.id);
                    onCloseMobile();
                  }}
                  className={`w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer pointer-coarse:min-h-10 ${
                    isActive
                      ? 'bg-nav-active text-white shadow-xs font-bold'
                      : 'text-nav-muted hover:text-white hover:bg-nav-hover'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className={`w-4 h-4 ${isActive ? 'text-blue-300' : 'text-nav-muted'}`} />
                    <span>{item.label}</span>
                  </div>
                  {isPayroll
                    ? <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${payrollExpanded ? 'rotate-180' : ''}`} />
                    : isActive && <ChevronRight aria-hidden="true" className="w-3.5 h-3.5 text-blue-300" />}
                </button>
                {isPayroll && <ul id="payroll-navigation" hidden={!payrollExpanded} className="ml-5 mt-1 space-y-0.5 border-l border-nav-line pl-2">
                  {payrollTabs.map(tab => <li key={tab.id}>
                    <button
                      aria-current={currentTab === tab.id ? 'page' : undefined}
                      className={`w-full cursor-pointer rounded-lg px-3 py-1.5 text-left text-xs font-semibold transition-colors pointer-coarse:min-h-10 ${currentTab === tab.id
                        ? 'bg-nav-active text-blue-300' : 'text-nav-muted hover:bg-nav-hover hover:text-white'}`}
                      onClick={() => { onSelectTab(tab.id); onCloseMobile(); }}
                    >{tab.label}</button>
                  </li>)}
                </ul>}
              </React.Fragment>
            );
          })}
        </nav>

        {/* Bottom Status */}
        <div className="shrink-0 p-3 border-t border-nav-line/80 bg-navy-deep text-[11px] text-nav-muted">
          <div className="flex items-center justify-between mb-1">
            <span className="text-nav-muted font-medium">{user.name}</span>
            <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              Connected
            </span>
          </div>
          <div className="text-nav-muted truncate text-[10px]">
            Strict Audit Ledger Active
          </div>
        </div>
      </aside>
    </>
  );
};
