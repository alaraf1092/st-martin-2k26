import { lazy, Suspense, useState, useEffect } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase, isConfigured } from './lib/supabase';
import { useMyTours, useSelectedTourId, useSession, TourProvider, type TourCtx } from './hooks/useSession';
import { useRealtime } from './hooks/useRealtime';
import { AppShell } from './components/layout/AppShell';
import { AddSheet } from './components/AddSheet';
import { Button, ErrorBox, Skeleton } from './components/ui';
import type { Member, Tour, TourSettings } from './lib/types';
import Login from './pages/Login';
import Join from './pages/Join';
import Home from './pages/Home';

const Members = lazy(() => import('./pages/Members'));
const MemberDetail = lazy(() => import('./pages/MemberDetail'));
const Activity = lazy(() => import('./pages/Activity'));
const PaymentPage = lazy(() => import('./pages/PaymentForm'));
const ExpensePage = lazy(() => import('./pages/ExpenseForm'));
const TransferPage = lazy(() => import('./pages/TransferForm'));
const Approvals = lazy(() => import('./pages/Approvals'));
const Budget = lazy(() => import('./pages/Budget'));
const Itinerary = lazy(() => import('./pages/Itinerary'));
const Checklist = lazy(() => import('./pages/Checklist'));
const Documents = lazy(() => import('./pages/Documents'));
const Polls = lazy(() => import('./pages/Polls'));
const Announcements = lazy(() => import('./pages/Announcements'));
const Memories = lazy(() => import('./pages/Memories'));
const Vault = lazy(() => import('./pages/Vault'));
const Reports = lazy(() => import('./pages/Reports'));
const SettlementPage = lazy(() => import('./pages/Settlement'));
const Admin = lazy(() => import('./pages/Admin'));
const Settings = lazy(() => import('./pages/Settings'));

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center bg-deep text-foam">
      <div className="text-center">
        <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" className="mx-auto h-20 w-20 rounded-3xl" />
        <p className="mt-4 font-display text-lg font-bold">ST. MARTIN '26</p>
      </div>
    </div>
  );
}

function PageFallback() {
  return <div className="space-y-4 pt-4"><Skeleton className="h-8 w-48" /><Skeleton className="h-40 w-full rounded-2xl" /><Skeleton className="h-24 w-full rounded-2xl" /></div>;
}

function NotConfigured() {
  return (
    <div className="mx-auto grid min-h-dvh max-w-lg place-items-center p-6">
      <div className="surface rounded-2xl p-6">
        <h1 className="text-2xl font-bold">Connect a Supabase project</h1>
        <p className="mt-2 muted">This build has no <code>VITE_SUPABASE_URL</code> / <code>VITE_SUPABASE_ANON_KEY</code>. Follow SETUP_GUIDE.md, then rebuild.</p>
      </div>
    </div>
  );
}

export default function App() {
  const { session, loading } = useSession();
  if (!isConfigured) return <NotConfigured />;
  if (loading) return <Splash />;
  if (!session) return <Login />;
  return <SignedIn userId={session.user.id} />;
}

function SignedIn({ userId }: { userId: string }) {
  const tours = useMyTours(true);
  const [tourId, setTourId] = useSelectedTourId(tours.data);
  if (tours.isLoading) return <Splash />;
  if (tours.error) return <div className="p-6"><ErrorBox error={tours.error} onRetry={() => tours.refetch()} /></div>;
  if (!tourId) return <Join />;
  return <TourLoader key={tourId} tourId={tourId} userId={userId} tours={tours.data!} switchTour={setTourId} />;
}

function TourLoader({ tourId, userId, tours, switchTour }: { tourId: string; userId: string; tours: NonNullable<ReturnType<typeof useMyTours>['data']>; switchTour: (id: string) => void }) {
  const q = useQuery({
    queryKey: ['tour', tourId],
    queryFn: async () => {
      const [t, s, m] = await Promise.all([
        supabase.from('tours').select('*').eq('id', tourId).single(),
        supabase.from('tour_settings').select('*').eq('tour_id', tourId).single(),
        supabase.from('tour_members').select('*').eq('tour_id', tourId).eq('user_id', userId).single(),
      ]);
      if (t.error) throw t.error;
      if (s.error) throw s.error;
      if (m.error) throw m.error;
      return { tour: t.data as Tour, settings: s.data as TourSettings, me: m.data as Member };
    },
  });
  const live = useRealtime(tourId);
  const [addOpen, setAddOpen] = useState(false);
  const mine = tours.find((t) => t.tour_id === tourId);
  if (q.isLoading) return <Splash />;
  if (q.error || !q.data || !mine) return <div className="p-6"><ErrorBox error={q.error} onRetry={() => q.refetch()} /><Button variant="quiet" onClick={() => supabase.auth.signOut()}>Sign out</Button></div>;
  const roles = mine.roles;
  const ctx: TourCtx = {
    tourId, tour: q.data.tour, settings: q.data.settings, me: q.data.me, userId, roles, tours, switchTour,
    isSuperAdmin: roles.includes('super_admin'), isTreasurer: roles.includes('treasurer'),
    isAdmin: roles.includes('super_admin') || roles.includes('treasurer'), locked: q.data.tour.status === 'finalized',
  };
  return (
    <TourProvider value={ctx}>
      <AppShell live={live} onAdd={() => setAddOpen(true)}>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/members" element={<Members />} />
            <Route path="/members/:id" element={<MemberDetail />} />
            <Route path="/me" element={<MemberDetail self />} />
            <Route path="/activity" element={<Activity />} />
            <Route path="/add/payment" element={<PaymentPage />} />
            <Route path="/add/expense" element={<ExpensePage />} />
            <Route path="/add/transfer" element={<TransferPage />} />
            <Route path="/approvals" element={<Approvals />} />
            <Route path="/budget" element={<Budget />} />
            <Route path="/itinerary" element={<Itinerary />} />
            <Route path="/checklist" element={<Checklist />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/polls" element={<Polls />} />
            <Route path="/announcements" element={<Announcements />} />
            <Route path="/memories" element={<Memories />} />
            <Route path="/vault" element={<Vault />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settlement" element={<SettlementPage />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/join" element={<Join />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AppShell>
      <AddSheet open={addOpen} onOpenChange={setAddOpen} />
      <ShortcutRedirect />
    </TourProvider>
  );
}

/** Handles notification clicks that carry a ?go= deep link. */
function ShortcutRedirect() {
  const nav = useNavigate();
  useEffect(() => {
    const go = new URLSearchParams(location.search).get('go');
    if (go && go.startsWith('/')) nav(go, { replace: true });
  }, [nav]);
  return null;
}
