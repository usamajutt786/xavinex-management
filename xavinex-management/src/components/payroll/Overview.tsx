import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Banknote, BriefcaseBusiness, CircleDollarSign, Wallet } from 'lucide-react';
import { cents, money, months } from './model';
import type { Currency, Dashboard } from './model';
import { Metrics, panel, usePayroll, Loading } from './ui';

const colors = ['#00AEEF', '#FF6600', '#22C55E', '#8B5CF6'];
type ChartPoint = { name: string; [key: string]: number | string };
type Series = { key: string; label: string };
function Chart({ title, data, series, currency, trend = false }: {
  title: string; data: ChartPoint[]; series: Series[]; currency?: Currency; trend?: boolean;
}) {
  const axis = (value: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  const axes = <>
    <CartesianGrid stroke="var(--payroll-grid)" strokeDasharray="4 4" vertical={false} />
    <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--payroll-muted)' }} tickLine={false} axisLine={false} interval={0} />
    <YAxis tickFormatter={axis} width={43} tick={{ fontSize: 11, fill: 'var(--payroll-muted)' }} tickLine={false} axisLine={false} allowDecimals={Boolean(currency)} />
    <Tooltip formatter={value => currency ? money(Number(value), currency) : Number(value)}
      contentStyle={{ background: 'var(--payroll-surface)', color: 'var(--payroll-text)', border: '1px solid var(--payroll-grid)', borderRadius: 12 }} />
    {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
  </>;
  return <section className={`${panel} min-w-0 space-y-4 p-4 sm:p-5`}>
    <h3 className="text-sm font-bold text-slate-950">{title}</h3>
    <div className="h-56 min-w-0" role="group" aria-label={title}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        {trend ? <LineChart data={data} margin={{ right: 10 }}>{axes}
          {series.map(({ key, label }, index) => <Line key={key} name={label} dataKey={key} stroke={colors[index]} strokeWidth={2.5} isAnimationActive={false} dot={{ r: 2.5 }} activeDot={{ r: 5 }} />)}
        </LineChart> : <BarChart data={data} margin={{ right: 10 }}>{axes}
          {series.map(({ key, label }, index) => <Bar key={key} name={label} dataKey={key} fill={colors[index]} radius={[4, 4, 0, 0]} isAnimationActive={false} maxBarSize={38} />)}
        </BarChart>}
      </ResponsiveContainer>
    </div>
  </section>;
}

export default function Overview({ year, month, revision }: { year: number; month: number; revision: number }) {
  const result = usePayroll<Dashboard>(`/dashboard?year=${year}`, revision);
  if (!result.data) return <Loading error={result.error} retry={result.retry} />;
  const data = result.data;
  const currency = data.currency;
  const row = data.months[month - 1];
  const prior = data.months[month - 2] ?? data.previousDecember;
  const paid = (item: Pick<typeof row, 'salaryPaid' | 'outsourcedPaid'>) => cents(item.salaryPaid) + cents(item.outsourcedPaid);
  const cash = paid(row);
  const change = cash - paid(prior);
  const percent = paid(prior) ? change / paid(prior) * 100 : null;
  const annual = data.months.reduce((sum, item) => sum + paid(item), 0) / 100;
  const format = (value: number) => money(value, data.currency);
  const yearSeries = data.months.map((item, i) => ({
    name: months[i].slice(0, 3), salary: item.salaryPaid, outsourced: item.outsourcedPaid, total: paid(item) / 100,
  }));
  const roles = [...new Set([...Object.keys(row.byDesignation), ...data.workforce.map(item => item.designation)])];
  const roleCost = roles.map(name => ({ name: name.replace('Project Manager', 'PM').replace('Business Development (BD)', 'BD')
    .replace('Quality Assurance (QA)', 'QA').replace('QA & Tester', 'QA / Test').replace('Administration', 'Admin'),
    salary: row.byDesignation[name as keyof typeof row.byDesignation] ?? 0,
    count: data.workforce.filter(item => item.designation === name).length,
  }));
  const isEmpty = !data.months.some(item => item.payable || item.salaryPaid || item.outsourcedPaid || item.waitingCount || item.paidCount);
  const kpis = [
    { label: 'Total HR expenditure', value: cash / 100, detail: change ? `${percent === null ? format(Math.abs(change)) : Math.abs(percent).toFixed(1) + '%'} ${change > 0 ? 'higher' : 'lower'} than prior month` : 'No change from prior month',
      Icon: change < 0 ? ArrowDownRight : ArrowUpRight, tone: 'bg-[#102A3A] text-white border-[#102A3A]', icon: 'bg-white/12 text-[#66D0FF]' },
    { label: 'Total monthly payroll', value: row.payable, detail: 'Confirmed salary liabilities', Icon: Wallet, tone: 'bg-sky-50 border-sky-200 text-sky-950', icon: 'bg-sky-100 text-sky-800' },
    { label: 'In-house salary expense', value: row.salaryPaid, detail: 'Salary payments made', Icon: Banknote, tone: 'bg-white border-slate-200 text-slate-950', icon: 'bg-emerald-100 text-emerald-800' },
    { label: 'Outsourced payments', value: row.outsourcedPaid, detail: 'Project payments made', Icon: BriefcaseBusiness, tone: 'bg-orange-50 border-orange-200 text-orange-950', icon: 'bg-orange-100 text-orange-800' },
  ];
  return <div className="space-y-5">
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {kpis.map(({ label, value, detail, Icon, tone, icon }) => <article key={label} className={`min-w-0 space-y-2 rounded-2xl border p-3.5 shadow-sm sm:p-4 ${tone}`}>
        <span className={`grid size-8 place-items-center rounded-xl ${icon}`}><Icon size={16} aria-hidden="true" /></span>
        <h3 className="text-xs font-semibold">{label}</h3>
        <p className="break-words text-lg font-bold tracking-tight tabular-nums sm:text-2xl">{format(value)}</p>
        <p className="text-xs opacity-80">{detail}</p>
      </article>)}
    </div>
    <section className={`${panel} flex flex-wrap items-center justify-between gap-2 px-5 py-3`}>
      <div className="flex items-center gap-3"><CircleDollarSign size={19} className="text-sky-600" /><div>
        <h3 className="text-sm font-bold text-slate-950">Annual HR expenditure</h3><p className="text-xs text-slate-600">{year} / actual payments</p>
      </div></div><strong className="text-lg tabular-nums">{format(annual)}</strong>
    </section>
    {isEmpty && <p className={`${panel} px-5 py-4 text-sm text-slate-600`}>Generate a monthly payroll or record an outsourced payment to see expenditure for {year}.</p>}
    <div className="grid gap-4 xl:grid-cols-2">
      <Chart title="Monthly HR expenditure" data={yearSeries} currency={currency} trend series={[
        { key: 'total', label: 'Total paid' }, { key: 'outsourced', label: 'Outsourced' },
      ]} />
      <Chart title="In-house and outsourced expenditure" data={yearSeries} currency={currency} series={[
        { key: 'salary', label: 'Salaries paid' }, { key: 'outsourced', label: 'Outsourced paid' },
      ]} />
    </div>
    <Metrics items={[
      ['Overtime expense', format(row.overtime)], ['Bonuses and incentives', format(row.bonuses)],
      ['Reimbursements', format(row.reimbursement + row.subscription)], ['Total deductions', format(row.manualDeductions)],
      ['Total paid amount', format(cash / 100)], ['Total unpaid amount', format(row.outstanding)],
      ['Employees paid', row.paidCount], ['Employees awaiting payment', row.waitingCount],
    ]} />
    <div className="grid gap-4 xl:grid-cols-2">
      <Chart title="Salary components" currency={currency} data={[
        { name: 'Regular pay', cost: row.regular }, { name: 'Overtime', cost: row.overtime },
        { name: 'Bonuses', cost: row.bonuses }, { name: 'Extra pay', cost: row.extra },
      ]} series={[{ key: 'cost', label: 'Amount' }]} />
      <Chart title="Paid and unpaid salaries for this payroll month" currency={currency} data={[
        { name: 'Salary', paid: row.paid, unpaid: row.outstanding },
      ]} series={[{ key: 'paid', label: 'Paid' }, { key: 'unpaid', label: 'Unpaid' }]} />
      <Chart title="Confirmed salary expenditure by role" currency={currency} data={roleCost} series={[{ key: 'salary', label: 'Salary' }]} />
      <Chart title="Active workforce by role" data={roleCost} series={[{ key: 'count', label: 'Headcount' }]} />
      <Chart title="In-house and outsourced workforce" data={[
        { name: 'In-house', count: data.workforce.filter(item => item.employment === 'Employee').length },
        { name: 'Outsourced', count: data.workforce.filter(item => item.employment === 'Outsourced').length },
      ]} series={[{ key: 'count', label: 'Headcount' }]} />
    </div>
  </div>;
}
