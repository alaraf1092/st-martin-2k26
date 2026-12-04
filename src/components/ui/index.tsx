import { forwardRef, useEffect, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatTaka, type FormatOptions } from '@/lib/money';
import { signedUrl } from '@/lib/storage';
import { STATUS_TONE } from '@/lib/labels';
import { useI18n } from '@/lib/i18n';

// ---------------------------------------------------------------------------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-lagoon text-abyss hover:bg-lagoon-light font-semibold shadow-[0_8px_20px_-12px_rgba(43,196,180,.8)]',
  secondary: 'surface hover:bg-[rgb(var(--surface-2))] font-semibold',
  ghost: 'hover:bg-[rgb(var(--surface-2))]',
  danger: 'bg-coral text-white hover:bg-coral/90 font-semibold',
  quiet: 'text-[rgb(var(--accent))] hover:underline underline-offset-4 px-0',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ variant = 'primary', size = 'md', loading, icon, className, children, disabled, ...rest }, ref) => (
  <button
    ref={ref}
    type="button"
    disabled={disabled || loading}
    className={cn(
      'inline-flex items-center justify-center gap-2 rounded-xl transition-colors disabled:opacity-50 disabled:pointer-events-none select-none',
      size === 'sm' ? 'h-9 px-3 text-sm' : size === 'lg' ? 'h-12 px-5 text-base' : 'h-11 px-4 text-[15px]',
      VARIANTS[variant],
      className,
    )}
    {...rest}
  >
    {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
    {children}
  </button>
));
Button.displayName = 'Button';

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn('grid h-10 w-10 place-items-center rounded-xl hover:bg-[rgb(var(--surface-2))] transition-colors', className)} {...rest}>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
export function Card({ className, children, as: As = 'section', ...rest }: { className?: string; children: ReactNode; as?: any; [k: string]: unknown }) {
  return (
    <As className={cn('surface rounded-2xl p-4 shadow-sandlift dark:shadow-lift', className)} {...rest}>
      {children}
    </As>
  );
}

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-3 flex items-end justify-between gap-3', className)}>
      <h2 className="text-lg font-semibold">{children}</h2>
      {action}
    </div>
  );
}

// ---------------------------------------------------------------------------
const fieldBase = 'w-full rounded-xl surface px-3.5 text-[15px] outline-none transition-shadow placeholder:text-[rgb(var(--muted))] focus:ring-2 focus:ring-lagoon/60 disabled:opacity-60';

export function Field({ label, hint, error, children, htmlFor, className }: { label: string; hint?: string; error?: string | null; children: ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={htmlFor} className="block text-sm font-semibold">{label}</label>
      {children}
      {error ? <p className="text-sm neg" role="alert">{error}</p> : hint ? <p className="text-xs muted">{hint}</p> : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...rest }, ref) => (
  <input ref={ref} className={cn(fieldBase, 'h-11', className)} {...rest} />
));
Input.displayName = 'Input';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...rest }, ref) => (
  <textarea ref={ref} className={cn(fieldBase, 'min-h-[88px] py-2.5', className)} {...rest} />
));
Textarea.displayName = 'Textarea';

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...rest }, ref) => (
  <select ref={ref} className={cn(fieldBase, 'h-11 appearance-none bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-9', className)}
    style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238ca8b6' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }} {...rest}>
    {children}
  </select>
));
Select.displayName = 'Select';

/** Money input: user types taka; we keep the raw string and parse to paisa with string math. */
export function MoneyInput({ value, onChange, id, autoFocus, placeholder = '0' }: { value: string; onChange: (v: string) => void; id?: string; autoFocus?: boolean; placeholder?: string }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg muted">৳</span>
      <input id={id} inputMode="decimal" autoComplete="off" autoFocus={autoFocus} placeholder={placeholder} value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,০-৯]/g, ''))}
        className={cn(fieldBase, 'h-14 pl-9 font-display text-2xl font-semibold money')} />
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <label htmlFor={id} className="min-w-0">
        <span className="block font-medium">{label}</span>
        {description && <span className="block text-sm muted">{description}</span>}
      </label>
      <button type="button" id={id} role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50', checked ? 'bg-lagoon' : 'bg-[rgb(var(--line))]')}>
        <span className={cn('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[22px]' : 'translate-x-0.5')} />
      </button>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, className, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('flex gap-1 overflow-x-auto rounded-xl bg-[rgb(var(--surface-2))] p-1 scrollbar-none', className)}>
      {options.map((o) => (
        <button type="button" key={o.value} role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn('whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
            value === o.value ? 'bg-[rgb(var(--surface))] shadow-sm' : 'muted hover:text-[rgb(var(--text))]')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
export function Badge({ children, tone, className }: { children: ReactNode; tone?: 'ok' | 'warn' | 'bad' | 'muted' | 'info'; className?: string }) {
  const t = tone ?? 'muted';
  const tones = {
    ok: 'bg-seagrass/15 text-[rgb(var(--pos))]',
    warn: 'bg-sun/20 text-amber-700 dark:text-sun',
    bad: 'bg-coral/15 text-[rgb(var(--neg))]',
    muted: 'bg-[rgb(var(--surface-2))] muted',
    info: 'bg-lagoon/15 text-[rgb(var(--accent))]',
  };
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold', tones[t], className)}>{children}</span>;
}
export const StatusBadge = ({ status }: { status: string }) => (
  <Badge tone={STATUS_TONE[status] ?? 'muted'}>{status.replace('_', ' ').replace(/^\w/, (c) => c.toUpperCase())}</Badge>
);

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton h-4', className)} aria-hidden />;
}
export function LoadingList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="h-10 w-10 rounded-full" />
          <div className="flex-1 space-y-2"><Skeleton className="w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </div>
  );
}

