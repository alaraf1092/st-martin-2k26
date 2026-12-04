import { useNavigate } from 'react-router-dom';
import { Banknote, Receipt, ArrowLeftRight, Megaphone, CalendarPlus, Vote } from 'lucide-react';
import { Sheet } from './ui';
import { useTour } from '@/hooks/useSession';

export function AddSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const nav = useNavigate();
  const { isAdmin, locked, settings } = useTour();
  const go = (to: string) => { onOpenChange(false); nav(to); };
  const items = [
    { to: '/add/payment', icon: Banknote, title: isAdmin ? 'Record a payment' : 'Submit my payment', body: isAdmin ? 'Cash or transfer received from a member' : 'bKash, Nagad, Rocket, cash or bank — with proof', show: !locked },
    { to: '/add/expense', icon: Receipt, title: isAdmin ? 'Add an expense' : 'Claim an expense I paid', body: isAdmin ? 'Paid from the fund or by a member, split any way' : 'Sent to the treasurer for approval', show: !locked && (isAdmin || settings.allow_member_expense_claims) },
    { to: '/add/transfer', icon: ArrowLeftRight, title: 'Reimburse, refund or settle', body: 'Money paid out of the fund or between members', show: !locked && isAdmin },
    { to: '/announcements?new=1', icon: Megaphone, title: 'Post an announcement', body: 'Pinned on Home and sent to Telegram', show: isAdmin },
    { to: '/itinerary?new=1', icon: CalendarPlus, title: 'Add to the itinerary', body: 'Departure, ship, check-in, meals…', show: isAdmin },
    { to: '/polls?new=1', icon: Vote, title: 'Start a poll', body: 'Let the group decide', show: isAdmin || settings.allow_member_polls },
  ].filter((i) => i.show);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Add">
      {locked && <p className="mb-3 rounded-xl bg-sun/15 p-3 text-sm">Finances are finalised and locked. A super admin can reopen them from Settlement.</p>}
      <div className="space-y-2 pb-2">
        {items.map((i) => (
          <button type="button" key={i.to} onClick={() => go(i.to)} className="flex w-full items-center gap-4 rounded-2xl bg-[rgb(var(--surface-2))] p-4 text-left transition-colors hover:bg-lagoon/15">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-lagoon/20 text-[rgb(var(--accent))]"><i.icon className="h-5 w-5" aria-hidden /></span>
            <span><span className="block font-semibold">{i.title}</span><span className="block text-sm muted">{i.body}</span></span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
