import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatTaka } from '@/lib/money';
import { GROUP_COLOR, GROUP_LABEL } from '@/lib/labels';
import { dayKey } from '@/lib/utils';
import type { BudgetGroup, BudgetReport, Category, Expense, MemberFinancials } from '@/lib/types';

const axis = { fontSize: 11, fill: 'rgb(var(--muted))' };
const tk = (p: number) => formatTaka(p, { compact: true });
const tipStyle = { contentStyle: { background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', borderRadius: 12, fontSize: 13, color: 'rgb(var(--text))' } };

function effectiveGroup(e: Expense, cats: Map<string, Category>): BudgetGroup {
  return (e.subcategory_id && cats.get(e.subcategory_id)?.budget_group) || cats.get(e.category_id)?.budget_group || 'miscellaneous';
}

export function useCategoryTotals(expenses: Expense[] | undefined, categories: Category[] | undefined) {
  return useMemo(() => {
    const cats = new Map((categories ?? []).map((c) => [c.id, c]));
    const totals = new Map<BudgetGroup, number>();
    for (const e of expenses ?? []) if (e.status === 'approved') {
      const g = effectiveGroup(e, cats);
      totals.set(g, (totals.get(g) ?? 0) + e.amount_paisa);
    }
    return [...totals.entries()].map(([group, value]) => ({ group, name: GROUP_LABEL[group], value, color: GROUP_COLOR[group] })).sort((a, b) => b.value - a.value);
  }, [expenses, categories]);
}

export function CategoryDonut({ data }: { data: { name: string; value: number; color: string }[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[180px_1fr]">
      <div className="relative mx-auto h-[180px] w-[180px]">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={84} paddingAngle={2} stroke="none" isAnimationActive={false}>
              {data.map((d) => <Cell key={d.name} fill={d.color} />)}
            </Pie>
            <Tooltip formatter={(v: number) => formatTaka(v)} {...tipStyle} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div><p className="text-xs muted">Spent</p><p className="font-display text-lg font-bold money">{tk(total)}</p></div>
        </div>
      </div>
      <ul className="space-y-1.5 text-sm">
        {data.map((d) => (
          <li key={d.name} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: d.color }} aria-hidden />
            <span className="flex-1">{d.name}</span>
            <span className="money font-semibold">{formatTaka(d.value)}</span>
            <span className="w-10 text-right text-xs muted">{total ? Math.round((d.value * 100) / total) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DailySpendChart({ expenses }: { expenses: Expense[] }) {
  const data = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const e of expenses) if (e.status === 'approved') byDay.set(dayKey(e.spent_at), (byDay.get(dayKey(e.spent_at)) ?? 0) + e.amount_paisa);
    let cum = 0;
    return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => {
      cum += v;
      return { day: day.slice(5), spent: v, cumulative: cum };
    });
  }, [expenses]);
  if (!data.length) return null;
  return (
    <div className="h-56">
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ left: -8, right: 4, top: 8 }}>
          <CartesianGrid stroke="rgb(var(--line))" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="day" tick={axis} tickLine={false} axisLine={false} />
          <YAxis yAxisId="l" tick={axis} tickFormatter={tk} tickLine={false} axisLine={false} width={52} />
          
          <Tooltip formatter={(v: number, n) => [formatTaka(v), n === 'spent' ? 'Spent that day' : 'Cumulative']} {...tipStyle} />
          <Bar yAxisId="l" dataKey="spent" fill="#2BC4B4" radius={[6, 6, 0, 0]} maxBarSize={28} />
          <Line yAxisId="l" dataKey="cumulative" stroke="#F5B83D" strokeWidth={2.5} dot={false} type="monotone" />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CollectionChart({ members }: { members: MemberFinancials[] }) {
  const data = members.filter((m) => m.participation_status !== 'withdrawn').map((m) => ({
    name: m.display_name, paid: m.contributed_paisa, pending: m.pending_paisa, left: Math.max(0, m.target_paisa - m.contributed_paisa - m.pending_paisa),
  }));
  return (
    <div style={{ height: Math.max(160, data.length * 30) }}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 8 }} barSize={14}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="name" tick={axis} tickLine={false} axisLine={false} width={72} />
          <Tooltip formatter={(v: number, n) => [formatTaka(v), n === 'paid' ? 'Confirmed' : n === 'pending' ? 'Pending' : 'Still to pay']} {...tipStyle} cursor={{ fill: 'rgb(var(--surface-2))' }} />
          <Bar dataKey="paid" stackId="a" fill="#2E9E6E" radius={[4, 0, 0, 4]} />
          <Bar dataKey="pending" stackId="a" fill="#F5B83D" />
          <Bar dataKey="left" stackId="a" fill="rgb(var(--line))" radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BudgetVsActualChart({ rows }: { rows: BudgetReport[] }) {
  const data = rows.filter((r) => r.estimated_paisa || r.actual_paisa).map((r) => ({ name: GROUP_LABEL[r.budget_group], estimated: r.estimated_paisa, actual: r.actual_paisa, over: r.over_budget_paisa > 0 }));
  if (!data.length) return null;
  return (
    <div className="h-64">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ left: -8, right: 4 }} barGap={2}>
          <CartesianGrid stroke="rgb(var(--line))" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={0} angle={-20} textAnchor="end" height={50} />
          <YAxis tick={axis} tickFormatter={tk} tickLine={false} axisLine={false} width={52} />
          <Tooltip formatter={(v: number, n) => [formatTaka(v), n === 'estimated' ? 'Budget' : 'Actual']} {...tipStyle} cursor={{ fill: 'rgb(var(--surface-2))' }} />
          <Bar dataKey="estimated" fill="rgb(var(--line))" radius={[5, 5, 0, 0]} />
          <Bar dataKey="actual" radius={[5, 5, 0, 0]}>{data.map((d) => <Cell key={d.name} fill={d.over ? '#E8505B' : '#2BC4B4'} />)}</Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
