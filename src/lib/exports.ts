/**
 * PDF / Excel / CSV / JSON exports. Everything is generated in the browser from
 * data the signed-in user is already allowed to read (RLS applies), so a member
 * can never export more than they can see. PDFs use "BDT" because the standard
 * PDF fonts have no ৳ glyph.
 */
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import writeXlsxFile from 'write-excel-file/browser';
import { supabase } from './supabase';
import { formatTaka, paisaToDecimalString } from './money';
import { downloadBlob, fmtDate, fmtDateTime } from './utils';
import { ENTRY_LABEL, GROUP_LABEL, METHOD_LABEL, SPLIT_LABEL } from './labels';
import type {
  Allocation, BudgetReport, Category, Disbursement, Expense, FeedPayment, LedgerEntry, MemberFinancials, Payment, PlanLine, Settlement, Summary, Tour,
} from './types';

const bdt = (p: number) => formatTaka(p, { symbol: false, decimals: 'always' }).replace(/^/, 'BDT ').replace('BDT −', '−BDT ');

export interface ReportData {
  tour: Tour; summary: Summary; members: MemberFinancials[]; budget: BudgetReport[]; expenses: Expense[]; allocations: Allocation[];
  categories: Category[]; payments: (Payment | FeedPayment)[]; ledger: LedgerEntry[]; disbursements: Disbursement[];
  settlements: Settlement[]; plan: PlanLine[]; isAdmin: boolean;
}

async function must<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

export async function loadReportData(tourId: string, isAdmin: boolean): Promise<ReportData> {
  const [tour, summary, members, budget, expenses, categories, payments, ledger, disbursements, settlements, plan] = await Promise.all([
    must<Tour>(supabase.from('tours').select('*').eq('id', tourId).single()),
    must<Summary>(supabase.rpc('tour_financial_summary', { p_tour: tourId })),
    must<MemberFinancials[]>(supabase.rpc('member_financials', { p_tour: tourId })),
    must<BudgetReport[]>(supabase.rpc('budget_report', { p_tour: tourId })),
    must<Expense[]>(supabase.from('expenses').select('*').eq('tour_id', tourId).order('spent_at')),
    must<Category[]>(supabase.from('expense_categories').select('*').eq('tour_id', tourId)),
    isAdmin
      ? must<Payment[]>(supabase.from('payments').select('*').eq('tour_id', tourId).order('paid_at'))
      : must<FeedPayment[]>(supabase.rpc('payment_feed', { p_tour: tourId })),
    must<LedgerEntry[]>(supabase.from('financial_ledger').select('*').eq('tour_id', tourId).order('id').limit(10000)),
    must<Disbursement[]>(supabase.from('disbursements').select('*').eq('tour_id', tourId).order('paid_at')),
    must<Settlement[]>(supabase.from('settlements').select('*').eq('tour_id', tourId).order('paid_at')),
    must<PlanLine[]>(supabase.rpc('settlement_plan', { p_tour: tourId })),
  ]);
  const ids = expenses.map((e) => e.id);
  const allocations: Allocation[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    allocations.push(...(await must<Allocation[]>(supabase.from('expense_allocations').select('*').in('expense_id', ids.slice(i, i + 150)))));
  }
  return { tour, summary, members, budget, expenses, allocations, categories, payments, ledger, disbursements, settlements, plan, isAdmin };
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------
const NAVY: [number, number, number] = [10, 31, 51];
const LAGOON: [number, number, number] = [43, 196, 180];

function pdfDoc(title: string, d: ReportData) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, w, 86, 'F');
  doc.setFillColor(...LAGOON);
  doc.rect(0, 86, w, 4, 'F');
  doc.setTextColor(216, 245, 241);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text("ST. MARTIN '26", 40, 40);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(d.tour.tagline ?? '8 Friends. One Island. Endless Memories.', 40, 58);
  doc.setFontSize(12);
  doc.text(title, w - 40, 40, { align: 'right' });
  doc.setFontSize(9);
  doc.text(`Generated ${fmtDateTime(new Date().toISOString())} (Asia/Dhaka) · Currency: BDT`, w - 40, 58, { align: 'right' });
  doc.setTextColor(20, 30, 40);
  return doc;
}

