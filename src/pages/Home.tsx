import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AlertTriangle, CalendarClock, ChevronRight, MapPin, Megaphone, Pin } from 'lucide-react';
import { useTour } from '@/hooks/useSession';
import { useCountdown } from '@/hooks/useCountdown';
import { useAnnouncements, useCategories, useExpenses, useFigures, useItinerary, useMembers, usePaymentFeed, useSummary, useDisbursements, useSettlements } from '@/hooks/data';
import { Card, ErrorBox, Money, Progress, SectionTitle, Skeleton, Empty } from '@/components/ui';
import { IslandArt } from '@/components/IslandArt';
import { CategoryDonut, CollectionChart, DailySpendChart, useCategoryTotals } from '@/components/charts';
import { FeedRow, useFeed } from '@/components/feed';
import { useI18n } from '@/lib/i18n';
import { formatBp } from '@/lib/money';
import { fmtDate, fmtDateTime, fmtTime } from '@/lib/utils';
import type { Summary } from '@/lib/types';

function Countdown() {
  const { tour } = useTour();
  const { t, lang } = useI18n();
  const c = useCountdown(tour.departure_at, tour.return_at);
  const heading = c.phase === 'before' ? t('Adventure begins in…') : c.phase === 'during' ? t('We are making memories!') : c.phase === 'after' ? t('The journey ends. The memories stay.') : 'Set the departure date to start the countdown';
  const units = [[c.days, t('Days')], [c.hours, t('Hours')], [c.minutes, t('Minutes')], [c.seconds, t('Seconds')]] as const;
  const num = (n: number) => { const s = String(n).padStart(2, '0'); return lang === 'bn' ? s.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[+d]) : s; };
  return (
    <div>
      <p className="text-sm font-medium text-foam/80">{heading}</p>
      {(c.phase === 'before' || (c.phase === 'during' && tour.return_at)) && (
        <div className="mt-2 flex items-end gap-1.5 sm:gap-3" role="timer" aria-live="off">
          {units.map(([v, l], i) => (
            <div key={l} className="flex items-end gap-1.5 sm:gap-3">
              <div className="text-center">
                <span className="block font-display text-[40px] font-extrabold leading-none tracking-tight money sm:text-6xl">{num(v)}</span>
                <span className="mt-1 block text-[11px] font-medium text-foam/60">{l}</span>
              </div>
              {i < 3 && <span className="pb-5 font-display text-3xl text-lagoon/70 sm:text-5xl" aria-hidden>:</span>}
            </div>
          ))}
        </div>
      )}
      {c.phase === 'during' && tour.return_at && <p className="mt-1 text-xs text-foam/60">until the return journey</p>}
    </div>
  );
}