export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {icon && <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-lagoon/15 text-[rgb(var(--accent))]">{icon}</div>}
      <p className="font-semibold">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = (error as { message?: string })?.message ?? 'Could not load this.';
  return (
    <div role="alert" className="rounded-xl border border-coral/40 bg-coral/10 p-3 text-sm">
      <p className="font-semibold neg">Could not load this section</p>
      <p className="muted">{msg}</p>
      {onRetry && <Button size="sm" variant="secondary" className="mt-2" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

// ---------------------------------------------------------------------------
export function Money({ paisa, className, ...opts }: { paisa: number; className?: string } & FormatOptions) {
  const { lang } = useI18n();
  return <span className={cn('money', className)}>{formatTaka(paisa, { bangla: lang === 'bn', ...opts })}</span>;
}

export function Progress({ value, max = 10000, tone = 'lagoon', className, label }: { value: number; max?: number; tone?: 'lagoon' | 'sun' | 'coral' | 'seagrass'; className?: string; label?: string }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(max, 1)) * 100));
  const colors = { lagoon: 'bg-lagoon', sun: 'bg-sun', coral: 'bg-coral', seagrass: 'bg-seagrass' };
  return (
    <div className={cn('h-2 overflow-hidden rounded-full bg-[rgb(var(--surface-2))]', className)} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className={cn('h-full rounded-full transition-[width] duration-700', colors[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}

// ---------------------------------------------------------------------------
export function Avatar({ name, initials, color, path, size = 40, className }: { name: string; initials: string; color: string; path?: string | null; size?: number; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (path) signedUrl('avatars', path, 3600).then((u) => live && setUrl(u)).catch(() => live && setUrl(null));
    else setUrl(null);
    return () => { live = false; };
  }, [path]);
  return (
    <span className={cn('relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-display font-semibold text-abyss', className)}
      style={{ width: size, height: size, background: color, fontSize: size * 0.38 }} aria-label={name} role="img">
      {url ? <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" /> : initials}
    </span>
  );
}

// ---------------------------------------------------------------------------
/** Bottom sheet on mobile, centred dialog on desktop. */
export function Sheet({ open, onOpenChange, title, description, children, footer, wide }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-abyss/60 backdrop-blur-[2px] data-[state=open]:animate-in" />
        <Dialog.Content
          className={cn('fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-[26px] bg-[rgb(var(--surface))] shadow-2xl outline-none',
            'md:inset-auto md:left-1/2 md:top-1/2 md:max-h-[86vh] md:w-full md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[24px]', wide ? 'md:max-w-2xl' : 'md:max-w-lg')}
        >
          <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-[rgb(var(--line))] md:hidden" aria-hidden />
          <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-3">
            <div>
              <Dialog.Title className="font-display text-xl font-semibold">{title}</Dialog.Title>
              {description ? <Dialog.Description className="mt-0.5 text-sm muted">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
            </div>
            <Dialog.Close asChild><IconButton label="Close"><X className="h-5 w-5" /></IconButton></Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
          {footer && <div className="safe-bottom border-t hairline px-5 pt-3">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Confirmation with optional mandatory reason (used for reversals, rejections, corrections). */
export function ConfirmDialog({ open, onOpenChange, title, body, confirmLabel, danger, requireReason, reasonLabel = 'Reason', onConfirm, loading }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; body?: ReactNode; confirmLabel: string; danger?: boolean;
  requireReason?: boolean; reasonLabel?: string; onConfirm: (reason: string) => void; loading?: boolean;
}) {
  const [reason, setReason] = useState('');
  useEffect(() => { if (!open) setReason(''); }, [open]);
  const id = useId();
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title}
      footer={
        <div className="flex gap-2 pb-1">
          <Button variant="secondary" className="flex-1" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'primary'} className="flex-1" loading={loading} disabled={requireReason && reason.trim().length < 3}
            onClick={() => onConfirm(reason.trim())}>{confirmLabel}</Button>
        </div>
      }>
      {body && <div className="text-[15px] muted">{body}</div>}
      {requireReason && (
        <Field label={reasonLabel} htmlFor={id} hint="Saved permanently in the audit log." className="mt-4">
          <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus />
        </Field>
      )}
    </Sheet>
  );
}

export function Row({ left, title, subtitle, right, onClick, className }: { left?: ReactNode; title: ReactNode; subtitle?: ReactNode; right?: ReactNode; onClick?: () => void; className?: string }) {
  const Comp: any = onClick ? 'button' : 'div';
  return (
    <Comp onClick={onClick} className={cn('flex w-full items-center gap-3 py-3 text-left', onClick && 'rounded-xl -mx-2 px-2 hover:bg-[rgb(var(--surface-2))] transition-colors', className)}>
      {left}
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{title}</div>
        {subtitle && <div className="truncate text-sm muted">{subtitle}</div>}
      </div>
      {right && <div className="shrink-0 text-right">{right}</div>}
    </Comp>
  );
}