function footer(doc: jsPDF) {
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    const h = doc.internal.pageSize.getHeight();
    doc.text(`Page ${i} of ${pages} · Figures come from the confirmed ledger; pending items are not included in balances.`, 40, h - 20);
  }
}

const tableStyle = {
  styles: { fontSize: 8.5, cellPadding: 4 },
  headStyles: { fillColor: NAVY, textColor: [216, 245, 241] as [number, number, number] },
  alternateRowStyles: { fillColor: [244, 249, 248] as [number, number, number] },
  margin: { left: 40, right: 40 },
};

function lastY(doc: jsPDF) {
  return ((doc as any).lastAutoTable?.finalY ?? 100) + 22;
}

function summaryRows(s: Summary): [string, string][] {
  return [
    ['Total estimated budget', bdt(s.total_budget_paisa)],
    ['Total confirmed collection', bdt(s.confirmed_collection_paisa)],
    ['Pending verification', bdt(s.pending_verification_paisa)],
    ['Outstanding member payments', bdt(s.outstanding_payments_paisa)],
    ['Total confirmed expenses', bdt(s.confirmed_expenses_paisa)],
    ['  paid from group fund', bdt(s.fund_expenses_paisa)],
    ['  paid personally by members', bdt(s.member_funded_expenses_paisa)],
    ['Reimbursements paid', bdt(s.reimbursements_paid_paisa)],
    ['Refunds paid', bdt(s.refunds_paid_paisa)],
    ['Available group fund', bdt(s.available_fund_paisa)],
    ['Upcoming + committed (unpaid)', bdt(s.upcoming_expenses_paisa + s.committed_unpaid_paisa)],
    ['Remaining projected budget', bdt(s.remaining_projected_budget_paisa)],
    ['Average cost per person', bdt(s.average_cost_per_person_paisa)],
    ['Budget utilisation', `${(s.budget_utilization_bp / 100).toFixed(1)}%`],
  ];
}

