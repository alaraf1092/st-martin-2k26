// Row shapes used by the client (mirrors supabase/migrations). Money fields are integer paisa.
export type AppRole = 'super_admin' | 'treasurer' | 'member';
export type PaymentMethod = 'bkash' | 'nagad' | 'rocket' | 'cash' | 'bank_transfer' | 'other';
export type PaymentStatus = 'pending' | 'confirmed' | 'rejected' | 'reversed';
export type ExpenseStatus = 'planned' | 'pending' | 'approved' | 'rejected' | 'reversed';
export type PaymentSource = 'group_fund' | 'member';
export type BudgetGroup = 'transportation' | 'ship' | 'accommodation' | 'food' | 'activities' | 'shopping' | 'emergency' | 'miscellaneous';
export type Scenario = 'budget' | 'standard' | 'premium';
export type Participation = 'confirmed' | 'tentative' | 'withdrawn';
export type SplitMethodT = 'equal_all' | 'equal_selected' | 'custom_amount' | 'percentage' | 'personal';

export interface Tour {
  id: string; name: string; slug: string; tagline: string | null; destination: string | null; timezone: string;
  departure_at: string | null; return_at: string | null; status: 'planning' | 'active' | 'completed' | 'finalized';
  default_contribution_paisa: number; contribution_due_at: string | null; active_scenario: Scenario; is_demo: boolean;
  finalized_at: string | null;
}
export interface TourSettings {
  tour_id: string; telegram_enabled: boolean; push_enabled: boolean; budget_alert_thresholds: number[];
  reminder_days_before_due: number[]; allow_member_expense_claims: boolean; allow_member_polls: boolean;
  memory_wall_enabled: boolean; memory_max_upload_kb: number; hero_image_url: string | null; meeting_point: string | null;
  emergency_info: string | null;
}
export interface MyTour { tour_id: string; tour_name: string; tour_slug: string; member_id: string; display_name: string; roles: AppRole[] }
export interface Member {
  id: string; tour_id: string; user_id: string | null; display_name: string; initials: string; avatar_color: string;
  avatar_path: string | null; bio: string | null; participation_status: Participation; sort_order: number;
  notification_prefs: { telegram: boolean; push: boolean; kinds: Record<string, boolean> };
}
export interface MemberFinancials {
  member_id: string; display_name: string; initials: string; avatar_color: string; avatar_path: string | null;
  sort_order: number; participation_status: Participation; is_linked: boolean;
  target_paisa: number; contributed_paisa: number; pending_paisa: number; outstanding_paisa: number;
  fronted_paisa: number; share_paisa: number; reimbursed_paisa: number; refunded_paisa: number;
  unreimbursed_paisa: number; settlement_net_paisa: number; balance_paisa: number;
}
export interface Summary {
  status: Tour['status']; scenario: Scenario; member_count: number; total_budget_paisa: number; emergency_reserve_paisa: number;
  default_contribution_paisa: number; suggested_contribution_paisa: number; expected_collection_paisa: number;
  confirmed_collection_paisa: number; pending_verification_paisa: number; pending_verification_members: number;
  outstanding_payments_paisa: number; confirmed_expenses_paisa: number; fund_expenses_paisa: number;
  member_funded_expenses_paisa: number; available_fund_paisa: number; reimbursements_paid_paisa: number;
  refunds_paid_paisa: number; settlements_into_fund_paisa: number; upcoming_expenses_paisa: number;
  committed_unpaid_paisa: number; pending_claims_paisa: number; pending_claims_count: number;
  remaining_projected_budget_paisa: number; average_cost_per_person_paisa: number; budget_utilization_bp: number;
  ledger_entries: number; generated_at: string;
}
export interface Payment {
  id: string; tour_id: string; member_id: string; amount_paisa: number; paid_at: string; method: PaymentMethod;
  transaction_ref: string | null; proof_path: string | null; notes: string | null; status: PaymentStatus;
  submitted_by: string | null; verified_by: string | null; verified_at: string | null; rejection_reason: string | null;
  reversal_reason: string | null; created_at: string;
}
export interface FeedPayment { id: string; member_id: string; amount_paisa: number; method: PaymentMethod; status: PaymentStatus; paid_at: string; verified_at: string | null; created_at: string }
export interface Category { id: string; tour_id: string; parent_id: string | null; name: string; budget_group: BudgetGroup; icon: string | null; is_recurring: boolean; is_active: boolean; sort_order: number }
export interface Expense {
  id: string; tour_id: string; title: string; category_id: string; subcategory_id: string | null; amount_paisa: number;
  spent_at: string; payment_source: PaymentSource; paid_by_member_id: string | null; split_method: SplitMethodT;
  vendor: string | null; description: string | null; location: string | null; transaction_ref: string | null;
  receipt_path: string | null; booking_id: string | null; is_advance: boolean; is_committed: boolean; status: ExpenseStatus;
  split_spec: { participants?: string[]; custom?: { member_id: string; amount_paisa: number }[]; percent?: { member_id: string; basis_points: number }[] };
  recorded_by: string | null; approved_at: string | null; rejection_reason: string | null; reversal_reason: string | null;
  supersedes_id: string | null; created_at: string;
}
export interface Allocation { expense_id: string; member_id: string; share_paisa: number; basis_points: number | null }
export interface LedgerEntry {
  id: number; tour_id: string; entry_group: string; entry_type: 'contribution' | 'expense_fund' | 'expense_share' | 'member_fronted' | 'reimbursement' | 'refund' | 'settlement';
  account: 'fund' | 'member'; member_id: string | null; amount_paisa: number; is_reversal: boolean; source_table: string; source_id: string; memo: string | null; created_at: string;
}
export interface Disbursement { id: string; tour_id: string; member_id: string; kind: 'reimbursement' | 'refund'; amount_paisa: number; method: PaymentMethod; reference: string | null; status: 'completed' | 'reversed'; paid_at: string; notes: string | null; reversal_reason: string | null }
export interface Settlement { id: string; tour_id: string; from_member_id: string | null; to_member_id: string | null; amount_paisa: number; method: PaymentMethod; reference: string | null; status: 'completed' | 'reversed'; paid_at: string; reversal_reason: string | null }
export interface PlanLine { from_member_id: string | null; from_name: string; to_member_id: string | null; to_name: string; amount_paisa: number }
export interface BudgetRow { tour_id: string; scenario: Scenario; budget_group: BudgetGroup; estimated_paisa: number; notes: string | null }
export interface BudgetReport { budget_group: BudgetGroup; estimated_paisa: number; actual_paisa: number; committed_paisa: number; upcoming_paisa: number; remaining_paisa: number; over_budget_paisa: number; utilization_bp: number }
export interface Booking {
  id: string; tour_id: string; kind: 'bus' | 'train' | 'ship' | 'hotel' | 'activity' | 'other'; title: string; provider: string | null; booking_ref: string | null;
  status: 'planned' | 'reserved' | 'confirmed' | 'cancelled'; payment_status: 'unpaid' | 'advance_paid' | 'paid' | 'refunded';
  total_paisa: number | null; advance_paisa: number | null; starts_at: string | null; ends_at: string | null; responsible_member_id: string | null; notes: string | null;
}
export interface Receipt {
  id: string; tour_id: string; kind: 'payment_proof' | 'expense_receipt' | 'hotel_receipt' | 'ticket' | 'invoice' | 'document' | 'other';
  bucket: 'payment-proofs' | 'receipts' | 'documents'; storage_path: string; file_name: string; mime_type: string; size_bytes: number;
  title: string | null; member_id: string | null; payment_id: string | null; expense_id: string | null; booking_id: string | null;
  amount_paisa: number | null; transaction_ref: string | null; created_at: string;
}
export interface ItineraryItem { id: string; tour_id: string; kind: string; title: string; starts_at: string; ends_at: string | null; location_name: string | null; maps_url: string | null; notes: string | null; is_important: boolean; is_cancelled: boolean }
export interface ChecklistItem { id: string; tour_id: string; title: string; is_shared: boolean; owner_member_id: string | null; assigned_member_id: string | null; sort_order: number }
export interface ChecklistProgress { item_id: string; member_id: string; checked_at: string }
export interface Poll { id: string; tour_id: string; question: string; description: string | null; multiple_choice: boolean; is_anonymous: boolean; allow_vote_change: boolean; closes_at: string | null; closed_at: string | null; created_by_member: string | null; created_at: string }
export interface PollResult { option_id: string; label: string; sort_order: number; votes: number; voters: string[] | null; my_vote: boolean }
export interface Announcement { id: string; tour_id: string; title: string; body: string; priority: 'normal' | 'high' | 'urgent'; is_pinned: boolean; notify: boolean; author_member_id: string | null; created_at: string }
export interface MemoryPost { id: string; tour_id: string; member_id: string; image_path: string; width: number | null; height: number | null; caption: string | null; taken_at: string | null; created_at: string }
export interface MemoryReaction { post_id: string; member_id: string; emoji: string }
export interface AuditLog { id: number; tour_id: string; actor_user: string | null; action: string; table_name: string; record_id: string | null; old_value: any; new_value: any; reason: string | null; entry_group: string | null; created_at: string }
export interface NotificationEvent { id: string; event_key: string; kind: string; status: string; attempts: number; last_error: string | null; created_at: string; processed_at: string | null; payload: any }
