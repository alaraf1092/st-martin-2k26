import { useState, type ReactNode } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { Home, Users, Plus, Activity, Menu, WifiOff, Wallet, Receipt as ReceiptIcon, CalendarDays, ListChecks, FolderLock, Vote, Megaphone, Images, BarChart3, Scale, ShieldCheck, Settings, ClipboardCheck, PiggyBank } from 'lucide-react';
import { motion } from 'framer-motion';
import { useTour } from '@/hooks/useSession';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Avatar, Sheet } from '@/components/ui';
import type { LiveStatus } from '@/hooks/useRealtime';
import { useOnline } from '@/hooks/useOnline';

export const MORE_LINKS = [
  { to: '/approvals', label: 'Approvals', icon: ClipboardCheck, admin: true },
  { to: '/budget', label: 'Budget planner', icon: PiggyBank },
  { to: '/itinerary', label: 'Itinerary', icon: CalendarDays },
  { to: '/checklist', label: 'Checklist', icon: ListChecks },
  { to: '/documents', label: 'Documents', icon: FolderLock },
  { to: '/polls', label: 'Polls', icon: Vote },
  { to: '/announcements', label: 'Announcements', icon: Megaphone },
  { to: '/memories', label: 'Memory wall', icon: Images },
  { to: '/vault', label: 'Receipts', icon: ReceiptIcon },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/settlement', label: 'Settlement', icon: Scale },
  { to: '/admin', label: 'Admin', icon: ShieldCheck, superAdmin: true },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

function LiveDot({ status }: { status: LiveStatus }) {
  const online = useOnline();
  const s: LiveStatus = online ? status : 'offline';
  const map = {
    live: ['bg-seagrass-light', 'Live — updates arrive instantly'],
    connecting: ['bg-sun', 'Connecting…'],
    reconnecting: ['bg-sun', 'Reconnecting…'],
    offline: ['bg-coral', 'Offline — showing last loaded data'],
  } as const;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs muted" title={map[s][1]} role="status" aria-live="polite">
      <span className={cn('h-2 w-2 rounded-full', map[s][0], s === 'live' && 'shadow-[0_0_0_3px_rgba(92,199,154,.2)]')} />
      <span className="hidden sm:inline">{s === 'live' ? 'Live' : s === 'offline' ? 'Offline' : 'Syncing'}</span>
    </span>
  );
}

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="sticky top-0 z-40 flex items-center justify-center gap-2 bg-coral px-3 py-1.5 text-sm font-medium text-white">
      <WifiOff className="h-4 w-4" aria-hidden /> You are offline. Viewing saved screens only — nothing can be recorded until you reconnect.
    </div>
  );
}

