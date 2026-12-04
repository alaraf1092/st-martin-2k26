/**
 * Money helpers. All amounts are integer paisa (1 ৳ = 100 paisa).
 * Values are kept as JS numbers but only ever as safe integers: no
 * floating-point multiplication or division is performed on money.
 */

export type Paisa = number;

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function assertPaisa(value: unknown): asserts value is Paisa {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`Invalid money value: ${String(value)}`);
  }
}

/** Convert anything Supabase returns for a bigint column (number or numeric string) to paisa. */
export function toPaisa(value: unknown): Paisa {
  if (value === null || value === undefined) return 0;
  const n = typeof value === 'string' ? Number(value) : (value as number);
  assertPaisa(n);
  return n;
}

/**
 * Parse user input like "2,400", "2400.5", "৳ 1,234.56" or Bangla digits
 * into paisa using string arithmetic only. Returns null if invalid.
 */
export function parseTaka(input: string): Paisa | null {
  if (typeof input !== 'string') return null;
  const normalized = input
    .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
    .replace(/[৳,\s]/g, '')
    .replace(/^tk\.?/i, '');
  if (!/^\d{1,9}(\.\d{0,2})?$/.test(normalized)) return null;
  const [whole, frac = ''] = normalized.split('.');
  const paisa = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return Number.isSafeInteger(paisa) ? paisa : null;
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function toBanglaDigits(s: string): string {
  return s.replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}

export interface FormatOptions {
  /** Always show two decimals (default: only when non-zero paisa). */
  decimals?: 'auto' | 'always' | 'never';
  sign?: boolean;
  symbol?: boolean;
  bangla?: boolean;
  compact?: boolean;
}

/** 240000 -> "৳2,400"; 240050 -> "৳2,400.50" */
export function formatTaka(paisa: Paisa, opts: FormatOptions = {}): string {
  const { decimals = 'auto', sign = false, symbol = true, bangla = false, compact = false } = opts;
  const p = toPaisa(paisa);
  const neg = p < 0;
  const abs = Math.abs(p);
  const whole = Math.trunc(abs / 100);
  const frac = abs % 100;
  let body: string;
  if (compact && whole >= 100000) {
    // Lakh notation, e.g. 1.25L — display only, rounded down to 2 decimals via integer math.
    const hundredths = Math.trunc((whole * 100) / 100000);
    body = `${Math.trunc(hundredths / 100)}.${String(hundredths % 100).padStart(2, '0')}L`;
  } else if (compact && whole >= 1000) {
    const tenths = Math.trunc((whole * 10) / 1000);
    body = `${Math.trunc(tenths / 10)}${tenths % 10 ? '.' + (tenths % 10) : ''}k`;
  } else {
    body = groupThousands(String(whole));
    if (decimals === 'always' || (decimals === 'auto' && frac !== 0)) body += '.' + String(frac).padStart(2, '0');
  }
  let out = (symbol ? '৳' : '') + body;
  if (neg) out = '−' + out;
  else if (sign && p > 0) out = '+' + out;
  return bangla ? toBanglaDigits(out) : out;
}

/** Plain decimal string for inputs/exports: 240050 -> "2400.50" */
export function paisaToDecimalString(paisa: Paisa): string {
  const p = toPaisa(paisa);
  const abs = Math.abs(p);
  return `${p < 0 ? '-' : ''}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Integer percentage in basis points: part/whole -> 0..10000+ (floor). */
export function basisPoints(part: Paisa, whole: Paisa): number {
  if (whole <= 0) return part > 0 ? 10000 : 0;
  return Math.trunc((part * 10000) / whole);
}

export function formatBp(bp: number, digits = 0): string {
  const pct = bp / 100;
  return `${pct.toFixed(digits)}%`;
}

/** Parse "33.33" -> 3333 basis points; null if invalid. */
export function parsePercentToBp(input: string): number | null {
  const s = input.trim().replace('%', '');
  if (!/^\d{1,3}(\.\d{0,2})?$/.test(s)) return null;
  const [w, f = ''] = s.split('.');
  const bp = Number(w) * 100 + Number((f + '00').slice(0, 2));
  return bp <= 10000 ? bp : null;
}

export function sumPaisa(values: Paisa[]): Paisa {
  let total = 0;
  for (const v of values) total += toPaisa(v);
  assertPaisa(total);
  return total;
}
