# Admin & treasurer guide

## Roles

| | Member | Treasurer | Super admin |
|---|:-:|:-:|:-:|
| See shared dashboard, members' balances, itinerary, polls | ✓ | ✓ | ✓ |
| Submit own payment (with proof), claim own expenses | ✓ | ✓ | ✓ |
| See own payment proofs and transaction IDs | ✓ | ✓ (everyone's) | ✓ (everyone's) |
| Confirm / reject / reverse payments, record payments for others | | ✓ | ✓ |
| Record, approve, correct, reverse expenses; planned costs | | ✓ | ✓ |
| Reimbursements, refunds, settlements, budgets, targets | | ✓ | ✓ |
| Announcements, itinerary, bookings & documents, polls | | ✓ | ✓ |
| Backup export, audit log, notification log | | ✓ | ✓ |
| Members, invites, roles, tour settings, finalise/reopen books, restore | | | ✓ |

The database enforces these rules (RLS and server functions). Hiding a button is only a convenience.

## Money in: contributions

1. Set **Budget planner → Everyone pays** (or **Use suggested**, which is the budget ÷ members going, rounded up to whole taka). Override per member with **Edit** (for someone joining for part of the trip).
2. Members pay by bKash, Nagad, Rocket, bank or cash, then **Add → Submit my payment** with the **transaction ID** and optionally a screenshot.
3. You get "1 item waiting" on Home. In **Approvals**, check the transaction ID in your own bKash/Nagad/Rocket/bank app, then **Confirm**. The fund and every dashboard update instantly and Telegram posts *PAYMENT RECEIVED*.
   - Wrong amount or not found? **Reject** with a reason. Nothing reaches the ledger and the member can resubmit.
   - Cash handed to you: **Add → Record a payment**, choose the member and keep **I received this money** on.
4. The same transaction ID can't be live twice (case-insensitive, per method). Double-tapping a button never creates two payments.

## Money out: expenses

- **Paid from the group fund:** Add → Add an expense → Who paid: *Group fund*. The app refuses if the fund doesn't hold enough cash; record it as paid by a member instead.
- **Paid by a member personally** (for example, Joy pays ৳2,400 for dinner): choose *A member, personally* and select Joy. Each of the 8 owes ৳300 and the group owes Joy ৳2,100. Pay him back later with **Reimburse**, or leave it for the final settlement.
- **Split options:** everyone equally · selected members (for example, only Al, Dhrubo, Joy and Dia pay ৳500 each of ৳2,000) · custom amounts (must add up exactly) · percentages (must total 100 %) · personal (one member).
- **Not paid yet:** turn on *Not paid yet (planned)*, plus *Committed* for a reservation you must still pay. These appear in "upcoming" and "committed but unpaid" without touching the cash. When paid, use **Approvals → Mark paid from fund**, or open it in Activity.
- **Member claims** arrive as pending in Approvals → Approve or Reject (with a reason).

## Fixing mistakes (nothing is ever silently edited)

- **Reverse** (Activity → open the item → Reverse) posts equal-and-opposite ledger entries. The original stays visible with your reason, and the group is notified.
- **Correct** an expense (Activity → Correct) reverses the original and posts a new version linked to it, with a mandatory reason.
- Every change records who, when, old value, new value, reason and transaction ID: **Admin → Audit & backup → Audit log**.
- **Admin → Audit & backup → Check ledger** confirms that every transaction balances and fund cash = Σ member balances.

## Reimbursements and refunds

**Add → Reimburse, refund or settle.**
- *Reimburse*: fund pays a member back for expenses they paid personally. Capped at what they are still owed, so it can't be paid twice.
- *Refund*: fund returns surplus to a member. Capped at their positive balance.

## End of tour: settlement

1. Make sure Approvals is empty.
2. **Settlement** shows each member's contribution, personal payments, final cost and whether they *receive* or *pay*, plus the suggested transfers. "Group fund" means you pay out from (or collect into) the fund.
3. **Publish to Telegram** posts the summary and transfers.
4. When money changes hands, press **Mark paid** on that line. Each line can only be paid once; a second attempt is refused.
5. When every balance is zero, the super admin presses **Finalise and lock**. After that nothing can be recorded. **Reopen books** requires a reason and is logged.
6. Download **Final settlement (PDF)** and a **Full backup (JSON)** from Reports.

## Notifications

- Telegram setup: [TELEGRAM_SETUP.md](TELEGRAM_SETUP.md). **Admin → Notifications → Send test** checks it.
- Members enable phone push in **Settings** (iPhone: install to Home Screen first, iOS 16.4+). Each member picks which kinds they want.
- Payment reminders go out 7, 3 and 1 days before the contribution deadline (editable in Admin → Tour) to members who still owe, by push and in the group.
- Budget alerts fire once at 80 %, 90 % and 100 % of each category and of the total.

## Backups

- **Reports → Full backup (JSON)** after each big day, and at the end. Store it privately: it contains real financial data. Never commit it to GitHub.
- **Admin → Restore copy** imports a backup as a *new, locked* tour and verifies every balance against the backup's checksum. The live books are never overwritten.
- Supabase's own daily backups are a paid feature; the JSON export is your free backup.

## Members

- **Add member / Edit**: rename, set *Going / Tentative / Withdrawn*. Withdrawn members are left out of "everyone" splits from then on; past records are unchanged.
- **Invite code**: one-time and shown once. Generate a new one if it's lost (the old one stops working).
- **Unlink**: removes a lost or old account's access; their records stay.
- A tour always keeps at least one super admin.

## Reusing for a future tour

A super admin can create another tour with `create_tour` (members, categories and checklist are seeded). Each tour's data is fully separate. If you belong to several tours, switch between them in Settings.
