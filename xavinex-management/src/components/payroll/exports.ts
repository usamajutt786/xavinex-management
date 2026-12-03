import { exportToCSV } from '../../utils/export';
import { cents, money, periodLabel, periodPaymentStatus } from './model';
import type { Line, Period } from './model';

export async function exportPayroll(period: Period, lines: Line[], format: 'csv' | 'xlsx') {
  const filename = `payroll-${period.id}`;
  const rows = lines.map(line => ({
    Period: period.id, 'Payroll status': periodPaymentStatus(period), Currency: line.currency,
    'Employee ID': line.employeeId, Name: line.name, Designation: line.designation,
    'Employment type': line.employment,
    'Basic salary': line.basicSalary, 'Expected hours': line.expectedHours, 'Actual hours': line.actualHours,
    'Hourly rate': line.hourlyRate, 'Short hours': line.shortHours, 'Short-hours deduction': line.shortDeduction,
    'Adjusted regular salary': line.regular, 'Overtime hours': line.overtimeHours, 'Overtime multiplier': line.multiplier,
    'Overtime hourly rate': line.hourlyRate * line.multiplier,
    'Overtime amount': line.overtime, Bonus: line.bonus, Commission: line.commission,
    Reimbursement: line.reimbursement, 'Subscription reimbursement': line.subscription,
    'Employee of the month bonus': line.employeeMonthBonus ?? 0, 'Previous outstanding amount': line.outstandingAmount ?? 0,
    'Advance salary deduction': line.advanceDeduction ?? 0, 'Loan deduction': line.loanDeduction ?? 0,
    'Other deductions': line.otherDeduction ?? 0, 'Other payments': line.other, 'Additional payment entries': JSON.stringify(line.additional),
    'Salary advance': line.advance, 'Manual deductions': line.manualDeductions, 'Other deduction entries': JSON.stringify(line.deductions),
    'Calculation status': line.calculated ? 'Calculated' : 'Pending calculation',
    Payable: line.calculated ? line.payable : '', Paid: line.paid, Outstanding: line.calculated ? (cents(line.payable) - cents(line.paid)) / 100 : '',
    'Payment status': line.paymentStatus, 'Administrative notes': line.notes,
  }));
  if (format === 'csv') {
    exportToCSV(filename, rows);
    return;
  }
  const { Workbook } = (await import('exceljs')).default;
  const workbook = new Workbook();
  const worksheet = workbook.addWorksheet('Monthly Payroll', { views: [{ state: 'frozen', ySplit: 1 }] });
  worksheet.columns = Object.keys(rows[0]).map(header => ({ header, key: header, width: Math.min(Math.max(header.length + 3, 16), 32) }));
  worksheet.addRows(rows);
  worksheet.getRow(1).font = { bold: true };
  worksheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: worksheet.columnCount } };
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([new Uint8Array(buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.xlsx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadSlip(line: Line, company: string) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const page = document.createElement('canvas');
  page.width = 1240;
  page.height = 1754;
  const canvas = page.getContext('2d');
  if (!canvas) throw new Error('This browser cannot render a salary slip.');
  const context: CanvasRenderingContext2D = canvas;
  const margin = 95;
  const usableWidth = page.width - margin * 2;
  let pageCount = 0;
  let y = margin;
  function addPage() {
    if (pageCount > 0) doc.addPage();
    doc.addImage(page.toDataURL('image/jpeg', 0.94), 'JPEG', 0, 0, 210, 297);
    pageCount++;
    resetPage();
  }
  function resetPage() {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, page.width, page.height);
    context.textBaseline = 'top';
    y = margin;
  }
  function draw(text: string, size = 28, bold = false, color = '#0f172a') {
    const font = `${bold ? 700 : 400} ${size}px system-ui, sans-serif`;
    context.font = font;
    const chunks: string[] = [];
    let current = '';
    for (const character of text) {
      if (current && context.measureText(current + character).width > usableWidth) {
        const space = current.lastIndexOf(' ');
        if (space > 0) {
          chunks.push(current.slice(0, space));
          current = current.slice(space + 1);
        } else {
          chunks.push(current);
          current = '';
        }
      }
      current += character;
    }
    chunks.push(current);
    for (const chunk of chunks) {
      if (y + size * 1.6 > page.height - margin) addPage();
      context.font = font;
      context.fillStyle = color;
      context.fillText(chunk, margin, y);
      y += size * 1.6;
    }
  }
  const amount = (label: string, value: number) => draw(`${label}    ${money(value, line.currency)}`);
  const heading = (title: string) => { y += 22; draw(title, 27, true, '#1d4ed8'); };
  resetPage();
  draw(company, 28, true, '#1d4ed8');
  draw('Salary slip', 50, true);
  draw(`${periodLabel(line.period)}`);
  heading('Member');
  draw(`${line.name} · ${line.employeeId}`, 33, true);
  draw(`${line.designation} · ${line.employment}`);
  heading('Earnings');
  amount('Basic monthly salary', line.basicSalary);
  const hours = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 4 });
  draw(`Hours worked ${hours(line.actualHours)} / ${hours(line.expectedHours)} expected`);
  amount('Short-hours deduction', line.shortDeduction);
  amount('Adjusted regular salary', line.regular);
  amount(`Overtime · ${hours(line.overtimeHours)} hours at ${hours(line.multiplier)}×`, line.overtime);
  amount('Bonus', line.bonus);
  amount('Commission', line.commission);
  amount('Reimbursement', line.reimbursement);
  amount('Subscription reimbursement', line.subscription);
  line.additional.forEach(entry => amount(entry.title, entry.amount));
  if (line.employeeMonthBonus) amount('Employee of the month bonus', line.employeeMonthBonus);
  if (line.outstandingAmount) amount('Previous outstanding amount', line.outstandingAmount);
  heading('Manual deductions');
  amount('Salary advance', line.advance);
  if (line.advanceDeduction) amount('Advance salary deduction', line.advanceDeduction);
  if (line.loanDeduction) amount('Loan deduction', line.loanDeduction);
  if (line.otherDeduction) amount('Other deductions', line.otherDeduction);
  line.deductions.forEach(entry => amount(entry.title, entry.amount));
  heading('Payment');
  draw(`Final payable salary    ${money(line.payable, line.currency)}`, 36, true);
  amount('Paid to date', line.paid);
  amount('Outstanding', (cents(line.payable) - cents(line.paid)) / 100);
  draw(line.paymentStatus);
  addPage();
  doc.setProperties({ title: `Salary slip · ${line.employeeId} · ${line.period}`, author: company });
  doc.save(`salary-slip-${line.employeeId}-${line.period}.pdf`);
}
