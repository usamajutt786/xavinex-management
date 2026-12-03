export const payrollCurrency = 'PKR';
export const currencies = ['PKR', 'USD', 'EUR', 'GBP'] as const;
export type Currency = typeof currencies[number];

export const payrollTabs = [
  { id: 'payroll', label: 'Payroll Dashboard' },
  { id: 'payroll_members', label: 'Team Management' },
  { id: 'payroll_monthly', label: 'Monthly Salaries' },
  { id: 'payroll_outsourced', label: 'Outsourced Payments' },
  { id: 'payroll_history', label: 'Payment History' },
  { id: 'payroll_settings', label: 'Payroll Settings' },
] as const;
export type PayrollTab = typeof payrollTabs[number]['id'];
export const isPayrollTab = (tab: string): tab is PayrollTab => payrollTabs.some(item => item.id === tab);

export const designations = ['Executive', 'Project Manager', 'Designer', 'Developer', 'QA & Tester', 'Administration'] as const;
export const employmentLabels = { Employee: 'Xavinex Employee (In-House)', Outsourced: 'Outsourced Resource' } as const;
export const memberStatuses = ['Active', 'Inactive'] as const;
export const paymentStatuses = ['Unpaid', 'Partially Paid', 'Paid'] as const;
export const months = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, index, 1))),
);
export const periodKey = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;
export const periodLabel = (period: string) => `${months[Number(period.slice(5)) - 1]} ${period.slice(0, 4)}`;
export const cents = (amount: number) => {
  const scaled = amount * 100;
  return Math.round(scaled + Number.EPSILON * Math.max(1, Math.abs(scaled)));
};
export const money = (amount: number, currency: Currency = payrollCurrency) => `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface MemberInput {
  name: string;
  designation: typeof designations[number];
  employment: keyof typeof employmentLabels;
  basicSalary: number;
  useDefaultCurrency?: boolean;
}
export interface Member extends MemberInput {
  id: string;
  employeeId: string;
  status: typeof memberStatuses[number];
  revision: number;
  currency: Currency;
}
export interface Entry { title: string; amount: number; reason?: string }
export interface LineInput {
  revision: number;
  actualHours: number;
  bonus: number;
  commission: number;
  reimbursement: number;
  subscription: number;
  other: number;
  manualDeductions: number;
  notes: string;
  employeeMonthBonus: number;
  outstandingAmount: number;
  advanceDeduction: number;
  loanDeduction: number;
  otherDeduction: number;
}
interface Calculated {
  hourlyRate: number;
  overtimeHours: number;
  shortHours: number;
  regular: number;
  shortDeduction: number;
  overtime: number;
  other: number;
  manualDeductions: number;
  payable: number;
}
export type PayrollStatus = 'Draft' | 'Finalized' | 'Partially Paid' | 'Paid';
export interface Line extends LineInput, Calculated, Pick<Member, 'name' | 'designation' | 'employment' | 'employeeId' | 'basicSalary'> {
  id: string;
  memberId: string;
  period: string;
  currency: Currency;
  expectedHours: number;
  paid: number;
  calculated: boolean;
  multiplier: number;
  advance: number;
  additional: Entry[];
  deductions: Entry[];
  periodStatus?: PayrollStatus;
  paymentStatus: typeof paymentStatuses[number];
}
export interface Summary extends Pick<Calculated, 'regular' | 'shortDeduction' | 'overtime' | 'other' | 'manualDeductions' | 'payable'> {
  members: number;
  calculatedCount: number;
  paidCount: number;
  confirmedPayable: number;
  basicSalary: number;
  bonus: number;
  commission: number;
  reimbursement: number;
  subscription: number;
  paid: number;
  outstanding: number;
  byEmployment: Record<MemberInput['employment'], number>;
  byDesignation: Partial<Record<MemberInput['designation'], number>>;
}
export interface Period {
  id: string;
  year: number;
  month: number;
  status: PayrollStatus;
  revision: number;
  expectedHours: number;
  multiplier: number;
  currency: Currency;
  summary: Summary;
}
export function periodPaymentStatus(period: Period) {
  const { members, paidCount, paid } = period.summary;
  if (members > 0 && paidCount === members) return 'Fully Paid';
  return paidCount || paid > 0 ? 'Partially Paid' : 'In Progress';
}
export interface Payment {
  id: string;
  lineId: string;
  memberId: string;
  period: string;
  currency: Currency;
  name: string;
  employeeId: string;
  designation: MemberInput['designation'];
  payable: number;
  paid: number;
  amount: number;
  remaining: number;
  date: string;
  method: string;
  reference: string;
  notes: string;
  paymentStatus: Line['paymentStatus'];
}
export interface Audit {
  id: string;
  action: string;
  actor: string;
  createdAt: string;
  details?: { reason?: string; reference?: string; added?: number };
}
export interface PayrollSettings { companyName: string; logo: string; currency: typeof payrollCurrency; multiplier: number }
export interface OutsourcedPayment {
  id: string; memberId: string; name: string; project: string; amount: number; currency: Currency;
  notes?: string; revision: number; payment: { date: string; method: string; amount: number } | null;
}
export interface ExpenseMonth extends Summary {
  salaryPaid: number; outsourcedPaid: number; paidCount: number; waitingCount: number; bonuses: number; extra: number;
}
export interface Dashboard {
  currency: Currency; months: ExpenseMonth[]; previousDecember: Pick<ExpenseMonth, 'salaryPaid' | 'outsourcedPaid'>;
  workforce: Pick<Member, 'designation' | 'employment'>[];
}

export interface PeriodDetail { period: Period; lines: Line[]; audit: Audit[] }
export interface MembersResult { currency: Currency; members: Member[] }
export interface PeriodsResult { currency: Currency; periods: Period[]; current: Period | null }

// The server repeats this calculation and persists its own result on save.
export function previewPayroll(line: Line, input: LineInput): Calculated {
  const hourlyRate = line.basicSalary / line.expectedHours;
  const overtimeHours = Math.max(0, input.actualHours - line.expectedHours);
  const shortHours = Math.max(0, line.expectedHours - input.actualHours);
  const base = cents(line.basicSalary);
  const validHours = Number.isFinite(input.actualHours) && input.actualHours >= 0;
  const regular = validHours ? (shortHours ? cents(input.actualHours * hourlyRate) : base) : NaN;
  const overtime = validHours ? cents(overtimeHours * hourlyRate * line.multiplier) : NaN;
  const other = cents(input.other);
  const deductions = cents(input.manualDeductions) + cents(input.advanceDeduction) + cents(input.loanDeduction) + cents(input.otherDeduction);
  const payable = regular + overtime + cents(input.bonus) + cents(input.commission) + cents(input.reimbursement)
    + cents(input.subscription) + other + cents(input.employeeMonthBonus) + cents(input.outstandingAmount) - deductions;
  return {
    hourlyRate, overtimeHours, shortHours, regular: regular / 100, shortDeduction: (base - regular) / 100,
    overtime: overtime / 100, other: other / 100, manualDeductions: deductions / 100, payable: payable / 100,
  };
}
