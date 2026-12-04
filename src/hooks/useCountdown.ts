import { useEffect, useState } from 'react';

export type TourPhase = 'unset' | 'before' | 'during' | 'after';

export interface Countdown { phase: TourPhase; days: number; hours: number; minutes: number; seconds: number }

function split(ms: number) {
  const left = Math.max(0, Math.floor(ms / 1000));
  return { days: Math.floor(left / 86400), hours: Math.floor((left % 86400) / 3600), minutes: Math.floor((left % 3600) / 60), seconds: left % 60 };
}

/** before departure -> time to departure; during -> time to return; after return -> zeros. */
export function computeCountdown(departure: string | null, ret: string | null, now = Date.now()): Countdown {
  if (!departure) return { phase: 'unset', ...split(0) };
  const dep = new Date(departure).getTime();
  if (now < dep) return { phase: 'before', ...split(dep - now) };
  if (!ret) return { phase: 'during', ...split(0) };
  const end = new Date(ret).getTime();
  if (now < end) return { phase: 'during', ...split(end - now) };
  return { phase: 'after', ...split(0) };
}

export function useCountdown(departure: string | null, ret: string | null) {
  const [state, setState] = useState(() => computeCountdown(departure, ret));
  useEffect(() => {
    setState(computeCountdown(departure, ret));
    const id = setInterval(() => setState(computeCountdown(departure, ret)), 1000);
    return () => clearInterval(id);
  }, [departure, ret]);
  return state;
}
