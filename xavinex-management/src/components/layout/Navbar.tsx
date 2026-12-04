import React from 'react';
import { NavTab } from './Sidebar';
import { payrollTabs } from '../payroll/model';
import { Menu, Plus, CreditCard, ArrowRightLeft, Receipt, Briefcase, UserPlus } from 'lucide-react';

interface NavbarProps {
  currentTab: NavTab;
  workspaceReady: boolean;
  isMobileSidebarOpen: boolean;
  onOpenMobileSidebar: React.MouseEventHandler<HTMLButtonElement>;
  onOpenPaymentModal: () => void;
  onOpenTransferModal: () => void;
  onOpenExpenseModal: () => void;
  onOpenProjectModal: () => void;
  onOpenClientModal: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  workspaceReady,
  isMobileSidebarOpen,
  onOpenMobileSidebar,
  onOpenPaymentModal,
  onOpenTransferModal,
  onOpenExpenseModal,
  onOpenProjectModal,
  onOpenClientModal,
}) => {
  const getTabTitle = (tab: NavTab) => {
    switch (tab) {
      case 'dashboard':
        return 'Executive Financial Dashboard';
      case 'clients':
        return 'Client Portfolio & Fiverr Associations';
      case 'projects':
        return 'Project Bookings & Outstanding Receivables';
      case 'pipeline':
        return 'Business Pipeline & Backlog';
      case 'fiverr_accounts':
        return 'Fiverr Accounts Management';
      case 'payoneer_accounts':
        return 'Payoneer Accounts Management';
      case 'bank_cash':
        return 'Bank & Business Petty Cash';
      case 'transfers':
        return 'Fund Transfers & Platform Deductions';
      case 'expenses':
        return 'Operational Expenses Management';
      case 'analytics':
        return 'Interactive Analytics & Line Graphs';
      case 'reports':
        return 'Financial Reports & Auditing';
      case 'settings':
        return 'System Configuration & Currency';
      default:
        return payrollTabs.find(item => item.id === tab)?.label ?? 'Xavinex Management';
    }
  };

  return (
    <header className="relative z-30 flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-200/80 bg-white px-4 py-2 sm:px-6">
      <div className="flex items-center gap-3">
        <button
          onClick={onOpenMobileSidebar}
          className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg lg:hidden cursor-pointer"
          aria-label="Open Navigation"
          aria-expanded={isMobileSidebarOpen}
          aria-controls="workspace-sidebar"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
            {getTabTitle(currentTab)}
          </h1>
          <p className="text-[10px] sm:text-[11px] text-slate-500 hidden sm:block">
            Xavinex Enterprise Financial Operations
          </p>
        </div>
      </div>

      {/* Quick Actions Bar */}
      {workspaceReady && <div className="flex flex-wrap items-center gap-1.5 whitespace-nowrap sm:gap-2">
        <button
          onClick={onOpenPaymentModal}
          className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 rounded-lg transition-colors cursor-pointer shadow-2xs sm:px-3"
        >
          <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
          <span className="hidden sm:inline">Record</span> Payment
        </button>

        <button
          onClick={onOpenTransferModal}
          className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200/80 rounded-lg transition-colors cursor-pointer shadow-2xs sm:px-3"
        >
          <ArrowRightLeft className="w-3.5 h-3.5 text-amber-600" />
          <span className="hidden sm:inline">Fund</span> Transfer
        </button>

        <button
          onClick={onOpenExpenseModal}
          className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 rounded-lg transition-colors cursor-pointer shadow-2xs sm:px-3"
        >
          <Receipt className="w-3.5 h-3.5 text-rose-600" />
          <span className="hidden sm:inline">Record</span> Expense
        </button>

        <button
          onClick={onOpenProjectModal}
          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold action-primary rounded-lg shadow-xs transition-colors cursor-pointer sm:px-3"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Book Project</span>
          <span className="md:hidden">Project</span>
        </button>
      </div>}
    </header>
  );
};
