import { useState } from 'react';
import { Calculator, Wallet } from 'lucide-react';
import { businessDate } from '../../utils/formatters';
import { cents, designations, employmentLabels, money, periodLabel, previewPayroll } from './model';
import type { Currency, Line, LineInput, Member, MemberInput, Payment, Period } from './model';
import { Field, formSection, inputClass, Loading, Metrics, NumberField, payrollApi, PayrollForm, secondary, Select, usePayroll } from './ui';

interface FormProps { close: () => void; saved: () => void }
const grid = 'grid gap-3 sm:grid-cols-2 sm:gap-4';
const sectionTitle = 'text-sm font-semibold text-slate-950';

export function MemberForm({ member, currency, close, saved }: FormProps & { member?: Member; currency: Currency }) {
  const [draft, setDraft] = useState<MemberInput>(() => member
    ? { name: member.name, designation: member.designation, employment: member.employment, basicSalary: member.basicSalary }
    : { name: '', designation: 'Developer', employment: 'Employee', basicSalary: NaN });
  const update = <K extends keyof MemberInput,>(key: K, value: MemberInput[K]) => setDraft(previous => ({ ...previous, [key]: value }));
  const inHouse = draft.employment === 'Employee';
  return <PayrollForm title={member ? 'Edit team member' : 'Add team member'} onClose={close} submit="Save member" onSubmit={async () => {
    const { basicSalary, ...fields } = draft;
    const input = { ...fields, ...(inHouse ? { basicSalary } : {}) };
    await payrollApi(member ? `/members/${member.id}` : '/members', member ? 'PATCH' : 'POST',
      member ? { ...input, revision: member.revision } : input);
    saved();
  }}>
    <div className={grid}>
      <Field label="Employee name"><input className={inputClass} required maxLength={200} value={draft.name} onChange={event => update('name', event.target.value)} /></Field>
      <Select label="Role" value={draft.designation}
        values={member && !designations.includes(member.designation) ? [...designations, member.designation] : designations}
        onChange={value => update('designation', value as MemberInput['designation'])} />
      <Field label="Employment type"><select className={inputClass} value={draft.employment}
        onChange={event => update('employment', event.target.value as MemberInput['employment'])}>
        {Object.entries(employmentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></Field>
      {inHouse && <NumberField label={`Basic monthly salary (${draft.useDefaultCurrency || member?.employment !== 'Employee' ? currency : member.currency})`}
        value={draft.basicSalary} onChange={value => update('basicSalary', value)} />}
    </div>
    {inHouse && member?.employment === 'Employee' && currency !== member.currency && <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={draft.useDefaultCurrency ?? false}
        onChange={event => setDraft(previous => ({
          ...previous, useDefaultCurrency: event.target.checked, basicSalary: event.target.checked ? NaN : member.basicSalary,
        }))} />
      Enter a replacement salary in {currency}
    </label>}
  </PayrollForm>;
}

export function GenerationForm({ period, close, saved, multiplier }: FormProps & { period: string; multiplier: number }) {
  const [expectedHours, setHours] = useState<number>(NaN);
  return <PayrollForm title="Generate payroll" subtitle={periodLabel(period)} onClose={close} submit="Generate payroll" onSubmit={async () => {
    await payrollApi('/periods', 'POST', { period, expectedHours });
    saved();
  }}>
    <NumberField label="What are the expected working hours for this month?" value={expectedHours} onChange={setHours} min={0.01} max={744} step="any" />
    <p className="text-sm text-slate-600">These hours apply to every in-house employee. Overtime is calculated at {multiplier}x.</p>
  </PayrollForm>;
}

export function HoursForm({ period, close, saved }: FormProps & { period: Period }) {
  const [expectedHours, setHours] = useState(period.expectedHours);
  const [confirmed, setConfirmed] = useState(false);
  return <PayrollForm title="Update expected hours" subtitle={periodLabel(period.id)} onClose={close} submit="Update hours" onSubmit={async () => {
    await payrollApi(`/periods/${period.id}/hours`, 'PATCH', { revision: period.revision, expectedHours, confirmed });
    saved();
  }}>
    <NumberField label="Expected working hours" value={expectedHours} onChange={setHours} min={0.01} max={744} step="any" />
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
      Confirm recalculation of unpaid salaries</label>
  </PayrollForm>;
}

const additions = [
  ['subscription', 'Subscription reimbursement'], ['commission', 'Extra project payment'],
  ['bonus', 'Performance bonus'], ['employeeMonthBonus', 'Employee of the month bonus'],
  ['outstandingAmount', 'Previous outstanding amount'], ['other', 'Other additional payments'],
] as const;
const deductions = [
  ['advanceDeduction', 'Advance salary deduction'], ['loanDeduction', 'Loan deduction'], ['otherDeduction', 'Other deductions'],
] as const;
const adjustments = [...additions, ...deductions];

export function LineForm({ line, close, saved, readOnly = false, download }: FormProps & {
  line: Line; readOnly?: boolean; download?: () => void;
}) {
  const [input, setInput] = useState<LineInput>(() => {
    const { revision, actualHours, bonus, commission, reimbursement, subscription, other, notes } = line;
    return { revision, actualHours: line.calculated ? actualHours : NaN, bonus, commission, reimbursement, subscription, other, notes: notes ?? '',
      employeeMonthBonus: line.employeeMonthBonus ?? 0, outstandingAmount: line.outstandingAmount ?? 0,
      advanceDeduction: line.advanceDeduction ?? 0, loanDeduction: line.loanDeduction ?? 0, otherDeduction: line.otherDeduction ?? 0,
      manualDeductions: (cents(line.manualDeductions) - cents(line.advanceDeduction ?? 0) - cents(line.loanDeduction ?? 0) - cents(line.otherDeduction ?? 0)) / 100 };
  });
  const update = <K extends keyof LineInput,>(key: K, value: LineInput[K]) => setInput(previous => ({ ...previous, [key]: value }));
  const payload = { ...input };
  for (const [key] of adjustments) if (Number.isNaN(payload[key])) payload[key] = 0;
  const preview = readOnly ? line : previewPayroll(line, payload);
  const multiplier = line.multiplier;
  const overtimeRate = preview.hourlyRate * multiplier;
  const extra = (additions.reduce((total, [key]) => total + cents(payload[key]), 0) + cents(payload.reimbursement)) / 100;
  const amount = (value: number) => Number.isFinite(value) ? money(value, line.currency) : '—';
  const hours = (value: number) => Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 4 }) : '—';
  const savedEntries = [...line.additional, ...line.deductions].filter(entry => entry.reason);
  return <PayrollForm wide readOnly={readOnly} submitIcon={Calculator} title={readOnly ? 'Salary details' : 'Calculate payroll'}
    subtitle={`${line.name} · ${periodLabel(line.period)}`}
    summary={<p role="status" className="rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-950">
      Final payable salary <strong className="tabular-nums">{amount(preview.payable)}</strong>
    </p>} onClose={close} submit="Save & Confirm Salary" onSubmit={async () => {
      const { manualDeductions, ...fields } = payload;
      await payrollApi(`/periods/${line.period}/lines/${line.id}`, 'PATCH', fields);
      saved();
    }}>
    <section className="space-y-3">
      <h4 className={sectionTitle}>Salary and working hours</h4>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-xs font-medium text-slate-600">Basic monthly salary</p>
          <p className="mt-1 font-semibold text-slate-950">{money(line.basicSalary, line.currency)}</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-xs font-medium text-slate-600">Expected working hours</p>
          <p className="mt-1 font-semibold text-slate-950">{hours(line.expectedHours)}</p>
        </div>
        {readOnly ? <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-xs font-medium text-slate-600">Actual working hours</p>
          <p className="mt-1 font-semibold text-slate-950">{hours(line.actualHours)}</p>
        </div> : <NumberField label="Actual working hours" value={input.actualHours} onChange={value => update('actualHours', value)} max={744} step="any" />}
      </div>
      <Metrics layout="compact" items={[
        ['Regular hourly rate', amount(preview.hourlyRate)], [`Overtime hourly rate (${multiplier}×)`, amount(overtimeRate)],
        ['Overtime hours', hours(preview.overtimeHours)], ['Shortfall hours', hours(preview.shortHours)],
      ]} />
    </section>
    <section className={formSection}>
      <h4 className={sectionTitle}>Adjustments in {line.currency}</h4>
      <div className="grid gap-3 sm:grid-cols-3">
        {adjustments.map(([key, title]) => readOnly
          ? <div key={key} className="min-w-0 text-sm"><p className="text-xs text-slate-600">{title}</p><strong>{money(payload[key], line.currency)}</strong></div>
          : <NumberField key={key} label={title} value={input[key]} onChange={value => update(key, value)} optional />)}
      </div>
      {(!readOnly || input.notes || savedEntries.length > 0) && <details className="text-sm text-slate-600">
        <summary className="cursor-pointer font-medium text-blue-700">{readOnly ? 'Notes' : 'Optional notes'}</summary>
        <div className="mt-3 space-y-2">
          {readOnly ? input.notes && <p className="whitespace-pre-wrap break-words">{input.notes}</p>
            : <Field label="Notes"><textarea className={inputClass} rows={2} maxLength={5000} value={input.notes} onChange={event => update('notes', event.target.value)} /></Field>}
          {savedEntries.map((entry, index) => <p key={index}>{entry.title} · {money(entry.amount, line.currency)} · {entry.reason}</p>)}
        </div>
      </details>}
    </section>
    <section className={formSection}>
      <h4 className={sectionTitle}>Calculation summary</h4>
      <Metrics layout="compact" items={[
        ['Basic salary', money(line.basicSalary, line.currency)], ['Regular earned salary', amount(preview.regular)],
        ['Overtime payment', amount(preview.overtime)], ['Total additional payments', money(extra, line.currency)],
        ['Total deductions', amount(preview.manualDeductions)],
      ]} />
    </section>
    {readOnly && <SalaryPaymentDetails line={line} download={download} />}
  </PayrollForm>;
}

