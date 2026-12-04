import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const TZ = 'Asia/Dhaka';

export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }, locale = 'en-GB') {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(locale, { timeZone: TZ, ...opts }).format(new Date(iso));
}
export const fmtDateTime = (iso: string | null | undefined, locale = 'en-GB') =>
  fmtDate(iso, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }, locale);
export const fmtTime = (iso: string | null | undefined, locale = 'en-GB') => fmtDate(iso, { hour: 'numeric', minute: '2-digit', hour12: true }, locale);

/** Dhaka calendar day key, e.g. "2026-12-04". */
export function dayKey(iso: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  return p;
}

/** Value for <input type="datetime-local"> in Dhaka time, and back to an ISO instant (UTC+6, no DST). */
export function toLocalInput(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : new Date();
  const shifted = new Date(d.getTime() + 6 * 3600_000);
  return shifted.toISOString().slice(0, 16);
}
export function fromLocalInput(v: string): string | null {
  if (!v) return null;
  return new Date(v + ':00+06:00').toISOString();
}

export function relativeTime(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.round(diff / 86400)} d ago`;
  return fmtDate(iso);
}

export const uuid = () => crypto.randomUUID();

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeLocal<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
export function setLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode) — preference just isn't remembered */
  }
}
