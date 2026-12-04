import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileDown, FileSpreadsheet, FileJson, Sheet as SheetIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useTour } from '@/hooks/useSession';
import { useBudgetReport, useCategories, useDisbursements, useExpenses, useFigures, useMembers, usePaymentFeed, useSummary } from '@/hooks/data';
import { Button, Card, Empty, Input, Money, SectionTitle, Segmented, Select, StatusBadge } from '@/components/ui';
import { BudgetVsActualChart, CategoryDonut, CollectionChart, DailySpendChart, useCategoryTotals } from '@/components/charts';
import { backupJson, expensesXlsx, fullReportPdf, ledgerCsv, loadReportData, memberStatementPdf, paymentsXlsx, settlementPdf, type ReportData } from '@/lib/exports';
import { errorMessage } from '@/lib/errors';
import { GROUP_LABEL, METHOD_LABEL } from '@/lib/labels';
import { formatBp } from '@/lib/money';
import { dayKey, fmtDate, fmtDateTime } from '@/lib/utils';

type Tab = 'category' | 'members' | 'daily' | 'budget' | 'pending' | 'reimburse';

export default function Reports() {
  const { tourId, isAdmin } = useTour();
  const [tab, setTab] = useState<Tab>('category');
  const summary = useSummary(tourId);
  const expenses = useExpenses(tourId);
  const cats = useCategories(tourId);
  const figs = useFigures(tourId);
  const feed = usePaymentFeed(tourId);
  const members = useMembers(tourId);
  const disb = useDisbursements(tourId);
  const budget = useBudgetReport(tourId);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [category, setCategory] = useState('');
  const [member, setMember] = useState('');
  const [method, setMethod] = useState('');
  const [status, setStatus] = useState('');
  const [stmtMember, setStmtMember] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const inRange = (iso: string) => (!from || dayKey(iso) >= from) && (!to || dayKey(iso) <= to);
  const exps = useMemo(() => (expenses.data ?? []).filter((e) => inRange(e.spent_at) && (!category || e.category_id === category) && (!status || e.status === status) && (!member || e.paid_by_member_id === member)), [expenses.data, from, to, category, status, member]); // eslint-disable-line react-hooks/exhaustive-deps
  const pays = useMemo(() => (feed.data ?? []).filter((p) => inRange(p.paid_at) && (!member || p.member_id === member) && (!method || p.method === method) && (!status || p.status === status)), [feed.data, from, to, member, method, status]); // eslint-disable-line react-hooks/exhaustive-deps
  const totals = useCategoryTotals(exps, cats.data);
  const name = (id: string | null) => members.data?.find((m) => m.id === id)?.display_name ?? 'Group fund';

  async function run(label: string, fn: (d: ReportData) => void | Promise<void>) {
    setBusy(label);
    try { await fn(await loadReportData(tourId, isAdmin)); toast.success(`${label} downloaded`); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  }

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold">Reports</h1>
      <Card>
        <SectionTitle>Export</SectionTitle>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <Button variant="secondary" loading={busy === 'Financial report'} icon={<FileDown className="h-4 w-4" />} onClick={() => run('Financial report', fullReportPdf)}>Full report (PDF)</Button>
          <Button variant="secondary" loading={busy === 'Settlement report'} icon={<FileDown className="h-4 w-4" />} onClick={() => run('Settlement report', settlementPdf)}>Final settlement (PDF)</Button>
          <Button variant="secondary" loading={busy === 'Expenses'} icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => run('Expenses', expensesXlsx)}>Expenses (Excel)</Button>
          <Button variant="secondary" loading={busy === 'Payments'} icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => run('Payments', paymentsXlsx)}>Payments (Excel)</Button>
          <Button variant="secondary" loading={busy === 'Ledger'} icon={<SheetIcon className="h-4 w-4" />} onClick={() => run('Ledger', ledgerCsv)}>Transaction ledger (CSV)</Button>
          {isAdmin && <Button variant="secondary" loading={busy === 'Backup'} icon={<FileJson className="h-4 w-4" />} onClick={async () => { setBusy('Backup'); try { await backupJson(tourId); toast.success('Backup downloaded'); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); } }}>Full backup (JSON)</Button>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Select aria-label="Member for statement" className="w-48" value={stmtMember} onChange={(e) => setStmtMember(e.target.value)}><option value="">Member statement…</option>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select>
          <Button variant="secondary" disabled={!stmtMember} loading={busy === 'Statement'} icon={<Download className="h-4 w-4" />} onClick={() => run('Statement', (d) => memberStatementPdf(d, stmtMember))}>Download statement</Button>
        </div>
        {!isAdmin && <p className="mt-2 text-xs muted">Payment exports hide transaction IDs and notes for members. Backups are for the treasurer and super admin.</p>}
      </Card>

      <Segmented label="Report" value={tab} onChange={setTab} options={[
        { value: 'category', label: 'By category' }, { value: 'members', label: 'By member' }, { value: 'daily', label: 'Daily' },
        { value: 'budget', label: 'Budget vs actual' }, { value: 'pending', label: 'Pending' }, { value: 'reimburse', label: 'Reimbursements' },
      ]} />
      <Card className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 lg:grid-cols-6">
        <Input aria-label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input aria-label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{cats.data?.filter((c) => !c.parent_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select aria-label="Member" value={member} onChange={(e) => setMember(e.target.value)}><option value="">All members</option>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select>
        <Select aria-label="Method" value={method} onChange={(e) => setMethod(e.target.value)}><option value="">Any method</option>{Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option>{['approved', 'confirmed', 'pending', 'planned', 'rejected', 'reversed'].map((s) => <option key={s}>{s}</option>)}</Select>
      </Card>

      {tab === 'category' && <Card><SectionTitle>Category-wise expenses</SectionTitle>{totals.length ? <CategoryDonut data={totals} /> : <Empty title="No approved expenses in this range" />}</Card>}
      {tab === 'members' && (
        <Card>
          <SectionTitle>Member-wise payments</SectionTitle>
          {figs.data && <CollectionChart members={figs.data.filter((m) => !member || m.member_id === member)} />}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="text-left muted"><th className="py-2 font-medium">Member</th><th className="text-right font-medium">Target</th><th className="text-right font-medium">Confirmed</th><th className="text-right font-medium">Pending</th><th className="text-right font-medium">Outstanding</th><th className="text-right font-medium">Balance</th></tr></thead>
              <tbody className="divide-y hairline">
                {figs.data?.filter((m) => !member || m.member_id === member).map((m) => (
                  <tr key={m.member_id}><td className="py-2 font-medium">{m.display_name}</td><td className="text-right"><Money paisa={m.target_paisa} /></td><td className="text-right pos"><Money paisa={m.contributed_paisa} /></td>
                    <td className="text-right"><Money paisa={m.pending_paisa} /></td><td className="text-right"><Money paisa={m.outstanding_paisa} /></td><td className="text-right font-semibold"><Money paisa={m.balance_paisa} sign /></td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm font-semibold">Payments in range: <Money paisa={pays.filter((p) => p.status === 'confirmed').reduce((s, p) => s + p.amount_paisa, 0)} /> confirmed</p>
        </Card>
      )}
      {tab === 'daily' && (
        <Card>
          <SectionTitle>Daily expenses</SectionTitle>
          {exps.some((e) => e.status === 'approved') ? <DailySpendChart expenses={exps} /> : <Empty title="No approved expenses in this range" />}
          <ul className="mt-3 divide-y hairline text-sm">
            {[...new Map(exps.filter((e) => e.status === 'approved').map((e) => [dayKey(e.spent_at), 0])).keys()].map((d) => {
              const dayList = exps.filter((e) => e.status === 'approved' && dayKey(e.spent_at) === d);
              return <li key={d} className="flex justify-between py-2"><span>{fmtDate(dayList[0].spent_at, { weekday: 'short', day: 'numeric', month: 'short' })} · {dayList.length} expense(s)</span><Money paisa={dayList.reduce((s, e) => s + e.amount_paisa, 0)} className="font-semibold" /></li>;
            })}
          </ul>
        </Card>
      )}
      {tab === 'budget' && (
        <Card>
          <SectionTitle>Budget versus actual</SectionTitle>
          {budget.data && <BudgetVsActualChart rows={budget.data} />}
          <ul className="mt-3 divide-y hairline text-sm">
            {budget.data?.map((b) => (
              <li key={b.budget_group} className="flex items-center justify-between gap-2 py-2">
                <span className="flex-1">{GROUP_LABEL[b.budget_group]}</span>
                <span className="w-28 text-right"><Money paisa={b.actual_paisa} /> / <Money paisa={b.estimated_paisa} /></span>
                <span className={`w-20 text-right font-semibold ${b.over_budget_paisa ? 'neg' : ''}`}>{b.over_budget_paisa ? <>+<Money paisa={b.over_budget_paisa} /></> : formatBp(b.utilization_bp)}</span>
              </li>
            ))}
          </ul>
          {summary.data && <p className="mt-3 text-sm">Overall {formatBp(summary.data.budget_utilization_bp, 1)} of <Money paisa={summary.data.total_budget_paisa} /> used.</p>}
        </Card>
      )}
      {tab === 'pending' && (
        <Card>
          <SectionTitle>Pending payments & claims</SectionTitle>
          {[...pays.filter((p) => p.status === 'pending'), ...exps.filter((e) => e.status === 'pending')].length === 0 ? <Empty title="Nothing pending" /> : (
            <ul className="divide-y hairline text-sm">
              {pays.filter((p) => p.status === 'pending').map((p) => <li key={p.id} className="flex justify-between py-2"><span>{name(p.member_id)} · {METHOD_LABEL[p.method]} · {fmtDateTime(p.paid_at)}</span><span className="flex items-center gap-2"><Money paisa={p.amount_paisa} className="font-semibold" /><StatusBadge status="pending" /></span></li>)}
              {exps.filter((e) => e.status === 'pending').map((e) => <li key={e.id} className="flex justify-between py-2"><span>Claim: {e.title} · {name(e.paid_by_member_id)}</span><Money paisa={e.amount_paisa} className="font-semibold" /></li>)}
            </ul>
          )}
          {isAdmin && <Link to="/approvals" className="mt-3 inline-block font-semibold text-[rgb(var(--accent))]">Go to approvals</Link>}
        </Card>
      )}
      {tab === 'reimburse' && (
        <Card>
          <SectionTitle>Reimbursements & refunds</SectionTitle>
          <ul className="divide-y hairline text-sm">
            {figs.data?.filter((m) => m.fronted_paisa || m.reimbursed_paisa || m.refunded_paisa).map((m) => (
              <li key={m.member_id} className="grid grid-cols-4 gap-2 py-2"><span className="font-medium">{m.display_name}</span><span>Paid <Money paisa={m.fronted_paisa} /></span><span>Reimbursed <Money paisa={m.reimbursed_paisa} /></span><span className={m.unreimbursed_paisa ? 'neg' : 'pos'}>Still owed <Money paisa={m.unreimbursed_paisa} /></span></li>
            ))}
          </ul>
          <h3 className="mt-4 font-semibold">Payouts</h3>
          {disb.data?.length ? <ul className="divide-y hairline text-sm">{disb.data.filter((d) => inRange(d.paid_at) && (!member || d.member_id === member)).map((d) => <li key={d.id} className="flex justify-between py-2"><span>{d.kind === 'refund' ? 'Refund' : 'Reimbursement'} to {name(d.member_id)} · {fmtDate(d.paid_at)}</span><span className="flex items-center gap-2"><Money paisa={d.amount_paisa} className="font-semibold" />{d.status === 'reversed' && <StatusBadge status="reversed" />}</span></li>)}</ul> : <Empty title="No payouts yet" />}
        </Card>
      )}
      <p className="text-xs muted">Full transaction ledger: <Link to="/activity" className="font-semibold text-[rgb(var(--accent))]">Activity → Ledger</Link>. Final settlement: <Link to="/settlement" className="font-semibold text-[rgb(var(--accent))]">Settlement</Link>.</p>
    </div>
  );
}
