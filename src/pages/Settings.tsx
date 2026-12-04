import { useEffect, useState } from 'react';
import { BellRing, LogOut, Moon, Share, Smartphone, Sun, SunMoon } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { useTour } from '@/hooks/useSession';
import { Button, Card, SectionTitle, Segmented, Select, Toggle } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { currentSubscription, disablePush, enablePush, pushSupport } from '@/lib/push';
import { errorMessage } from '@/lib/errors';
import { useI18n, type Lang } from '@/lib/i18n';
import { safeLocal, setLocal } from '@/lib/utils';

type Theme = 'system' | 'light' | 'dark';
export function applyTheme(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#06141F' : '#F2E8D5');
}

const KINDS: [string, string][] = [
  ['payment_confirmed', 'Confirmed payments'], ['expense_approved', 'Approved expenses'], ['payment_reminder', 'Payment reminders'],
  ['announcement', 'Announcements'], ['schedule_change', 'Schedule changes'], ['settlement', 'Final settlement'],
];

export default function Settings() {
  const { tourId, me, userId, tours, switchTour } = useTour();
  const { t, lang, setLang } = useI18n();
  const qc = useQueryClient();
  const [theme, setTheme] = useState<Theme>(() => safeLocal<Theme>('stm-theme-v', 'system'));
  const [pushOn, setPushOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [prefs, setPrefs] = useState(me.notification_prefs);
  const support = pushSupport();
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches;

  useEffect(() => { currentSubscription().then((s) => setPushOn(!!s)); }, []);
  useEffect(() => { applyTheme(theme); setLocal('stm-theme-v', theme); try { localStorage.setItem('stm-theme', theme); } catch { /* ignore */ } }, [theme]);

  async function togglePush(v: boolean) {
    setBusy(true);
    try {
      if (v) { await enablePush(tourId, me.id, userId); toast.success('Notifications are on for this device'); } else { await disablePush(); toast.success('Notifications are off for this device'); }
      setPushOn(v);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  async function savePrefs(next: typeof prefs) {
    setPrefs(next);
    const { error } = await supabase.rpc('update_my_member', { p_tour: tourId, p_notification_prefs: next });
    if (error) toast.error(errorMessage(error)); else qc.invalidateQueries({ queryKey: ['tour', tourId] });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-3xl font-bold">{t('Settings')}</h1>
      <Card className="space-y-4">
        <SectionTitle>Appearance</SectionTitle>
        <Segmented label={t('Theme')} value={theme} onChange={setTheme} options={[
          { value: 'system', label: <span className="flex items-center gap-1.5"><SunMoon className="h-4 w-4" />System</span> },
          { value: 'light', label: <span className="flex items-center gap-1.5"><Sun className="h-4 w-4" />Sand</span> },
          { value: 'dark', label: <span className="flex items-center gap-1.5"><Moon className="h-4 w-4" />Night sea</span> },
        ]} />
        <Segmented label={t('Language')} value={lang} onChange={(v: Lang) => setLang(v)} options={[{ value: 'en', label: 'English' }, { value: 'bn', label: 'বাংলা' }]} />
      </Card>

      <Card className="space-y-2">
        <SectionTitle>{t('Notifications')}</SectionTitle>
        {support.supported ? (
          <Toggle checked={pushOn} onChange={togglePush} disabled={busy} label="Push notifications on this device" description="Works when the app is closed (browser and phone settings permitting)." />
        ) : <p className="rounded-xl bg-sun/15 p-3 text-sm">{support.reason}</p>}
        <div className="divide-y hairline">
          <Toggle checked={prefs.telegram} onChange={(v) => savePrefs({ ...prefs, telegram: v })} label="Mention me in Telegram" description="Group messages always go to the Telegram group; this controls personal reminders." />
          {KINDS.map(([k, label]) => (
            <Toggle key={k} checked={prefs.kinds?.[k] !== false} onChange={(v) => savePrefs({ ...prefs, kinds: { ...prefs.kinds, [k]: v } })} label={label} />
          ))}
        </div>
      </Card>

      {ios && !standalone && (
        <Card className="space-y-2">
          <SectionTitle><span className="flex items-center gap-2"><Smartphone className="h-5 w-5" />Install on iPhone</span></SectionTitle>
          <ol className="list-decimal space-y-1.5 pl-5 text-[15px]">
            <li>Open this page in <b>Safari</b>.</li>
            <li>Tap <Share className="inline h-4 w-4" aria-label="Share" /> <b>Share</b>, then <b>Add to Home Screen</b>.</li>
            <li>Open ST. MARTIN '26 from the Home Screen and sign in with the 6-digit email code.</li>
            <li>Come back here and switch on push notifications (iOS 16.4 or later).</li>
          </ol>
        </Card>
      )}
      {!ios && !standalone && (
        <Card><p className="flex items-center gap-2 text-sm"><BellRing className="h-4 w-4" />On Android or desktop Chrome, use the browser menu → <b>Install app</b> for a full-screen app with notifications.</p></Card>
      )}

      {tours.length > 1 && (
        <Card className="space-y-2">
          <SectionTitle>Tour</SectionTitle>
          <Select aria-label="Switch tour" value={tourId} onChange={(e) => switchTour(e.target.value)}>{tours.map((x) => <option key={x.tour_id} value={x.tour_id}>{x.tour_name}</option>)}</Select>
        </Card>
      )}

      <Button variant="secondary" className="w-full" icon={<LogOut className="h-4 w-4" />} onClick={async () => { await disablePush().catch(() => {}); await supabase.auth.signOut(); }}>{t('Sign out')}</Button>
      <p className="text-center text-xs muted">Signed in as {me.display_name}. Signing out removes this device's push subscription and clears cached data.</p>
    </div>
  );
}
