import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { AppRole, Member, MyTour, Tour, TourSettings } from '@/lib/types';
import { safeLocal, setLocal } from '@/lib/utils';

interface SessionCtx {
  session: Session | null;
  loading: boolean;
}
const Ctx = createContext<SessionCtx>({ session: null, loading: true });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_OUT') qc.clear(); // never keep another user's financial data in memory
    });
    return () => sub.subscription.unsubscribe();
  }, [qc]);
  return <Ctx.Provider value={{ session, loading }}>{children}</Ctx.Provider>;
}
export const useSession = () => useContext(Ctx);

export function useMyTours(enabled: boolean) {
  return useQuery({
    queryKey: ['my_tours'],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_tours');
      if (error) throw error;
      return (data ?? []) as MyTour[];
    },
  });
}

export interface TourCtx {
  tourId: string;
  tour: Tour;
  settings: TourSettings;
  me: Member;
  userId: string;
  roles: AppRole[];
  isSuperAdmin: boolean;
  isTreasurer: boolean;
  isAdmin: boolean; // super admin or treasurer
  locked: boolean;
  switchTour: (id: string) => void;
  tours: MyTour[];
}
const TourContext = createContext<TourCtx | null>(null);
export const TourProvider = TourContext.Provider;
export function useTour(): TourCtx {
  const v = useContext(TourContext);
  if (!v) throw new Error('useTour outside TourProvider');
  return v;
}

export function useSelectedTourId(tours: MyTour[] | undefined) {
  const [selected, setSelected] = useState<string | null>(() => safeLocal<string | null>('stm-tour', null));
  const id = useMemo(() => {
    if (!tours?.length) return null;
    return tours.find((t) => t.tour_id === selected)?.tour_id ?? tours[0].tour_id;
  }, [tours, selected]);
  return [id, (v: string) => { setSelected(v); setLocal('stm-tour', v); }] as const;
}
