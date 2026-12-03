import { useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { MemberForm } from './forms';
import { designations, employmentLabels, money } from './model';
import type { Member, MembersResult } from './model';
import { Field, inputClass, payrollApi, PayrollForm, primary, Select, Status, Table, textButton } from './ui';

export function Initials({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
  const colors = ['bg-sky-100 text-sky-800', 'bg-orange-100 text-orange-800', 'bg-violet-100 text-violet-800', 'bg-teal-100 text-teal-800'];
  const color = colors[(initials.codePointAt(0) ?? 0) % colors.length];
  return <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold ${color}`}>{initials}</span>;
}

export function Members({ data, onSaved, onHistory }: { data: MembersResult; onSaved: () => void; onHistory: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [dialog, setDialog] = useState<{ action: 'add' | 'edit' | 'remove'; member?: Member }>();
  const close = () => setDialog(undefined);
  const member = dialog?.member;
  const roles = [...new Set([...designations, ...data.members.map(row => row.designation)])];
  const filtered = data.members.filter(row => row.name.toLowerCase().includes(search.trim().toLowerCase()) && (!role || row.designation === role));
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Search team"><span className="relative block">
          <Search size={15} className="absolute top-3 left-3 text-slate-400" />
          <input className={`${inputClass} pl-9`} type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Employee name" />
        </span></Field>
        <Select label="Role" value={role} values={roles} all="All roles" onChange={setRole} />
      </div>
      <button className={primary} onClick={() => setDialog({ action: 'add' })}><Plus size={16} /> Add team member</button>
    </div>
    <Table headers={['Employee name', 'Role', 'Employment type', 'Basic salary', 'Actions']} numeric={[3]}
      empty={data.members.length ? 'No team members match your search.' : 'Add an in-house employee or outsourced resource to get started.'}
      rows={filtered.map(row => ({ key: row.id, cells: [
        <div className="flex items-center gap-3"><Initials name={row.name} /><div className="whitespace-nowrap">
          <strong className="text-slate-950">{row.name}</strong><p className="text-xs text-slate-500">{row.employeeId}{row.status === 'Inactive' && ' / Inactive'}</p>
        </div></div>,
        row.designation, <Status value={employmentLabels[row.employment]} />,
        row.employment === 'Employee' ? <strong>{money(row.basicSalary, row.currency)}</strong> : <span aria-label="Not applicable">-</span>,
        <div className="flex items-center gap-3 whitespace-nowrap">
          <button className={textButton} onClick={() => onHistory(row.id)}>History</button>
          <button className={textButton} aria-label={`Edit ${row.name}`} onClick={() => setDialog({ action: 'edit', member: row })}><Pencil size={15} /></button>
          <button className="cursor-pointer rounded text-rose-600 hover:text-rose-800" aria-label={`Remove ${row.name}`}
            onClick={() => setDialog({ action: 'remove', member: row })}><Trash2 size={15} /></button>
        </div>,
      ] }))} />
    {dialog && dialog.action !== 'remove' && <MemberForm member={member} currency={data.currency} close={close} saved={onSaved} />}
    {dialog?.action === 'remove' && member && <PayrollForm title="Remove team member" submit="Remove member" onClose={close} onSubmit={async () => {
      await payrollApi(`/members/${member.id}`, 'DELETE', { revision: member.revision });
      onSaved();
    }}><p className="text-sm">Remove {member.name} from Team Management and future payroll runs? Past salary and payment records will still be available.</p></PayrollForm>}
  </div>;
}