function SalaryPaymentDetails({ line, download }: { line: Line; download?: () => void }) {
  const payments = usePayroll<Payment[]>(`/periods/${line.period}/lines/${line.id}/payments`);
  return <section className={formSection}>
    <h4 className={sectionTitle}>Payment details</h4>
    {payments.data ? payments.data.length ? <ul className="divide-y divide-slate-100">
      {payments.data.map(payment => <li key={payment.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
        <span>{payment.method} · <time dateTime={payment.date}>{payment.date}</time></span>
        <strong className="tabular-nums">{money(payment.amount, payment.currency)}</strong>
      </li>)}
    </ul> : <p className="text-sm text-slate-600">No payments recorded.</p> : <Loading error={payments.error} retry={payments.retry} />}
    {download && <button type="button" className={secondary} onClick={download}>Salary slip PDF</button>}
  </section>;
}

export function SalaryPaymentForm({ line, close, saved }: FormProps & { line: Line }) {
  const [date, setDate] = useState(businessDate());
  const [method, setMethod] = useState('Cash');
  const remaining = (cents(line.payable) - cents(line.paid)) / 100;
  return <PayrollForm payment submitIcon={Wallet} title="Record salary payment" subtitle={`${line.name} / ${periodLabel(line.period)}`} onClose={close} submit="Confirm Payment" onSubmit={async () => {
    await payrollApi(`/periods/${line.period}/lines/${line.id}/payment`, 'POST', { revision: line.revision, date, method });
    saved();
  }}>
    <Metrics layout="compact" items={[
      ['Final payable salary', money(line.payable, line.currency)],
      ...(line.paid > 0 ? [['Amount to record', money(remaining, line.currency)] as [string, string]] : []),
    ]} />
    <div className={grid}>
      <Select label="Payment method" value={method} values={['Cash', 'Bank Transfer']} onChange={setMethod} />
      <Field label="Payment date"><input className={inputClass} required type="date" value={date} onChange={event => setDate(event.target.value)} /></Field>
    </div>
    <p className="text-sm text-slate-600">Confirm an external payment after it has been made.</p>
  </PayrollForm>;
}

