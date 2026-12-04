import { useNavigate } from 'react-router-dom';
import { Users } from 'lucide-react';
import { useTour } from '@/hooks/useSession';
import { useFigures, useRoles } from '@/hooks/data';
import { Avatar, Badge, Card, Empty, ErrorBox, LoadingList, Money, Progress } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { ROLE_LABEL } from '@/lib/labels';

export default function Members() {
  const { tourId } = useTour();
  const { t } = useI18n();
  const nav = useNavigate();
  const figs = useFigures(tourId);
  const roles = useRoles(tourId);
  const rolesOf = (id: string) => (roles.data ?? []).filter((r) => r.member_id === id).map((r) => r.role as keyof typeof ROLE_LABEL);

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold">{t('Members')}</h1>
      <Card className="p-2 sm:p-3">
        {figs.isLoading ? <div className="p-3"><LoadingList rows={8} /></div> : figs.error ? <ErrorBox error={figs.error} onRetry={() => figs.refetch()} /> : !figs.data?.length ? <Empty icon={<Users />} title="No members" /> : (
          <ul className="divide-y hairline">
            {figs.data.map((m) => (
              <li key={m.member_id}>
                <button type="button" onClick={() => nav(`/members/${m.member_id}`)} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left hover:bg-[rgb(var(--surface-2))]">
                  <Avatar name={m.display_name} initials={m.initials} color={m.avatar_color} path={m.avatar_path} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold">{m.display_name}</span>
                      {rolesOf(m.member_id).map((r) => <Badge key={r} tone="info">{ROLE_LABEL[r]}</Badge>)}
                      {m.participation_status !== 'confirmed' && <Badge tone={m.participation_status === 'withdrawn' ? 'bad' : 'warn'}>{m.participation_status}</Badge>}
                      {!m.is_linked && <Badge>Not joined</Badge>}
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <Progress value={m.contributed_paisa} max={m.target_paisa || 1} tone={m.outstanding_paisa === 0 && m.target_paisa > 0 ? 'seagrass' : 'lagoon'} className="flex-1" label={`${m.display_name} contribution`} />
                      <span className="whitespace-nowrap text-xs muted"><Money paisa={m.contributed_paisa} /> / <Money paisa={m.target_paisa} /></span>
                    </div>
                  </div>
                  <div className="w-24 shrink-0 text-right">
                    <Money paisa={m.balance_paisa} sign className={`font-display font-semibold ${m.balance_paisa > 0 ? 'pos' : m.balance_paisa < 0 ? 'neg' : 'muted'}`} />
                    <p className="text-[11px] muted">{m.balance_paisa > 0 ? 'to receive' : m.balance_paisa < 0 ? 'owes' : 'settled'}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-xs muted">Balance = contributions + expenses paid personally − share of expenses − money received back. Pending payments are not counted until confirmed.</p>
    </div>
  );
}
