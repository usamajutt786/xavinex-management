import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { api } from '../../api';
import { Modal } from '../common/Modal';

export const panel = 'rounded-2xl border border-slate-200 bg-white shadow-sm';
export const inputClass = 'w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100';
const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer';
export const primary = `${button} bg-[var(--payroll-orange)] text-slate-950 shadow-sm hover:bg-[var(--payroll-orange-light)]`;
export const confirmButton = `${button} bg-[var(--payroll-green)] text-slate-950 hover:brightness-95`;
export const secondary = `${button} border border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50`;
export const textButton = 'rounded-md font-semibold text-blue-700 hover:underline cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50';
export const filterPanel = `${panel} grid gap-3 p-4 sm:gap-4 sm:p-5`;
export const formSection = 'space-y-3 rounded-xl border border-slate-200 p-3 sm:p-4';

export const payrollApi = <T,>(path: string, method = 'GET', body?: unknown) =>
  api<T>(`/payroll${path}`, method, body, method !== 'GET');

export function usePayroll<T>(path: string | null, revision = 0) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path) return;
    let active = true;
    payrollApi<T>(path).then(data => { if (active) setState({ path, data }); })
      .catch(error => {
        if (active) setState({ path, error: error instanceof Error ? error.message : 'Payroll data could not load.' });
      });
    return () => { active = false; };
  }, [path, revision, attempt]);
  return { data: state?.path === path ? state.data : undefined, error: state?.path === path ? state.error : undefined,
    retry: () => { setState(undefined); setAttempt(value => value + 1); } };
}
export function Loading({ error, retry }: { error?: string; retry: () => void }) {
  return error ? <div className={`${panel} flex flex-wrap items-center justify-between gap-3 p-4`} role="alert">
    <span className="text-sm text-red-700">{error}</span><button className={secondary} onClick={retry}>Retry</button>
  </div> : <p className={`${panel} flex items-center gap-2 p-5 text-sm text-slate-600`} role="status">
    <LoaderCircle size={16} className="motion-safe:animate-spin text-blue-600" aria-hidden="true" /> Loading payroll…
  </p>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-0 space-y-1.5 text-xs font-semibold text-slate-700"><span>{label}</span>{children}</label>;
}
export function Select({ label, value, values, onChange, all }: {
  label: string; value: string; values: readonly string[]; onChange: (value: string) => void; all?: string;
}) {
  return <Field label={label}><select className={inputClass} value={value} onChange={event => onChange(event.target.value)}>
    {all && <option value="">{all}</option>}
    {values.map(option => <option key={option}>{option}</option>)}
  </select></Field>;
}
export function NumberField({ label, value, onChange, min = 0, max, step = '0.01', optional = false }: {
  label: string; value: number; onChange: (value: number) => void; min?: number | string; max?: number; step?: string; optional?: boolean;
}) {
  return <Field label={label}><input className={inputClass} required={!optional} type="number" min={min} max={max} step={step}
    value={Number.isNaN(value) ? '' : value} onChange={event => onChange(event.target.valueAsNumber)} /></Field>;
}
export function Status({ value }: { value: string }) {
  const tone = {
    Active: 'bg-emerald-50 text-emerald-700', Paid: 'bg-emerald-50 text-emerald-700',
    'Fully Paid': 'bg-emerald-50 text-emerald-700', Calculated: 'bg-blue-50 text-blue-700',
    Pending: 'bg-orange-50 text-orange-800', 'In Progress': 'bg-blue-50 text-blue-700',
    'Xavinex Employee (In-House)': 'bg-sky-50 text-sky-800', 'Outsourced Resource': 'bg-orange-50 text-orange-800',
    'Partially Paid': 'bg-amber-50 text-amber-800', Draft: 'bg-amber-50 text-amber-800',
    Finalized: 'bg-blue-50 text-blue-700', Unpaid: 'bg-rose-50 text-rose-700',
  }[value] || 'bg-slate-100 text-slate-600';
  return <span data-payroll-status={value} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${tone}`}>
    <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />{value}
  </span>;
}
export function Metrics({ items, layout = 'grid', highlight }: {
  items: [string, ReactNode][]; layout?: 'grid' | 'compact' | 'summary'; highlight?: string;
}) {
  const columns = layout === 'grid' ? 'sm:grid-cols-3 xl:grid-cols-4' : 'sm:grid-cols-3';
  const compact = layout === 'compact';
  return <dl className={`grid grid-cols-2 gap-3 ${columns} ${compact ? 'rounded-xl bg-slate-50 p-3 sm:p-4' : ''}`}>
    {items.map(([label, value]) => <div className={`min-w-0 ${compact ? 'p-1' : `${panel} p-4 sm:p-5`} ${label === highlight ? 'bg-blue-50 border-blue-200' : ''}`} key={label}>
      <dt className="text-xs font-semibold leading-5 text-slate-600">{label}</dt>
      <dd className={`mt-1 break-words font-bold tracking-tight tabular-nums ${compact ? 'text-sm' : 'text-lg sm:text-xl'} ${label === highlight ? 'text-blue-800' : 'text-slate-900'}`}>{value}</dd>
    </div>)}
  </dl>;
}
export function Table({ headers, rows, empty = 'No matching records.', numeric = [], pinFirst = false, stackOnMobile = false }: {
  headers: string[]; rows: { key: string; cells: ReactNode[] }[]; empty?: string;
  numeric?: number[]; pinFirst?: boolean; stackOnMobile?: boolean;
}) {
  const alignment = (index: number) => numeric.includes(index) ? 'whitespace-nowrap text-right tabular-nums' : '';
  const pinned = (index: number) => pinFirst && index === 0 ? 'sm:sticky sm:left-0 sm:z-10 sm:border-r sm:border-slate-100' : '';
  return <div className={`${panel} overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${stackOnMobile ? 'payroll-salary-table' : ''}`} tabIndex={0} role="region" aria-label="Payroll data table">
    <table className={`w-full border-separate border-spacing-0 text-left text-sm ${stackOnMobile ? 'payroll-stacked-table' : ''}`}>
      <thead className="text-slate-600"><tr>
        {headers.map((header, index) => <th key={header} scope="col" className={`whitespace-nowrap border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold ${alignment(index)} ${pinned(index)}`}>{header}</th>)}
      </tr></thead>
      <tbody className="text-slate-700">
        {rows.map(row => <tr key={row.key} className="group even:bg-slate-50/50 hover:bg-sky-50 focus-within:bg-slate-50">
          {row.cells.map((value, index) => <td key={index} data-label={headers[index]} className={`border-b border-slate-100 px-4 py-3.5 align-middle group-last:border-b-0 ${alignment(index)} ${pinned(index)} ${pinFirst && index === 0 ? 'bg-white group-hover:bg-slate-50 group-focus-within:bg-slate-50' : ''}`}>{value}</td>)}
        </tr>)}
        {!rows.length && <tr><td colSpan={headers.length} className="p-8 text-center text-sm text-slate-600">{empty}</td></tr>}
      </tbody>
    </table>
  </div>;
}
export function PayrollForm({ title, subtitle, onClose, onSubmit, submit, submitIcon, children, wide, summary, readOnly = false, payment = false }: {
  title: string; subtitle?: string; onClose: () => void; onSubmit: () => Promise<void>; submit: string;
  children: ReactNode; wide?: boolean; summary?: ReactNode; readOnly?: boolean; payment?: boolean; submitIcon?: LucideIcon;
}) {
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const SubmitIcon = submitIcon && (busy ? LoaderCircle : submitIcon);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (locked.current || readOnly) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try { await onSubmit(); onClose(); }
    catch (error) { setError(error instanceof Error ? error.message : 'Unable to save payroll'); }
    finally { locked.current = false; setBusy(false); }
  }
  return <Modal isOpen onClose={() => { if (!locked.current) onClose(); }} title={title} subtitle={subtitle} maxWidth={wide ? '3xl' : 'lg'}>
    <form className="space-y-4" onSubmit={save}>
      <fieldset className="space-y-4" disabled={busy}>{children}</fieldset>
      <div className="sticky -bottom-6 z-10 -mx-6 space-y-2 border-t border-slate-200 bg-white px-6 pt-3 pb-2">
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {summary && <div className="w-full grow sm:w-auto">{summary}</div>}
          <button type="button" disabled={busy} onClick={onClose} className={secondary}>{readOnly ? 'Close' : 'Cancel'}</button>
          {!readOnly && <button type="submit" disabled={busy} aria-busy={submitIcon ? busy : undefined} className={payment ? confirmButton : primary}>
            {SubmitIcon && <SubmitIcon size={16} className={busy ? 'motion-safe:animate-spin' : undefined} aria-hidden="true" />}
            {busy ? 'Saving…' : submit}
          </button>}
        </div>
      </div>
    </form>
  </Modal>;
}
