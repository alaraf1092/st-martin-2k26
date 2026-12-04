import type { BudgetGroup, PaymentMethod } from './types';

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', cash: 'Cash', bank_transfer: 'Bank transfer', other: 'Other',
};
export const METHODS = Object.keys(METHOD_LABEL) as PaymentMethod[];

export const GROUP_LABEL: Record<BudgetGroup, string> = {
  transportation: 'Transportation', ship: 'Ship tickets', accommodation: 'Accommodation', food: 'Food',
  activities: 'Activities', shopping: 'Shopping', emergency: 'Emergency reserve', miscellaneous: 'Miscellaneous',
};
export const GROUP_COLOR: Record<BudgetGroup, string> = {
  transportation: '#2BC4B4', ship: '#0EA5E9', accommodation: '#F5B83D', food: '#E8505B',
  activities: '#2E9E6E', shopping: '#A78BFA', emergency: '#FB923C', miscellaneous: '#94A3B8',
};

export const SPLIT_LABEL = {
  equal_all: 'Everyone, equally', equal_selected: 'Selected members, equally', custom_amount: 'Custom amounts',
  percentage: 'By percentage', personal: 'One person (personal)',
} as const;

export const ROLE_LABEL = { super_admin: 'Super admin', treasurer: 'Treasurer', member: 'Member' } as const;

export const STATUS_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'muted' | 'info'> = {
  confirmed: 'ok', approved: 'ok', completed: 'ok', paid: 'ok', sent: 'ok', done: 'ok',
  pending: 'warn', planned: 'info', reserved: 'info', advance_paid: 'warn', processing: 'info', unpaid: 'warn',
  rejected: 'bad', reversed: 'muted', cancelled: 'muted', failed: 'bad', refunded: 'muted', skipped: 'muted',
};

export const ITINERARY_KINDS: Record<string, string> = {
  departure: 'Departure', meeting: 'Meeting point', bus: 'Bus', ship: 'Ship', check_in: 'Hotel check-in', check_out: 'Hotel check-out',
  sightseeing: 'Sightseeing', meal: 'Group meal', beach: 'Beach', chera_dwip: 'Chera Dwip', return: 'Return journey', reminder: 'Reminder', other: 'Other',
};

export const RECEIPT_KIND_LABEL = {
  payment_proof: 'Payment proof', expense_receipt: 'Expense receipt', hotel_receipt: 'Hotel receipt', ticket: 'Ticket',
  invoice: 'Booking invoice', document: 'Document', other: 'Other',
} as const;

export const ENTRY_LABEL: Record<string, string> = {
  contribution: 'Contribution', expense_fund: 'Paid from fund', expense_share: 'Expense share', member_fronted: 'Paid personally',
  reimbursement: 'Reimbursement', refund: 'Refund', settlement: 'Settlement',
};
