import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Ticket } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { Button, Field, Input } from '@/components/ui';
import { IslandArt } from '@/components/IslandArt';

export default function Join() {
  const qc = useQueryClient();
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('invite') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function redeem(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase.rpc('redeem_invite', { p_code: code });
    setBusy(false);
    if (error) setError(errorMessage(error));
    else await qc.invalidateQueries({ queryKey: ['my_tours'] });
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-deep p-6 text-foam">
      <div className="w-full max-w-sm">
        <div className="ticket overflow-hidden bg-deep-2" style={{ ['--tear' as any]: '58%' }}>
          <IslandArt className="h-36 w-full" />
          <form onSubmit={redeem} className="space-y-4 p-6">
            <h1 className="text-2xl font-bold">Join your tour</h1>
            <p className="text-sm text-foam/70">Enter the invite code your organiser sent you. It links this account to your member profile.</p>
            <Field label="Invite code" htmlFor="invite" error={error}>
              <Input id="invite" required autoComplete="off" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCDE-FGHJK"
                className="border-white/15 bg-white/5 text-center font-display text-xl tracking-[0.2em] text-foam" />
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={busy} icon={<Ticket className="h-5 w-5" />}>Join tour</Button>
          </form>
        </div>
        <button type="button" className="mt-6 w-full text-sm text-foam/60 underline-offset-4 hover:underline" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
  );
}
