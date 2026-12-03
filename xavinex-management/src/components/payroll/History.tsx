import { useState } from 'react';
import { downloadSlip } from './exports';
import { cents, designations, money, months, periodLabel } from './model';
import type { Line, Member, Payment } from './model';
import { Field, filterPanel, inputClass, Loading, secondary, Select, Status, Table, textButton, usePayroll } from './ui';

export function History({ members, initialMember, company, revision, onOpen }: {
  members: Member[]; initialMember: string; company: string; revision: number; onOpen: (period: string) => void;
}) {
  const [mode, setMode] = useState(initialMember ? 'Salary history' : 'Payments');
  const [memberId, setMember] = useState(initialMember);
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');
  const [designation, setDesignation] = useState('');
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');
  const salary = mode === 'Salary history';
  const query = new URLSearchParams({ offset: String(offset) });
  if (memberId) query.set('memberId', memberId);
  if (year) query.set('year', year);
  if (month) query.set('month', String(months.indexOf(month) + 1));
  if (designation) query.set('designation', designation);
  const records = usePayroll<{ items: (Line | Payment)[]; hasMore: boolean }>(`/${salary ? 'history' : 'payments'}?${query}`, revision);
  const change = (setter: (value: string) => void) => (value: string) => { setOffset(0); setter(value); };
  async function slip(line: Line) {
    setError('');
    setExporting(line.id);
    try { await downloadSlip(line, company); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to download the salary slip.'); }
    finally { setExporting(''); }
  }
  const periodLink = (period: string) => <button className={`${textButton} whitespace-nowrap`} onClick={() => onOpen(period)}>{periodLabel(period)}</button>;
  return <div className="space-y-4">
    <div className="inline-flex gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1" role="group" aria-label="History type">
      {['Payments', 'Salary history'].map(value => <button key={value} aria-pressed={mode === value}
        className={`rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-blue-600 ${mode === value ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
        onClick={() => change(setMode)(value)}>{value}</button>)}
    </div>
    <div className={`${filterPanel} sm:grid-cols-2 xl:grid-cols-4`}>
      <Field label="Member"><select className={inputClass} value={memberId} onChange={event => change(setMember)(event.target.value)}>
        <option value="">All members</option>
        {memberId && !members.some(row => row.id === memberId) && <option value={memberId}>Previous team member</option>}
        {members.map(member => <option value={member.id} key={member.id}>{member.name} ({member.employeeId})</option>)}
      </select></Field>
      <Field label="Year"><input type="number" min={2000} max={9999} className={inputClass} value={year}
        placeholder="All years" onChange={event => change(setYear)(event.target.value)} /></Field>
      <Select label="Month" value={month} values={months} onChange={change(setMonth)} all="All months" />
      <Select label="Designation" value={designation} values={designations} onChange={change(setDesignation)} all="All designations" />
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {records.data ? <>
      {salary ? <Table numeric={[3, 4, 5, 6, 7]} headers={['Period', 'Member', 'Designation', 'Basic salary', 'Expected hours', 'Overtime multiplier', 'Payable', 'Paid', 'Calculation status', 'Payment status', 'Actions']}
        empty="No salary records match the selected filters."
        rows={(records.data.items as Line[]).map(line => ({
          key: line.id, cells: [
            periodLink(line.period), <div className="min-w-24"><strong>{line.name}</strong><div className="text-slate-500">{line.employeeId}</div></div>,
            line.designation, money(line.basicSalary, line.currency), line.expectedHours, `${line.multiplier}×`,
            line.calculated ? money(line.payable, line.currency) : '—', money(line.paid, line.currency), <Status value={line.calculated ? 'Calculated' : 'Pending'} />, <Status value={line.paymentStatus} />,
            line.calculated ? <button className={`${textButton} whitespace-nowrap`} disabled={Boolean(exporting)} onClick={() => void slip(line)}>Salary slip PDF</button> : '—',
          ],
        }))} /> : <Table numeric={[4, 5, 6, 7]} headers={['Payment date', 'Period', 'Member', 'Designation', 'Payable', 'Payment amount', 'Paid to date', 'Remaining', 'Payment status', 'Method', 'Reference', 'Notes']}
        empty="No payments match the selected filters."
        rows={(records.data.items as Payment[]).map(payment => ({
          key: payment.id, cells: [
            <span className="whitespace-nowrap">{payment.date}</span>, periodLink(payment.period),
            <div className="min-w-24"><strong>{payment.name}</strong><div className="text-slate-500">{payment.employeeId}</div></div>,
            payment.designation, money(payment.payable, payment.currency), money(payment.amount, payment.currency),
            money(payment.paid, payment.currency), money(payment.remaining, payment.currency), <Status value={payment.paymentStatus} />,
            payment.method, payment.reference, <span className="break-words">{payment.notes || '—'}</span>,
          ],
        }))} />}
      {(offset > 0 || records.data.hasMore) && <div className="flex justify-end gap-2">
        <button className={secondary} disabled={!offset} onClick={() => setOffset(offset - 50)}>Previous</button>
        <button className={secondary} disabled={!records.data.hasMore} onClick={() => setOffset(offset + 50)}>Next</button>
      </div>}
    </> : <Loading error={records.error} retry={records.retry} />}
  </div>;
}
