import { useState } from 'react';
import { Plus } from 'lucide-react';
import { businessDate } from '../../utils/formatters';
import { Initials } from './Members';
import { cents, money, periodLabel } from './model';
import type { Currency, MembersResult, OutsourcedPayment } from './model';
import { Field, inputClass, Loading, NumberField, panel, payrollApi, PayrollForm, primary, Select, Status, Table, textButton, usePayroll } from './ui';

export function Outsourced({ period, revision, saved }: {
  period: string; revision: number; saved: () => void;
}) {
  const records = usePayroll<{ pending: OutsourcedPayment[]; paid: OutsourcedPayment[] }>(`/outsourced?period=${period}`, revision);
  const members = usePayroll<MembersResult>('/members', revision);
  const [dialog, setDialog] = useState<'add' | OutsourcedPayment>();
  const close = () => setDialog(undefined);
  const resources = members.data?.members.filter(member => member.employment === 'Outsourced' && member.status === 'Active') ?? [];
  if (!records.data) return <Loading error={records.error} retry={records.retry} />;

  function table(items: OutsourcedPayment[], paid: boolean) {
    return <Table headers={['Resource name', 'Project name', 'Payment amount', 'Payment status', 'Payment method', 'Payment date', 'Actions']}
      numeric={[2]} empty={paid ? 'No outsourced payments recorded for this month.' : 'No pending outsourced payments.'}
      rows={items.map(row => ({ key: row.id, cells: [
        <span className="flex items-center gap-2 whitespace-nowrap"><Initials name={row.name} /><strong>{row.name}</strong></span>,
        <div><strong>{row.project}</strong>{row.notes && <p className="mt-0.5 max-w-80 break-words text-xs text-slate-500">{row.notes}</p>}</div>,
        <strong>{money(row.amount, row.currency)}</strong>, <Status value={row.payment ? 'Paid' : 'Unpaid'} />,
        row.payment?.method ?? '-', row.payment?.date ?? '-',
        row.payment ? '-' : <button className={textButton} onClick={() => setDialog(row)}>Record payment</button>,
      ] }))} />;
  }

  const totals = new Map<Currency, number>();
  for (const row of records.data.paid) totals.set(row.currency, (totals.get(row.currency) ?? 0) + cents(row.amount));
  return <div className="space-y-5">
    <section className={`${panel} flex flex-wrap items-center justify-between gap-3 p-5`}>
      <div><p className="text-sm text-slate-600">Outsourced expenditure in {periodLabel(period)}</p>
        <p className="mt-1 text-xl font-bold">{records.data.paid.length ? [...totals].map(([currency, value]) => money(value / 100, currency)).join(' / ') : money(0)}</p></div>
      <button className={primary} disabled={!resources.length} onClick={() => setDialog('add')}><Plus size={16} /> Add payment</button>
      {members.data && !resources.length && <p className="w-full text-sm text-slate-600">Add an outsourced resource in Team Management to create a payment.</p>}
      {members.error && <Loading error={members.error} retry={members.retry} />}
    </section>
    <section className="space-y-2"><h3 className="font-semibold">Pending obligations</h3>{table(records.data.pending, false)}</section>
    <section className="space-y-2"><h3 className="font-semibold">Payments made in {periodLabel(period)}</h3>{table(records.data.paid, true)}</section>
    {dialog === 'add' && <OutsourceForm resources={resources} close={close} saved={saved} />}
    {dialog && dialog !== 'add' && <Settlement row={dialog} close={close} saved={saved} />}
  </div>;
}

function OutsourceForm({ resources, close, saved }: {
  resources: MembersResult['members']; close: () => void; saved: () => void;
}) {
  const [memberId, setMemberId] = useState('');
  const [project, setProject] = useState('');
  const [amount, setAmount] = useState(NaN);
  const [notes, setNotes] = useState('');
  return <PayrollForm title="Add outsourced payment" onClose={close} submit="Save payment" onSubmit={async () => {
    await payrollApi('/outsourced', 'POST', { memberId, project, amount, notes });
    saved();
  }}>
    <Field label="Outsourced team member"><select className={inputClass} required value={memberId} onChange={event => setMemberId(event.target.value)}>
      <option value="">Select a resource</option>{resources.map(resource => <option value={resource.id} key={resource.id}>{resource.name} ({resource.employeeId})</option>)}
    </select></Field>
    <Field label="Project name"><input className={inputClass} required maxLength={200} value={project} onChange={event => setProject(event.target.value)} /></Field>
    <NumberField label="Payment amount (PKR)" value={amount} onChange={setAmount} min={0.01} />
    <Field label="Description or notes (optional)"><textarea className={inputClass} rows={3} maxLength={5000} value={notes} onChange={event => setNotes(event.target.value)} /></Field>
  </PayrollForm>;
}

function Settlement({ row, close, saved }: { row: OutsourcedPayment; close: () => void; saved: () => void }) {
  const [date, setDate] = useState(businessDate());
  const [method, setMethod] = useState('Bank Transfer');
  return <PayrollForm payment title="Record outsourced payment" subtitle={row.name} onClose={close} submit="Confirm payment" onSubmit={async () => {
    await payrollApi(`/outsourced/${row.id}/payment`, 'POST', { revision: row.revision, date, method });
    saved();
  }}>
    <p className="rounded-xl bg-sky-50 p-3 text-sm text-sky-900">{row.project} <strong className="ml-2">{money(row.amount, row.currency)}</strong></p>
    <Select label="Payment method" value={method} values={['Bank Transfer', 'Cash']} onChange={setMethod} />
    <Field label="Payment date"><input className={inputClass} required type="date" value={date} onChange={event => setDate(event.target.value)} /></Field>
  </PayrollForm>;
}
