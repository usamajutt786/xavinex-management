import { useState } from 'react';
import { Calculator, CalendarDays, Download, Eye, Pencil, RefreshCw, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { downloadSlip, exportPayroll } from './exports';
import { GenerationForm, HoursForm, LineForm, SalaryPaymentForm } from './forms';
import { Initials } from './Members';
import { cents, money, months, periodKey, periodLabel, periodPaymentStatus } from './model';
import type { Line, PayrollSettings, Period, PeriodDetail, PeriodsResult } from './model';
import { Loading, panel, payrollApi, secondary, Status, Table, usePayroll } from './ui';

const outstanding = (period: Period) => (cents(period.summary.confirmedPayable) - cents(period.summary.paid)) / 100;
const metadata = 'text-[11px] leading-4 text-slate-500';

const actionButtonStyles = {
  calculate: 'border-blue-700 bg-blue-700 text-white shadow-xs hover:border-blue-800 hover:bg-blue-800 active:bg-blue-900',
  edit: 'border-sky-200 bg-white text-sky-800 hover:border-sky-300 hover:bg-sky-50 active:bg-sky-100',
  payment: 'border-emerald-700 bg-emerald-700 text-white shadow-xs hover:border-emerald-800 hover:bg-emerald-800 active:bg-emerald-900',
  details: 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50 active:bg-slate-100',
};

function SalaryAction({ variant, icon: Icon, children, onClick }: {
  variant: keyof typeof actionButtonStyles; icon: LucideIcon; children: string; onClick: () => void;
}) {
  return <button type="button" onClick={onClick}
    className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs leading-4 font-semibold motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 pointer-coarse:min-h-11 ${actionButtonStyles[variant]}`}>
    <Icon size={15} className="shrink-0" aria-hidden="true" />
    {children}
  </button>;
}

function SalaryActions({ line, onDetails, onPayment }: { line: Line; onDetails: () => void; onPayment: () => void }) {
  return <div className="payroll-salary-actions">
    {line.paymentStatus === 'Paid' ? <SalaryAction variant="details" icon={Eye} onClick={onDetails}>View details</SalaryAction>
      : line.calculated ? <>
        <SalaryAction variant="edit" icon={Pencil} onClick={onDetails}>Edit salary</SalaryAction>
        <SalaryAction variant="payment" icon={Wallet} onClick={onPayment}>Record payment</SalaryAction>
      </> : <SalaryAction variant="calculate" icon={Calculator} onClick={onDetails}>Calculate salary</SalaryAction>}
  </div>;
}

export function MonthlyCards({ year, data, selected, onOpen }: {
  year: number; data: PeriodsResult; selected: string; onOpen: (period: string) => void;
}) {
  const periods = new Map(data.periods.map(record => [record.id, record]));
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
    {months.map((name, index) => {
      const id = periodKey(year, index + 1);
      const record = periods.get(id);
      const active = id === selected;
      return <button key={id} aria-pressed={active} onClick={() => onOpen(id)}
        className={`${panel} payroll-month-card flex min-w-0 flex-col items-start gap-1 px-2.5 py-2 text-left transition-colors hover:border-sky-400 sm:px-3 ${active ? 'border-sky-500 ring-2 ring-sky-200' : ''}`}>
        <span className="flex items-center gap-1.5 text-[13px] leading-5 font-semibold text-slate-950">
          <CalendarDays size={13} className="shrink-0 text-sky-600" aria-hidden="true" />{name}
        </span>
        <Status value={record ? periodPaymentStatus(record) : 'Not Generated'} />
        {record && <>
          <span className="max-w-full break-words text-sm leading-5 font-bold text-slate-950 tabular-nums">
            {money(record.summary.confirmedPayable, record.currency)}
          </span>
          <span className={`${metadata} flex max-w-full flex-wrap gap-x-2 tabular-nums`}>
            <span className="max-w-full break-words">Paid {money(record.summary.paid, record.currency)}</span>
            <span className="max-w-full break-words">Pending {money(outstanding(record), record.currency)}</span>
          </span>
        </>}
      </button>;
    })}
  </div>;
}

export function MonthlyDetail({ periodId, generated, revision, settings, onSaved }: {
  periodId: string; generated: boolean; revision: number; settings: PayrollSettings; onSaved: () => void;
}) {
  const [generate, setGenerate] = useState(false);
  if (generated) return <GeneratedDetail periodId={periodId} revision={revision} settings={settings} onSaved={onSaved} />;
  return <section className={`${panel} flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4`}>
    <div>
      <h3 className="text-lg leading-tight font-bold">{periodLabel(periodId)}</h3>
      <p className={`mt-0.5 ${metadata}`}>Payroll has yet to be generated.</p>
    </div>
    <button className="cursor-pointer rounded-xl bg-[var(--payroll-orange)] px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-[var(--payroll-orange-light)]" onClick={() => setGenerate(true)}>Generate payroll</button>
    {generate && <GenerationForm period={periodId} multiplier={settings.multiplier} close={() => setGenerate(false)} saved={onSaved} />}
  </section>;
}

function GeneratedDetail({ periodId, revision, settings, onSaved }: {
  periodId: string; revision: number; settings: PayrollSettings; onSaved: () => void;
}) {
  const detail = usePayroll<PeriodDetail>(`/periods/${periodId}`, revision);
  if (!detail.data) return <Loading error={detail.error} retry={detail.retry} />;
  return <PeriodView data={detail.data} company={settings.companyName} onSaved={onSaved} />;
}

function PeriodView({ data, company, onSaved }: { data: PeriodDetail; company: string; onSaved: () => void }) {
  const { period, lines } = data;
  const [dialog, setDialog] = useState<{ kind: 'details' | 'payment'; line: Line } | { kind: 'hours' }>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => setDialog(undefined);
  const format = (amount: number) => money(amount, period.currency);
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The action could not be completed.'); }
    finally { setBusy(false); }
  }

  return <div className="space-y-3">
    <section className={`${panel} p-3.5 sm:p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-lg leading-tight font-bold tracking-tight">{periodLabel(period.id)}</h3>
            <Status value={periodPaymentStatus(period)} />
          </div>
          <p className={`mt-0.5 ${metadata}`}>
            {period.expectedHours} expected working hours <span aria-hidden="true">•</span> {period.summary.calculatedCount} of {period.summary.members} salaries calculated
          </p>
        </div>
        <div className="payroll-month-toolbar flex flex-wrap gap-1.5">
          <button className={secondary} onClick={() => setDialog({ kind: 'hours' })}>Update expected hours</button>
          <button className={secondary} disabled={busy} onClick={() => void perform(async () => {
            const { added } = await payrollApi<{ added: number }>(`/periods/${period.id}/sync`, 'POST', {});
            setNotice(added ? `${added} ${added === 1 ? 'employee' : 'employees'} added to payroll.` : 'All eligible employees are already included.');
            onSaved();
          })}><RefreshCw size={15} /> Sync employees</button>
          <button className={secondary} disabled={busy} onClick={() => void perform(() => exportPayroll(period, lines, 'csv'))}>Export CSV</button>
          <button className={secondary} disabled={busy} onClick={() => void perform(() => exportPayroll(period, lines, 'xlsx'))}><Download size={15} /> Export Excel</button>
        </div>
      </div>
      <dl className="mt-2.5 grid grid-cols-3 gap-x-2 rounded-lg bg-slate-50 px-2.5 py-2 sm:gap-x-4 sm:px-3">
        {[
          ['Calculated payroll', format(period.summary.confirmedPayable)],
          ['Paid', format(period.summary.paid)],
          ['Pending', format(outstanding(period))],
        ].map(([label, amount]) => <div key={label} className="flex min-w-0 flex-col justify-end">
          <dt className={metadata}>{label}</dt>
          <dd className="break-words text-xs leading-5 font-semibold text-slate-950 tabular-nums sm:text-sm">{amount}</dd>
        </div>)}
      </dl>
    </section>
    {notice && <p role="status" className="px-0.5 text-[11px] leading-4 text-emerald-800">{notice}</p>}
    {error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</p>}
    <Table stackOnMobile headers={['Employee name', 'Role', 'Basic salary', 'Calculated salary', 'Calculation status', 'Payment status', 'Actions']} numeric={[2, 3]}
      rows={lines.map(line => ({ key: line.id, cells: [
        <span className="flex min-w-28 items-center gap-2.5"><Initials name={line.name} />
          <strong className="min-w-0 font-semibold break-words text-slate-900">{line.name}</strong>
        </span>,
        line.designation, <span className="font-medium text-slate-700">{format(line.basicSalary)}</span>,
        line.calculated ? <strong className="font-semibold text-slate-950">{format(line.payable)}</strong> : <span className="text-slate-400">—</span>,
        <Status value={line.calculated ? 'Calculated' : 'Pending'} />, <Status value={line.paymentStatus} />,
        <SalaryActions line={line} onDetails={() => setDialog({ kind: 'details', line })}
          onPayment={() => setDialog({ kind: 'payment', line })} />,
      ] }))} />
    {dialog?.kind === 'hours' && <HoursForm period={period} close={close} saved={onSaved} />}
    {dialog?.kind === 'details' && <LineForm line={dialog.line} readOnly={dialog.line.paymentStatus === 'Paid'} close={close} saved={onSaved}
      download={() => void perform(() => downloadSlip(dialog.line, company))} />}
    {dialog?.kind === 'payment' && <SalaryPaymentForm line={dialog.line} close={close} saved={onSaved} />}
  </div>;
}