export function AppShell({ children, live, onAdd }: { children: ReactNode; live: LiveStatus; onAdd: () => void }) {
  const { tour, me, isAdmin, isSuperAdmin } = useTour();
  const { t } = useI18n();
  const [moreOpen, setMoreOpen] = useState(false);
  const loc = useLocation();
  const links = MORE_LINKS.filter((l) => (!('admin' in l) || isAdmin) && (!('superAdmin' in l) || isSuperAdmin));
  const tabs = [
    { to: '/', label: t('Home'), icon: Home },
    { to: '/members', label: t('Members'), icon: Users },
    null,
    { to: '/activity', label: t('Activity'), icon: Activity },
  ];

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[260px_1fr]">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r hairline bg-deep text-foam md:flex">
        <Link to="/" className="flex items-center gap-3 px-5 py-5">
          <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" className="h-10 w-10 rounded-xl" />
          <div>
            <p className="font-display text-lg font-bold leading-tight">{tour.name}</p>
            <p className="text-xs text-foam/60">{tour.destination ?? 'Group tour'}</p>
          </div>
        </Link>
        <button type="button" onClick={onAdd} className="mx-4 mb-4 flex h-11 items-center justify-center gap-2 rounded-xl bg-lagoon font-semibold text-abyss hover:bg-lagoon-light">
          <Plus className="h-5 w-5" /> {t('Add')}
        </button>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4" aria-label="Main">
          {[...tabs.filter(Boolean), { to: '/me', label: t('My dashboard'), icon: Wallet }, ...links].map((l: any) => (
            <NavLink key={l.to} to={l.to} end={l.to === '/'}
              className={({ isActive }) => cn('flex items-center gap-3 rounded-xl px-3 py-2 text-[15px] transition-colors', isActive ? 'bg-white/10 font-semibold text-white' : 'text-foam/75 hover:bg-white/5 hover:text-white')}>
              <l.icon className="h-[18px] w-[18px]" aria-hidden /> {t(l.label)}
            </NavLink>
          ))}
        </nav>
        <Link to="/me" className="flex items-center gap-3 border-t border-white/10 px-5 py-4">
          <Avatar name={me.display_name} initials={me.initials} color={me.avatar_color} path={me.avatar_path} size={34} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{me.display_name}</p>
            <LiveDot status={live} />
          </div>
        </Link>
      </aside>

      <div className="min-w-0">
        <OfflineBanner />
        {/* Mobile top bar */}
        <header className="safe-top sticky top-0 z-30 flex items-center justify-between gap-3 bg-[rgb(var(--bg))]/85 px-4 pb-2 pt-3 backdrop-blur-md md:hidden">
          <Link to="/" className="flex items-center gap-2">
            <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" className="h-8 w-8 rounded-lg" />
            <span className="font-display text-[17px] font-bold">{tour.name}</span>
          </Link>
          <div className="flex items-center gap-3">
            <LiveDot status={live} />
            <Link to="/me" aria-label={t('My dashboard')}><Avatar name={me.display_name} initials={me.initials} color={me.avatar_color} path={me.avatar_path} size={32} /></Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl px-4 pb-28 pt-2 md:px-8 md:pb-12 md:pt-8">
          <motion.div key={loc.pathname} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>
            {children}
          </motion.div>
        </main>

        {/* Mobile bottom nav */}
        <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t hairline bg-[rgb(var(--surface))]/92 backdrop-blur-lg md:hidden">
          <div className="mx-auto grid max-w-md grid-cols-5 items-end px-2 pt-1.5">
            {tabs.map((tab, i) =>
              tab === null ? (
                <div key="add" className="flex justify-center">
                  <button type="button" onClick={onAdd} aria-label={t('Add')}
                    className="-mt-6 grid h-14 w-14 place-items-center rounded-2xl bg-lagoon text-abyss shadow-[0_10px_24px_-8px_rgba(43,196,180,.9)] active:scale-95 transition-transform">
                    <Plus className="h-7 w-7" strokeWidth={2.4} />
                  </button>
                </div>
              ) : (
                <NavLink key={i} to={tab.to} end={tab.to === '/'}
                  className={({ isActive }) => cn('flex flex-col items-center gap-0.5 rounded-xl py-1 text-[11px] font-semibold', isActive ? 'text-[rgb(var(--accent))]' : 'muted')}>
                  <tab.icon className="h-[22px] w-[22px]" aria-hidden />
                  {tab.label}
                </NavLink>
              ),
            )}
            <button type="button" onClick={() => setMoreOpen(true)} className="flex flex-col items-center gap-0.5 rounded-xl py-1 text-[11px] font-semibold muted">
              <Menu className="h-[22px] w-[22px]" aria-hidden /> {t('More')}
            </button>
          </div>
        </nav>
        <Sheet open={moreOpen} onOpenChange={setMoreOpen} title={t('More')}>
          <div className="grid grid-cols-3 gap-2 pb-2">
            {[{ to: '/me', label: 'My dashboard', icon: Wallet }, ...links].map((l) => (
              <Link key={l.to} to={l.to} onClick={() => setMoreOpen(false)}
                className="flex flex-col items-center gap-2 rounded-2xl bg-[rgb(var(--surface-2))] px-2 py-4 text-center text-[13px] font-medium">
                <l.icon className="h-6 w-6 text-[rgb(var(--accent))]" aria-hidden /> {t(l.label)}
              </Link>
            ))}
          </div>
        </Sheet>
      </div>
    </div>
  );
}
