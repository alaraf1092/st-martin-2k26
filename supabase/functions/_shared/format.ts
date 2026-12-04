// Message formatting shared by Telegram and Web Push. Amounts arrive as integer paisa.

export function taka(paisa: number | null | undefined): string {
  const p = Math.trunc(Number(paisa ?? 0));
  const abs = Math.abs(p);
  const whole = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = abs % 100;
  return `${p < 0 ? '-' : ''}৳${whole}${frac ? '.' + String(frac).padStart(2, '0') : ''}`;
}

const METHOD: Record<string, string> = { bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', cash: 'Cash', bank_transfer: 'Bank transfer', other: 'Other' };
const GROUP: Record<string, string> = {
  transportation: 'Transportation', ship: 'Ship tickets', accommodation: 'Accommodation', food: 'Food', activities: 'Activities',
  shopping: 'Shopping', emergency: 'Emergency reserve', miscellaneous: 'Miscellaneous', total: 'Total budget',
};

export function esc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function dhaka(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));
}

export interface Rendered { telegram: string; title: string; body: string; url: string; prefKey: string }

// deno-lint-ignore no-explicit-any
export function render(kind: string, p: any): Rendered {
  const tour = esc(p.tour_name ?? "ST. MARTIN '26");
  switch (kind) {
    case 'payment_confirmed':
      return {
        prefKey: 'payment_confirmed', url: '/activity',
        title: '💰 Payment received', body: `${p.member} paid ${taka(p.amount_paisa)} via ${METHOD[p.method] ?? p.method}. Fund: ${taka(p.available_fund_paisa)}`,
        telegram: `💰 <b>PAYMENT RECEIVED</b>\n\nMember: ${esc(p.member)}\nAmount: ${taka(p.amount_paisa)}\nMethod: ${esc(METHOD[p.method] ?? p.method)}\nStatus: Confirmed\n\nTotal collected: ${taka(p.total_collected_paisa)}\nAvailable fund: ${taka(p.available_fund_paisa)}\n\n${tour} 🌴`,
      };
    case 'expense_approved':
      return {
        prefKey: 'expense_approved', url: '/activity',
        title: '🧾 New tour expense', body: `${p.title} · ${taka(p.amount_paisa)}${p.paid_by ? ` (paid by ${p.paid_by})` : ''}`,
        telegram: `🧾 <b>NEW TOUR EXPENSE</b>\n\nExpense: ${esc(p.title)}\nCategory: ${esc(p.category)}\nAmount: ${taka(p.amount_paisa)}\n${p.payment_source === 'member' ? `Paid by: ${esc(p.paid_by)}\n` : ''}Recorded by: ${esc(p.recorded_by)}\n\nRemaining group fund: ${taka(p.available_fund_paisa)}\n\n${tour} 🌊`,
      };
    case 'expense_corrected':
      return {
        prefKey: 'expense_approved', url: '/activity',
        title: '✏️ Expense corrected', body: `${p.title}: ${taka(p.old_amount_paisa)} → ${p.new_amount_paisa ? taka(p.new_amount_paisa) : 'reversed'}`,
        telegram: `✏️ <b>EXPENSE ${p.new_amount_paisa ? 'CORRECTED' : 'REVERSED'}</b>\n\nExpense: ${esc(p.title)}\nBefore: ${taka(p.old_amount_paisa)}\nNow: ${p.new_amount_paisa ? taka(p.new_amount_paisa) : 'Reversed'}\nReason: ${esc(p.reason)}\n\nGroup fund: ${taka(p.available_fund_paisa)}\n\n${tour} 🌊`,
      };
    case 'refund_processed':
      return {
        prefKey: 'payment_confirmed', url: '/activity',
        title: p.kind === 'refund' ? '↩️ Refund paid' : '↩️ Reimbursement paid', body: `${p.member} received ${taka(p.amount_paisa)}`,
        telegram: `↩️ <b>${p.kind === 'refund' ? 'REFUND' : 'REIMBURSEMENT'} PROCESSED</b>\n\nMember: ${esc(p.member)}\nAmount: ${taka(p.amount_paisa)}\nMethod: ${esc(METHOD[p.method] ?? p.method)}\n\nAvailable fund: ${taka(p.available_fund_paisa)}\n\n${tour} 🌴`,
      };
    case 'payment_reversed':
      return {
        prefKey: 'payment_confirmed', url: '/activity',
        title: '⚠️ Payment reversed', body: `${p.member}'s ${taka(p.amount_paisa)} payment was reversed`,
        telegram: `⚠️ <b>PAYMENT REVERSED</b>\n\nMember: ${esc(p.member)}\nAmount: ${taka(p.amount_paisa)}\nReason: ${esc(p.reason)}\n\nAvailable fund: ${taka(p.available_fund_paisa)}\n\n${tour}`,
      };
    case 'budget_threshold': {
      const scope = GROUP[p.scope] ?? p.scope;
      return {
        prefKey: 'expense_approved', url: '/budget',
        title: `📊 ${scope} at ${p.threshold}%`, body: `${taka(p.actual_paisa)} of ${taka(p.estimated_paisa)} used`,
        telegram: `📊 <b>BUDGET ALERT</b>\n\n${esc(scope)} has reached ${p.threshold}% of its budget.\nSpent: ${taka(p.actual_paisa)} of ${taka(p.estimated_paisa)}\n\n${tour}`,
      };
    }
    case 'payment_reminder': {
      // deno-lint-ignore no-explicit-any
      const lines = (p.members ?? []).map((m: any) => `• ${esc(m.name)}: ${taka(m.outstanding_paisa)}`).join('\n');
      return {
        prefKey: 'payment_reminder', url: '/add/payment',
        title: '⏰ Contribution due soon', body: `Deadline ${dhaka(p.due_at)}. Tap to pay your remaining contribution.`,
        telegram: `⏰ <b>PAYMENT REMINDER</b>\n\nContributions are due ${esc(dhaka(p.due_at))} (${p.days_left} day${p.days_left === 1 ? '' : 's'} left).\n\nStill to pay:\n${lines}\n\n${tour} 🌴`,
      };
    }
    case 'announcement':
      return {
        prefKey: 'announcement', url: '/announcements',
        title: `${p.priority === 'urgent' ? '🚨' : '📢'} ${p.title}`, body: String(p.body ?? '').slice(0, 180),
        telegram: `${p.priority === 'urgent' ? '🚨' : '📢'} <b>${esc(p.title)}</b>\n\n${esc(p.body)}\n\n— ${esc(p.author ?? 'Organisers')}\n${tour}`,
      };
    case 'schedule_change':
      return {
        prefKey: 'schedule_change', url: '/itinerary',
        title: p.cancelled ? `❌ Cancelled: ${p.title}` : `🗓️ Schedule change: ${p.title}`, body: p.cancelled ? 'This plan was cancelled.' : `Now ${dhaka(p.starts_at)}${p.location ? ` at ${p.location}` : ''}`,
        telegram: `🗓️ <b>SCHEDULE ${p.cancelled ? 'CANCELLED' : 'CHANGE'}</b>\n\n${esc(p.title)}\n${p.cancelled ? 'This plan has been cancelled.' : `When: ${esc(dhaka(p.starts_at))}${p.old_starts_at && p.old_starts_at !== p.starts_at ? ` (was ${esc(dhaka(p.old_starts_at))})` : ''}${p.location ? `\nWhere: ${esc(p.location)}` : ''}${p.maps_url ? `\n<a href="${esc(p.maps_url)}">Open in Maps</a>` : ''}`}\n\n${tour}`,
      };
    case 'settlement': {
      const s = p.summary ?? {};
      // deno-lint-ignore no-explicit-any
      const plan = (p.plan ?? []).map((l: any) => `• ${esc(l.from)} → ${esc(l.to)}: ${taka(l.amount_paisa)}`).join('\n') || 'Everyone is settled ✅';
      return {
        prefKey: 'settlement', url: '/settlement',
        title: '🧮 Final settlement published', body: `${(p.plan ?? []).length} transfer(s) to settle up. Tap to see yours.`,
        telegram: `🧮 <b>FINAL SETTLEMENT</b>\n\nCollected: ${taka(s.confirmed_collection_paisa)}\nTotal expenses: ${taka(s.confirmed_expenses_paisa)}\nCost per person (avg): ${taka(s.average_cost_per_person_paisa)}\nLeft in fund: ${taka(s.available_fund_paisa)}\n\n<b>Transfers</b>\n${plan}\n\n${tour} 🌴`,
      };
    }
    case 'test':
    default:
      return { prefKey: 'announcement', url: '/', title: '✅ Notifications are working', body: `${p.tour_name ?? "ST. MARTIN '26"} can reach this device.`, telegram: `✅ Test message from ${tour}. Notifications are connected.` };
  }
}
