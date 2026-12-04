import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useTour } from '@/hooks/useSession';
import { useAction, useBudgetReport, useBudgets, useFigures, useSummary, useTargets } from '@/hooks/data';
import { Badge, Button, Card, Field, Input, Money, MoneyInput, Progress, SectionTitle, Segmented, Sheet, Skeleton } from '@/components/ui';
import { BudgetVsActualChart } from '@/components/charts';
import { supabase } from '@/lib/supabase';
import { formatBp, formatTaka, paisaToDecimalString, parseTaka } from '@/lib/money';
import { GROUP_COLOR, GROUP_LABEL } from '@/lib/labels';
import { errorMessage } from '@/lib/errors';
import type { BudgetGroup, Scenario } from '@/lib/types';

const GROUPS: BudgetGroup[] = ['transportation', 'ship', 'accommodation', 'food', 'activities', 'shopping', 'emergency', 'miscellaneous'];
const SCEN: { value: Scenario; label: string }[] = [{ value: 'budget', label: 'Budget-friendly' }, { value: 'standard', label: 'Standard' }, { value: 'premium', label: 'Premium' }];

export default function Budget() {
  const { tourId, tour, isAdmin, isSuperAdmin, locked } = useTour();
  const qc = useQueryClient();
  const [scenario, setScenario] = useState<Scenario>(tour.active_scenario);
  const budgets = useBudgets(tourId);
  const report = useBudgetReport(tourId, scenario);
  const summary = useSummary(tourId);
  const figs = useFigures(tourId);
  const targets = useTargets(tourId);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [contribution, setContribution] = useState('');
  const [saving, setSaving] = useState(false);
  const [targetEdit, setTargetEdit] = useState<{ id: string; name: string; value: string } | null>(null);

  useEffect(() => {
    const rows = (budgets.data ?? []).filter((b) => b.scenario === scenario);
    setDraft(Object.fromEntries(GROUPS.map((g) => [g, paisaToDecimalString(rows.find((r) => r.budget_group === g)?.estimated_paisa ?? 0).replace(/\.00$/, '')])));
  }, [budgets.data, scenario]);
  useEffect(() => { setContribution(paisaToDecimalString(tour.default_contribution_paisa).replace(/\.00$/, '')); }, [tour.default_contribution_paisa]);

  const total = GROUPS.reduce((s, g) => s + (parseTaka(draft[g] ?? '0') ?? 0), 0);
  const memberCount = summary.data?.member_count ?? 8;
  const suggested = memberCount ? Math.ceil(total / memberCount / 100) * 100 : 0;
  const refresh = () => qc.invalidateQueries({ predicate: (q) => ['budgets', 'budget_report', 'summary', 'tour', 'figures', 'targets'].includes(String(q.queryKey[0])) });

  async function saveBudgets() {
    const rows = GROUPS.map((g) => ({ tour_id: tourId, scenario, budget_group: g, estimated_paisa: parseTaka(draft[g] || '0') }));
    if (rows.some((r) => r.estimated_paisa === null)) return toast.error('Check the amounts — use numbers with at most two decimals.');
    setSaving(true);
    const { error } = await supabase.from('budgets').upsert(rows, { onConflict: 'tour_id,scenario,budget_group' });
    setSaving(false);
    if (error) toast.error(errorMessage(error)); else { toast.success(`${SCEN.find((s) => s.value === scenario)!.label} budget saved`); refresh(); }
  }
  async function activate() {
    const { error } = await supabase.from('tours').update({ active_scenario: scenario }).eq('id', tourId);
    if (error) toast.error(errorMessage(error)); else { toast.success('Active scenario changed'); refresh(); }
  }
  async function saveContribution(v?: number) {
    const p = v ?? parseTaka(contribution);
    if (p === null) return toast.error('Enter a valid amount');
    const { error } = await supabase.from('tours').update({ default_contribution_paisa: p }).eq('id', tourId);
    if (error) toast.error(errorMessage(error)); else { toast.success(`Contribution per person set to ${formatTaka(p)}`); refresh(); }
  }
  const setTarget = useAction<{ p_tour: string; p_member: string; p_amount_paisa: number | null }>((a) => supabase.rpc('set_contribution_target', a), { success: 'Target updated', invalidate: ['targets', 'figures', 'summary'], notify: false });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-bold">Budget planner</h1>
        {scenario === tour.active_scenario ? <Badge tone="ok">Active scenario</Badge> : isSuperAdmin && <Button size="sm" variant="secondary" onClick={activate}>Use this scenario</Button>}
      </div>
      <Segmented label="Scenario" value={scenario} onChange={setScenario} options={SCEN} />

      <Card>
        <SectionTitle>By category</SectionTitle>
        {report.isLoading ? <Skeleton className="h-64" /> : (
          <ul className="divide-y hairline">
            {GROUPS.map((g) => {
              const r = report.data?.find((x) => x.budget_group === g);
              const util = r?.utilization_bp ?? 0;
              const warn = util >= 10000 ? 'Over budget' : util >= 9000 ? '90% used' : util >= 8000 ? '80% used' : null;
              return (
                <li key={g} className="grid gap-2 py-3 sm:grid-cols-[1fr_160px] sm:items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: GROUP_COLOR[g] }} aria-hidden />
                      <span className="font-semibold">{GROUP_LABEL[g]}</span>
                      {warn && <Badge tone={util >= 10000 ? 'bad' : 'warn'}><AlertTriangle className="h-3 w-3" />{warn}</Badge>}
                    </div>
                    <Progress value={util} className="mt-2" tone={util >= 10000 ? 'coral' : util >= 8000 ? 'sun' : 'lagoon'} label={`${GROUP_LABEL[g]} budget used`} />
                    <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs muted">
                      <span>Actual <Money paisa={r?.actual_paisa ?? 0} /></span>
                      <span>Committed <Money paisa={(r?.committed_paisa ?? 0) + (r?.upcoming_paisa ?? 0)} /></span>
                      <span>Remaining <Money paisa={r?.remaining_paisa ?? 0} /></span>
                      {(r?.over_budget_paisa ?? 0) > 0 && <span className="neg">Over by <Money paisa={r!.over_budget_paisa} /></span>}
                      <span>{formatBp(util)}</span>
                    </p>
                  </div>
                  {isAdmin && !locked ? (
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted">৳</span>
                      <Input aria-label={`${GROUP_LABEL[g]} estimate`} inputMode="decimal" className="pl-7 text-right" value={draft[g] ?? ''} onChange={(e) => setDraft({ ...draft, [g]: e.target.value })} />
                    </div>
                  ) : <Money paisa={r?.estimated_paisa ?? 0} className="text-right font-display text-lg font-semibold" />}
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t hairline pt-3">
          <p>Total <Money paisa={total} className="font-display text-xl font-bold" /> · suggested <Money paisa={suggested} className="font-semibold" /> per person ({memberCount} going)</p>
          {isAdmin && !locked && <Button onClick={saveBudgets} loading={saving}>Save estimates</Button>}
        </div>
      </Card>

      {report.data && <Card><SectionTitle>Budget vs actual</SectionTitle><BudgetVsActualChart rows={report.data} /></Card>}

      <Card>
        <SectionTitle>Contribution targets</SectionTitle>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1">
            <label htmlFor="contrib" className="text-sm font-semibold">Everyone pays</label>
            <div className="relative mt-1.5"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted">৳</span>
              <Input id="contrib" inputMode="decimal" className="pl-7" value={contribution} disabled={!isSuperAdmin || locked} onChange={(e) => setContribution(e.target.value)} /></div>
          </div>
          {isSuperAdmin && !locked && <><Button variant="secondary" onClick={() => saveContribution(suggested)}>Use suggested</Button><Button onClick={() => saveContribution()}>Save</Button></>}
        </div>
        <p className="mt-2 text-sm muted">Set a different target for anyone who should pay more or less (for example, someone joining for part of the trip).</p>
        <ul className="mt-2 divide-y hairline">
          {figs.data?.map((m) => {
            const custom = targets.data?.find((t) => t.member_id === m.member_id);
            return (
              <li key={m.member_id} className="flex items-center gap-3 py-2">
                <span className="flex-1 font-medium">{m.display_name}{custom && <Badge tone="info" className="ml-2">custom</Badge>}</span>
                <Money paisa={m.target_paisa} className="font-semibold" />
                {isAdmin && !locked && (
                  <Button size="sm" variant="ghost" onClick={() => setTargetEdit({ id: m.member_id, name: m.display_name, value: custom ? paisaToDecimalString(custom.amount_paisa).replace(/\.00$/, '') : '' })}>Edit</Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      <Sheet open={!!targetEdit} onOpenChange={(o) => !o && setTargetEdit(null)} title={`Target for ${targetEdit?.name ?? ''}`}
        description="Leave empty to use the amount everyone pays."
        footer={<Button className="mb-1 w-full" loading={setTarget.isPending} onClick={async () => {
          const v = targetEdit!.value.trim();
          const p = v === '' ? null : parseTaka(v);
          if (v !== '' && p === null) return toast.error('Enter a valid amount');
          try { await setTarget.mutateAsync({ p_tour: tourId, p_member: targetEdit!.id, p_amount_paisa: p }); setTargetEdit(null); } catch { /* toast shown */ }
        }}>Save target</Button>}>
        {targetEdit && <Field label="Amount" htmlFor="tgt"><MoneyInput id="tgt" value={targetEdit.value} onChange={(v) => setTargetEdit({ ...targetEdit, value: v })} autoFocus /></Field>}
      </Sheet>
    </div>
  );
}