/** The ferry ticket: countdown above the tear line, group fund on the stub. */
function TicketHero({ s }: { s?: Summary }) {
  const { tour, settings, isSuperAdmin } = useTour();
  const { t } = useI18n();
  return (
    <motion.section initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
      className="ticket overflow-hidden bg-deep text-foam shadow-lift" style={{ ['--tear' as any]: '64%' }} aria-label="Tour countdown and group fund">
      <div className="relative">
        {settings.hero_image_url
          ? <img src={settings.hero_image_url} alt="Saint Martin's Island" className="absolute inset-0 h-full w-full object-cover" />
          : <IslandArt className="absolute inset-0 h-full w-full" />}
        <div className="absolute inset-0 bg-gradient-to-r from-deep via-deep/75 to-deep/10" />
        <div className="relative flex min-h-[230px] flex-col justify-between gap-6 p-5 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-lagoon-light">{tour.destination ?? "Saint Martin's Island"}</p>
              <p className="mt-0.5 text-sm text-foam/75">{tour.departure_at ? `${fmtDateTime(tour.departure_at)}${tour.return_at ? ` – ${fmtDate(tour.return_at)}` : ''}` : 'Dates not set yet'}</p>
            </div>
            {!tour.departure_at && isSuperAdmin && <Link to="/admin" className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold">Set dates</Link>}
          </div>
          <Countdown />
        </div>
      </div>
      <div className="mx-6 my-0 text-foam perforation" aria-hidden />
      <div className="grid grid-cols-2 gap-4 bg-deep-2 p-5 sm:grid-cols-4 sm:p-6">
        <div className="col-span-2 sm:col-span-1">
          <p className="text-xs text-foam/60">{t('Group fund')} · {t('Available now')}</p>
          {s ? <Money paisa={s.available_fund_paisa} className="font-display text-3xl font-bold" /> : <Skeleton className="mt-1 h-8 w-32 bg-white/10" />}
        </div>
        {[[t('Collected'), s?.confirmed_collection_paisa], [t('Spent'), s?.confirmed_expenses_paisa], [t('Budget'), s?.total_budget_paisa]].map(([l, v]) => (
          <div key={l as string}>
            <p className="text-xs text-foam/60">{l}</p>
            {s ? <Money paisa={v as number} className="font-display text-lg font-semibold" /> : <Skeleton className="mt-1 h-6 w-20 bg-white/10" />}
          </div>
        ))}
      </div>
    </motion.section>
  );
}

function MyBalance() {
  const { tourId, me } = useTour();
  const { t } = useI18n();
  const figs = useFigures(tourId);
  const mine = figs.data?.find((f) => f.member_id === me.id);
  if (!mine) return <Skeleton className="h-20 rounded-2xl" />;
  const b = mine.balance_paisa;
  return (
    <Link to="/me" className="surface flex items-center gap-4 rounded-2xl p-4 shadow-sandlift transition-colors hover:border-lagoon dark:shadow-lift">
      <div className="flex-1">
        <p className="text-sm muted">{t('My balance')}</p>
        <p className="font-display text-xl font-bold">
          {b > 0 ? <>{t('You will receive')} <Money paisa={b} className="pos" /></> : b < 0 ? <>{t('You owe')} <Money paisa={-b} className="neg" /></> : t('All square')}
        </p>
        {mine.outstanding_paisa > 0 && <p className="text-sm muted">Contribution still due: <Money paisa={mine.outstanding_paisa} className="font-semibold text-[rgb(var(--text))]" /></p>}
      </div>
      <ChevronRight className="h-5 w-5 muted" aria-hidden />
    </Link>
  );
}

function Metric({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: 'pos' | 'neg' }) {
  return (
    <div className="py-2.5">
      <dt className="text-sm muted">{label}</dt>
      <dd className={`font-display text-lg font-semibold ${tone ?? ''}`}>{value}</dd>
      {hint && <dd className="text-xs muted">{hint}</dd>}
    </div>
  );
}

function Numbers({ s }: { s: Summary }) {
  const { t } = useI18n();
  const util = s.budget_utilization_bp;
  return (
    <Card>
      <SectionTitle action={<Link to="/reports" className="text-sm font-semibold text-[rgb(var(--accent))]">Reports</Link>}>The numbers</SectionTitle>
      <div className="mb-4">
        <div className="mb-1.5 flex justify-between text-sm"><span>Budget used</span><span className="money font-semibold">{formatBp(util, 1)}</span></div>
        <Progress value={util} tone={util >= 10000 ? 'coral' : util >= 8000 ? 'sun' : 'lagoon'} label="Budget utilisation" />
      </div>
      <div className="grid gap-x-6 sm:grid-cols-3">
        <dl className="divide-y hairline">
          <p className="pb-1 text-xs font-semibold muted">Money in</p>
          <Metric label="Expected collection" value={<Money paisa={s.expected_collection_paisa} />} />
          <Metric label="Confirmed collection" value={<Money paisa={s.confirmed_collection_paisa} />} tone="pos" />
          <Metric label={t('Pending verification')} value={<Money paisa={s.pending_verification_paisa} />} hint={s.pending_verification_members ? `${s.pending_verification_members} member(s) waiting` : undefined} />
          <Metric label="Outstanding member payments" value={<Money paisa={s.outstanding_payments_paisa} />} tone={s.outstanding_payments_paisa ? 'neg' : undefined} />
        </dl>
        <dl className="divide-y hairline">
          <p className="pb-1 pt-4 text-xs font-semibold muted sm:pt-0">Money out</p>
          <Metric label="Confirmed expenses" value={<Money paisa={s.confirmed_expenses_paisa} />} hint={`Fund ${new Intl.NumberFormat('en-IN').format(Math.trunc(s.fund_expenses_paisa / 100))} · members ${new Intl.NumberFormat('en-IN').format(Math.trunc(s.member_funded_expenses_paisa / 100))}`} />
          <Metric label="Upcoming expenses" value={<Money paisa={s.upcoming_expenses_paisa} />} />
          <Metric label="Committed but unpaid" value={<Money paisa={s.committed_unpaid_paisa} />} />
          <Metric label={t('Average per person')} value={<Money paisa={s.average_cost_per_person_paisa} />} />
        </dl>
        <dl className="divide-y hairline">
          <p className="pb-1 pt-4 text-xs font-semibold muted sm:pt-0">Plan</p>
          <Metric label="Total estimated budget" value={<Money paisa={s.total_budget_paisa} />} hint={`${s.scenario[0].toUpperCase() + s.scenario.slice(1)} scenario`} />
          <Metric label="Contribution per person" value={<Money paisa={s.default_contribution_paisa} />} hint={s.suggested_contribution_paisa ? `Budget suggests ${new Intl.NumberFormat('en-IN').format(s.suggested_contribution_paisa / 100)}` : undefined} />
          <Metric label="Emergency reserve" value={<Money paisa={s.emergency_reserve_paisa} />} />
          <Metric label="Remaining projected budget" value={<Money paisa={s.remaining_projected_budget_paisa} />} tone={s.remaining_projected_budget_paisa < 0 ? 'neg' : undefined} />
        </dl>
      </div>
    </Card>
  );
}

function NextUp() {
  const { tourId } = useTour();
  const it = useItinerary(tourId);
  const now = Date.now();
  const next = it.data?.find((i) => !i.is_cancelled && new Date(i.ends_at ?? i.starts_at).getTime() >= now);
  if (!next) return null;
  return (
    <Link to="/itinerary" className="surface flex items-center gap-4 rounded-2xl p-4 shadow-sandlift dark:shadow-lift">
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-sun/20 text-amber-700 dark:text-sun"><CalendarClock className="h-6 w-6" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm muted">Next up · {fmtDate(next.starts_at, { weekday: 'short', day: 'numeric', month: 'short' })} at {fmtTime(next.starts_at)}</p>
        <p className="truncate font-semibold">{next.title}</p>
        {next.location_name && <p className="flex items-center gap-1 truncate text-sm muted"><MapPin className="h-3.5 w-3.5" aria-hidden />{next.location_name}</p>}
      </div>
    </Link>
  );
}

export default function Home() {
  const { tourId, isAdmin } = useTour();
  const { t } = useI18n();
  const summary = useSummary(tourId);
  const s = summary.data;
  const ann = useAnnouncements(tourId);
  const expenses = useExpenses(tourId);
  const cats = useCategories(tourId);
  const figs = useFigures(tourId);
  const members = useMembers(tourId);
  const feedQ = usePaymentFeed(tourId);
  const disb = useDisbursements(tourId);
  const sett = useSettlements(tourId);
  const totals = useCategoryTotals(expenses.data, cats.data);
  const feed = useFeed({ payments: feedQ.data, expenses: expenses.data, disbursements: disb.data, settlements: sett.data, members: members.data });
  const pinned = (ann.data ?? []).filter((a) => a.is_pinned).slice(0, 2);
  const waiting = (s?.pending_verification_members ?? 0) + (s?.pending_claims_count ?? 0);

  return (
    <div className="space-y-5">
      <TicketHero s={s} />
      {summary.error && <ErrorBox error={summary.error} onRetry={() => summary.refetch()} />}
      {isAdmin && waiting > 0 && (
        <Link to="/approvals" className="flex items-center gap-3 rounded-2xl bg-sun/20 p-4 font-medium">
          <AlertTriangle className="h-5 w-5 text-amber-700 dark:text-sun" aria-hidden />
          <span className="flex-1">{waiting} item{waiting > 1 ? 's' : ''} waiting for your approval</span>
          <ChevronRight className="h-5 w-5" aria-hidden />
        </Link>
      )}
      {pinned.map((a) => (
        <Link key={a.id} to="/announcements" className={`flex gap-3 rounded-2xl p-4 ${a.priority === 'urgent' ? 'bg-coral/15' : 'bg-lagoon/12'}`}>
          {a.priority === 'urgent' ? <Megaphone className="mt-0.5 h-5 w-5 neg" aria-hidden /> : <Pin className="mt-0.5 h-5 w-5 text-[rgb(var(--accent))]" aria-hidden />}
          <div className="min-w-0"><p className="font-semibold">{a.title}</p><p className="line-clamp-2 text-sm muted">{a.body}</p></div>
        </Link>
      ))}
      <div className="grid gap-4 md:grid-cols-2">
        <MyBalance />
        <NextUp />
      </div>
      {s ? <Numbers s={s} /> : <Skeleton className="h-72 rounded-2xl" />}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle>Where the money went</SectionTitle>
          {totals.length ? <CategoryDonut data={totals} /> : <Empty title="No expenses yet" body="Approved expenses appear here by category." />}
        </Card>
        <Card>
          <SectionTitle>Collection progress</SectionTitle>
          {figs.data ? <CollectionChart members={figs.data} /> : <Skeleton className="h-48" />}
          <div className="mt-2 flex gap-4 text-xs muted"><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-seagrass" />Confirmed</span><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-sun" />Pending</span><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[rgb(var(--line))]" />Still to pay</span></div>
        </Card>
      </div>
      {expenses.data && expenses.data.some((e) => e.status === 'approved') && (
        <Card>
          <SectionTitle>Daily spending</SectionTitle>
          <DailySpendChart expenses={expenses.data} />
          <p className="mt-1 text-xs muted">Bars: spent each day · line: running total (Dhaka time)</p>
        </Card>
      )}
      <Card>
        <SectionTitle action={<Link to="/activity" className="text-sm font-semibold text-[rgb(var(--accent))]">See all</Link>}>{t('Recent activity')}</SectionTitle>
        {feed.length ? <div className="divide-y hairline">{feed.slice(0, 6).map((f) => <FeedRow key={f.id} item={f} />)}</div>
          : <Empty title="Nothing recorded yet" body="Payments and expenses show up here the moment they're confirmed." action={<Link to="/add/payment" className="font-semibold text-[rgb(var(--accent))]">Add the first payment</Link>} />}
      </Card>
    </div>
  );
}
