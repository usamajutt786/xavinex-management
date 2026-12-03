export const cents = amount => {
  const scaled = amount * 100;
  return Math.round(scaled + Number.EPSILON * Math.max(1, Math.abs(scaled)));
};
const sumEntries = entries => entries.reduce((total, entry) => total + cents(entry.amount), 0);

export const linePaymentStatus = (payable, paid, settled = false) =>
  settled || (paid > 0 && cents(paid) >= cents(payable)) ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Unpaid';

export function finalizedPeriodStatus(summary, hasUnsettled = false) {
  if (!summary.outstanding && !hasUnsettled) return 'Paid';
  return summary.paid > 0 ? 'Partially Paid' : 'Finalized';
}

export function calculatePayroll(input) {
  const hourlyRate = input.basicSalary / input.expectedHours;
  const overtimeHours = Math.max(0, input.actualHours - input.expectedHours);
  const shortHours = Math.max(0, input.expectedHours - input.actualHours);
  const base = cents(input.basicSalary);
  const regular = shortHours ? cents(input.actualHours * hourlyRate) : base;
  const overtime = overtimeHours ? cents(overtimeHours * hourlyRate * input.multiplier) : 0;
  const other = sumEntries(input.additional);
  const deductions = cents(input.advance) + sumEntries(input.deductions)
    + cents(input.advanceDeduction ?? 0) + cents(input.loanDeduction ?? 0) + cents(input.otherDeduction ?? 0);
  const payable = regular + overtime + cents(input.bonus) + cents(input.commission)
    + cents(input.reimbursement) + cents(input.subscription) + other
    + cents(input.employeeMonthBonus ?? 0) + cents(input.outstandingAmount ?? 0) - deductions;
  return {
    hourlyRate, overtimeHours, shortHours, regular: regular / 100,
    shortDeduction: (base - regular) / 100, overtime: overtime / 100,
    other: other / 100, manualDeductions: deductions / 100, payable: payable / 100,
  };
}

export function summarizePayroll(lines) {
  const fields = ['basicSalary', 'shortDeduction', 'regular', 'overtime', 'bonus', 'commission',
    'reimbursement', 'subscription', 'other', 'manualDeductions', 'payable', 'paid'];
  const totals = Object.fromEntries(fields.map(field => [field, 0]));
  const byDesignation = {};
  const byEmployment = { Employee: 0, Outsourced: 0 };
  for (const line of lines) {
    for (const field of fields) totals[field] += cents(line[field]);
    byDesignation[line.designation] = (byDesignation[line.designation] || 0) + cents(line.payable);
    byEmployment[line.employment] += cents(line.payable);
  }
  const outstanding = totals.payable - totals.paid;
  const amounts = values => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value / 100]));
  return { ...amounts(totals), members: lines.length, outstanding: outstanding / 100,
    byDesignation: amounts(byDesignation), byEmployment: amounts(byEmployment) };
}
