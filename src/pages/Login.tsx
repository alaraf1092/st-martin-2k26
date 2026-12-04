import { useState } from 'react';
import { Mail, KeyRound } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { Button, Field, Input } from '@/components/ui';
import { IslandArt } from '@/components/IslandArt';
import { useI18n } from '@/lib/i18n';

export default function Login() {
  const { t, lang, setLang } = useI18n();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: location.origin + import.meta.env.BASE_URL } });
    setBusy(false);
    if (error) setError(errorMessage(error)); else setStep('code');
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setError(errorMessage(error));
  }

  return (
    <div className="min-h-dvh bg-deep text-foam md:grid md:grid-cols-[1.1fr_1fr]">
      <div className="relative h-[42dvh] overflow-hidden md:h-auto">
        <IslandArt className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-deep via-deep/60 to-transparent p-6 pt-24 md:p-12">
          <h1 className="font-display text-[44px] font-extrabold leading-[0.95] tracking-tight md:text-7xl">ST. MARTIN<br />'26</h1>
          <p className="mt-3 max-w-xs text-foam/80">8 Friends. One Island. Endless Memories.</p>
        </div>
      </div>
      <div className="flex items-center justify-center p-6 md:p-12">
        <div className="w-full max-w-sm">
          {step === 'email' ? (
            <form onSubmit={sendCode} className="space-y-5">
              <div>
                <h2 className="text-2xl font-bold">{t('Sign in')}</h2>
                <p className="mt-1 text-foam/70">We'll email you a 6-digit code. No password needed.</p>
              </div>
              <Field label="Email" htmlFor="email" error={error}>
                <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="border-white/15 bg-white/5 text-foam" />
              </Field>
              <Button type="submit" size="lg" className="w-full" loading={busy} icon={<Mail className="h-5 w-5" />}>Email me a code</Button>
            </form>
          ) : (
            <form onSubmit={verify} className="space-y-5">
              <div>
                <h2 className="text-2xl font-bold">Check your inbox</h2>
                <p className="mt-1 text-foam/70">Enter the code sent to <span className="font-semibold text-foam">{email}</span>. You can also tap the link in the email.</p>
              </div>
              <Field label="6-digit code" htmlFor="code" error={error}>
                <Input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" maxLength={8} required value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="border-white/15 bg-white/5 text-center font-display text-2xl tracking-[0.4em] text-foam" />
              </Field>
              <Button type="submit" size="lg" className="w-full" loading={busy} icon={<KeyRound className="h-5 w-5" />}>{t('Sign in')}</Button>
              <button type="button" className="w-full text-sm text-foam/70 underline-offset-4 hover:underline" onClick={() => { setStep('email'); setCode(''); }}>Use a different email</button>
            </form>
          )}
          <p className="mt-8 text-xs text-foam/50">Only invited tour members can see tour information. New here? Sign in, then enter the invite code from your organiser.</p>
          <button type="button" className="mt-3 text-xs text-foam/70 underline" onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}>{lang === 'en' ? 'বাংলায় দেখুন' : 'View in English'}</button>
        </div>
      </div>
    </div>
  );
}
