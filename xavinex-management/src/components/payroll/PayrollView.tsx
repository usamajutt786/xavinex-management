import { useState } from 'react';
import { businessDate } from '../../utils/formatters';
import { History } from './History';
import { Members } from './Members';
import { MonthlyCards, MonthlyDetail } from './Monthly';
import { Outsourced } from './Outsourced';
import Overview from './Overview';
import { Preferences } from './Preferences';
import { months, periodKey } from './model';
import type { MembersResult, PayrollSettings, PayrollTab, PeriodsResult } from './model';
import { Loading, Select, usePayroll } from './ui';
import './payroll.css';

export default function PayrollView({ company, tab, navigate }: { company: string; tab: PayrollTab; navigate: (tab: PayrollTab) => void }) {
  const today = businessDate();
  const currentYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(Number(today.slice(5, 7)));
  const [member, setMember] = useState('');
  const [revision, setRevision] = useState(0);
  const [localSettings, setLocalSettings] = useState<PayrollSettings>();
  const needsSettings = tab === 'payroll_monthly' || tab === 'payroll_history' || tab === 'payroll_settings';
  const result = usePayroll<PayrollSettings>(needsSettings && !localSettings ? '/settings' : null);
  const settings = localSettings ?? result.data;
  const period = periodKey(year, month);
  const showMonth = tab === 'payroll' || tab === 'payroll_outsourced';
  const showYear = showMonth || tab === 'payroll_monthly';
  const years = Array.from({ length: currentYear + 21 - 2000 }, (_, index) => String(currentYear + 20 - index));
  const saved = () => setRevision(value => value + 1);
  function openPeriod(id: string) {
    setYear(Number(id.slice(0, 4)));
    setMonth(Number(id.slice(5, 7)));
    navigate('payroll_monthly');
  }
  return <div className={`payroll-surface ${tab === 'payroll_monthly' ? 'space-y-3' : 'space-y-5'}`}>
    {showYear && <div className="flex flex-wrap justify-end gap-2">
      {showMonth && <Select label="Month" value={months[month - 1]} values={months} onChange={value => setMonth(months.indexOf(value) + 1)} />}
      <Select label="Year" value={String(year)} values={years.includes(String(year)) ? years : [String(year), ...years]} onChange={value => setYear(Number(value))} />
    </div>}
    {needsSettings && !settings && <Loading error={result.error} retry={result.retry} />}
    {tab === 'payroll' && <Overview year={year} month={month} revision={revision} />}
    {tab === 'payroll_monthly' && settings && <MonthlyWorkspace year={year} period={period} settings={settings} revision={revision} saved={saved} open={openPeriod} />}
    {tab === 'payroll_members' && <MemberView revision={revision} onSaved={saved} onHistory={id => { setMember(id); navigate('payroll_history'); }} />}
    {tab === 'payroll_history' && settings && <MemberView revision={revision} history={{ member, company: settings.companyName || company, onOpen: openPeriod }} />}
    {tab === 'payroll_outsourced' && <Outsourced period={period} revision={revision} saved={saved} />}
    {tab === 'payroll_settings' && settings && <Preferences settings={settings} saved={setLocalSettings} />}
  </div>;
}

function MonthlyWorkspace({ year, period, settings, revision, saved, open }: {
  year: number; period: string; settings: PayrollSettings; revision: number; saved: () => void; open: (id: string) => void;
}) {
  const result = usePayroll<PeriodsResult>(`/periods?year=${year}`, revision);
  if (!result.data) return <Loading error={result.error} retry={result.retry} />;
  return <>
    <MonthlyCards year={year} data={result.data} selected={period} onOpen={open} />
    <MonthlyDetail key={period} periodId={period} generated={result.data.periods.some(row => row.id === period)} settings={settings} revision={revision} onSaved={saved} />
  </>;
}

function MemberView({ revision, onSaved, onHistory, history }: {
  revision: number; onSaved?: () => void; onHistory?: (id: string) => void;
  history?: { member: string; company: string; onOpen: (id: string) => void };
}) {
  const result = usePayroll<MembersResult>('/members', revision);
  if (!result.data) return <Loading error={result.error} retry={result.retry} />;
  if (history) return <History key={history.member} initialMember={history.member} company={history.company} onOpen={history.onOpen}
    members={result.data.members} revision={revision} />;
  return onSaved && onHistory ? <Members data={result.data} onSaved={onSaved} onHistory={onHistory} /> : null;
}