export function fullReportPdf(d: ReportData) {
  const doc = pdfDoc('Financial report', d);
  const cat = new Map(d.categories.map((c) => [c.id, c.name]));
  const names = new Map(d.members.map((m) => [m.member_id, m.display_name]));
  autoTable(doc, { ...tableStyle, startY: 110, head: [['Summary', 'Amount']], body: summaryRows(d.summary), columnStyles: { 1: { halign: 'right' } } });
  autoTable(doc, {
    ...tableStyle, startY: lastY(doc), head: [['Member', 'Target', 'Contributed', 'Pending', 'Paid personally', 'Share of expenses', 'Balance']],
    body: d.members.map((m) => [m.display_name, bdt(m.target_paisa), bdt(m.contributed_paisa), bdt(m.pending_paisa), bdt(m.fronted_paisa), bdt(m.share_paisa), bdt(m.balance_paisa)]),
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
  });
  autoTable(doc, {
    ...tableStyle, startY: lastY(doc), head: [['Budget line', 'Estimated', 'Actual', 'Committed', 'Remaining', 'Over', 'Used']],
    body: d.budget.map((b) => [GROUP_LABEL[b.budget_group], bdt(b.estimated_paisa), bdt(b.actual_paisa), bdt(b.committed_paisa + b.upcoming_paisa), bdt(b.remaining_paisa), bdt(b.over_budget_paisa), `${(b.utilization_bp / 100).toFixed(0)}%`]),
  });
  autoTable(doc, {
    ...tableStyle, startY: lastY(doc), head: [['Date', 'Expense', 'Category', 'Paid by', 'Split', 'Status', 'Amount']],
    body: d.expenses.filter((e) => e.status !== 'rejected').map((e) => [
      fmtDate(e.spent_at), e.title, cat.get(e.category_id) ?? '', e.payment_source === 'group_fund' ? 'Group fund' : names.get(e.paid_by_member_id!) ?? '',
      SPLIT_LABEL[e.split_method], e.status, bdt(e.amount_paisa)]),
    columnStyles: { 6: { halign: 'right' } },
  });
  footer(doc);
  doc.save(`st-martin-26-financial-report-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function memberStatementPdf(d: ReportData, memberId: string) {
  const m = d.members.find((x) => x.member_id === memberId);
  if (!m) throw new Error('Member not found');
  const doc = pdfDoc(`Statement · ${m.display_name}`, d);
  autoTable(doc, {
    ...tableStyle, startY: 110, head: [['', 'Amount']], columnStyles: { 1: { halign: 'right' } },
    body: [
      ['Contribution target', bdt(m.target_paisa)], ['Confirmed contributions', bdt(m.contributed_paisa)],
      ['Pending verification', bdt(m.pending_paisa)], ['Outstanding contribution', bdt(m.outstanding_paisa)],
      ['Paid personally for the group', bdt(m.fronted_paisa)], ['Reimbursed', bdt(m.reimbursed_paisa)],
      ['Refunded', bdt(m.refunded_paisa)], ['Share of tour expenses', bdt(m.share_paisa)], ['Settlements (net)', bdt(m.settlement_net_paisa)],
      [m.balance_paisa >= 0 ? 'Group owes you' : 'You owe the group', bdt(Math.abs(m.balance_paisa))],
    ],
  });
  const share = new Map(d.allocations.filter((a) => a.member_id === memberId).map((a) => [a.expense_id, a.share_paisa]));
  autoTable(doc, {
    ...tableStyle, startY: lastY(doc), head: [['Date', 'Expense', 'Total', 'Your share']],
    body: d.expenses.filter((e) => e.status === 'approved' && share.has(e.id)).map((e) => [fmtDate(e.spent_at), e.title, bdt(e.amount_paisa), bdt(share.get(e.id)!)]),
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } },
  });
  autoTable(doc, {
    ...tableStyle, startY: lastY(doc), head: [['Date', 'Ledger entry', 'Amount']],
    body: d.ledger.filter((l) => l.account === 'member' && l.member_id === memberId).map((l) => [fmtDate(l.created_at), `${ENTRY_LABEL[l.entry_type]}${l.is_reversal ? ' (reversal)' : ''} — ${l.memo ?? ''}`, bdt(l.amount_paisa)]),
    columnStyles: { 2: { halign: 'right' } },
  });
  footer(doc);
  doc.save(`st-martin-26-statement-${m.display_name.toLowerCase()}.pdf`);
}

export function settlementPdf(d: ReportData) {
  const doc = pdfDoc('Final settlement', d);
  const s = d.summary;
  autoTable(doc, {
    ...tableStyle, startY: 110, head: [['Totals', 'Amount']], columnStyles: { 1: { halign: 'right' } },
    body: [
      ['Total money collected', bdt(s.confirmed_collection_paisa)], ['Total group expenses (from fund)', bdt(s.fund_expenses_paisa)],
      ['Total member-funded expenses', bdt(s.member_funded_expenses_paisa)], ['Total allocated expenses', bdt(s.confirmed_expenses_paisa)],
      ['Reimbursements', bdt(s.reimbursements_paid_paisa)], ['Refunds', bdt(s.refunds_paid_paisa)], ['Surplus in group fund', bdt(s.available_fund_paisa)],
    ],
  });
  autoTable(doc, {
    ...tableStyle, startY: lastY(doc), head: [['Member', 'Contributed', 'Final cost', 'Outstanding dues', 'Payable / receivable']],
    body: d.members.map((m) => [m.display_name, bdt(m.contributed_paisa), bdt(m.share_paisa), bdt(m.outstanding_paisa),
      m.balance_paisa === 0 ? 'Settled' : m.balance_paisa > 0 ? `Receives ${bdt(m.balance_paisa)}` : `Pays ${bdt(-m.balance_paisa)}`]),
  });
  autoTable(doc, {
    ...tableStyle, startY: lastY(doc), head: [['Suggested transfer', 'Amount']], columnStyles: { 1: { halign: 'right' } },
    body: d.plan.length ? d.plan.map((p) => [`${p.from_name} pays ${p.to_name}`, bdt(p.amount_paisa)]) : [['Everyone is settled', '—']],
  });
  footer(doc);
  doc.save(`st-martin-26-settlement-${new Date().toISOString().slice(0, 10)}.pdf`);
}

// ---------------------------------------------------------------------------
// Excel / CSV / JSON
// ---------------------------------------------------------------------------
type Cell = { value: string | number | null; type?: StringConstructor | NumberConstructor; fontWeight?: 'bold'; format?: string };
const head = (labels: string[]): Cell[] => labels.map((value) => ({ value, fontWeight: 'bold' }));
const taka = (p: number): Cell => ({ value: Number(paisaToDecimalString(p)), type: Number, format: '#,##0.00' });

export async function expensesXlsx(d: ReportData) {
  const cat = new Map(d.categories.map((c) => [c.id, c.name]));
  const names = new Map(d.members.map((m) => [m.member_id, m.display_name]));
  const rows: Cell[][] = [head(['Date (Dhaka)', 'Title', 'Category', 'Subcategory', 'Amount (BDT)', 'Paid by', 'Split', 'Status', 'Vendor', 'Location', 'Reference', 'Participants'])];
  for (const e of d.expenses) {
    const parts = d.allocations.filter((a) => a.expense_id === e.id).map((a) => `${names.get(a.member_id)}: ${paisaToDecimalString(a.share_paisa)}`).join('; ');
    rows.push([{ value: fmtDateTime(e.spent_at) }, { value: e.title }, { value: cat.get(e.category_id) ?? '' }, { value: e.subcategory_id ? cat.get(e.subcategory_id) ?? '' : '' },
      taka(e.amount_paisa), { value: e.payment_source === 'group_fund' ? 'Group fund' : names.get(e.paid_by_member_id!) ?? '' }, { value: SPLIT_LABEL[e.split_method] },
      { value: e.status }, { value: e.vendor ?? '' }, { value: e.location ?? '' }, { value: e.transaction_ref ?? '' }, { value: parts }]);
  }
  downloadBlob(await writeXlsxFile(rows as any, { sheet: 'Expenses' } as any).toBlob(), 'st-martin-26-expenses.xlsx');
}

export async function paymentsXlsx(d: ReportData) {
  const names = new Map(d.members.map((m) => [m.member_id, m.display_name]));
  const rows: Cell[][] = [head(['Paid at (Dhaka)', 'Member', 'Amount (BDT)', 'Method', 'Status', 'Verified at', ...(d.isAdmin ? ['Transaction ID', 'Notes'] : [])])];
  for (const p of d.payments) {
    const full = p as Payment;
    rows.push([{ value: fmtDateTime(p.paid_at) }, { value: names.get(p.member_id) ?? '' }, taka(p.amount_paisa), { value: METHOD_LABEL[p.method] }, { value: p.status },
      { value: p.verified_at ? fmtDateTime(p.verified_at) : '' }, ...(d.isAdmin ? [{ value: full.transaction_ref ?? '' }, { value: full.notes ?? '' }] : [])]);
  }
  downloadBlob(await writeXlsxFile(rows as any, { sheet: 'Payments' } as any).toBlob(), 'st-martin-26-payments.xlsx');
}

export function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  // Neutralise spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function ledgerCsv(d: ReportData) {
  const names = new Map(d.members.map((m) => [m.member_id, m.display_name]));
  const lines = [['id', 'created_at', 'transaction_id', 'type', 'account', 'member', 'amount_bdt', 'is_reversal', 'source', 'source_id', 'memo'].join(',')];
  for (const l of d.ledger) {
    lines.push([l.id, l.created_at, l.entry_group, l.entry_type, l.account, l.member_id ? names.get(l.member_id) : 'Group fund',
      paisaToDecimalString(l.amount_paisa), l.is_reversal, l.source_table, l.source_id, l.memo].map(csvEscape).join(','));
  }
  downloadBlob(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }), 'st-martin-26-ledger.csv');
}

export async function backupJson(tourId: string) {
  const { data, error } = await supabase.rpc('export_tour_backup', { p_tour: tourId });
  if (error) throw error;
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `st-martin-26-backup-${new Date().toISOString().slice(0, 10)}.json`);
}
