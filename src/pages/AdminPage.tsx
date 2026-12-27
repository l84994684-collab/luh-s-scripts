import { useEffect, useState } from 'react';
import { DollarSign, KeyRound, Megaphone, Plus, ShieldCheck, Users } from 'lucide-react';
import { apiFetch, formatCurrency, formatDate } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, Input, PageHeader, StatCard, StatusBadge } from '../components/ui';

export function AdminPage() {
  const { account, toast } = useAuth();
  const [data, setData] = useState<any>(null);
  const [inviteNote, setInviteNote] = useState('');
  const [ann, setAnn] = useState({ title: '', message: '' });

  const load = async () => {
    const d = await apiFetch('/api/admin/overview');
    setData(d);
  };

  useEffect(() => {
    if (account?.role === 'admin') load();
  }, [account]);

  if (account?.role !== 'admin') {
    return (
      <GlassCard className="p-10 text-center">
        <h2 className="text-lg font-bold text-rose-400">Access Restricted</h2>
        <p className="text-sm text-slate-400 mt-1">This console is reserved exclusively for platform owners.</p>
      </GlassCard>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Administrator Console"
        description="Platform-wide revenue, developer accounts, configurable plan limits, invitations, and announcements."
      />

      {data && (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Developers" value={data.stats.total_developers} icon={Users} accent="indigo" />
            <StatCard label="Subscriptions" value={data.stats.active_subscriptions} icon={ShieldCheck} accent="emerald" />
            <StatCard label="Total Revenue" value={`$${data.stats.revenue_usd.toLocaleString()}`} icon={DollarSign} accent="cyan" />
            <StatCard label="Total Licenses" value={data.stats.total_licenses} icon={KeyRound} accent="amber" />
          </div>

          {/* Global Registration Mode */}
          <GlassCard className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-white">Registration Mode</div>
              <div className="text-xs text-slate-400">Current: <strong className="text-indigo-300 uppercase">{data.settings.registration_mode}</strong></div>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={data.settings.registration_mode === 'open' ? 'primary' : 'secondary'}
                onClick={async () => { await apiFetch('/api/admin/settings', { method: 'PATCH', body: JSON.stringify({ registration_mode: 'open' }) }); toast('Open registration enabled.'); load(); }}
              >
                Open Signup
              </Button>
              <Button
                size="sm"
                variant={data.settings.registration_mode === 'invite_only' ? 'primary' : 'secondary'}
                onClick={async () => { await apiFetch('/api/admin/settings', { method: 'PATCH', body: JSON.stringify({ registration_mode: 'invite_only' }) }); toast('Invite-only mode enabled.'); load(); }}
              >
                Invite Only
              </Button>
            </div>
          </GlassCard>

          <div className="grid lg:grid-cols-2 gap-6">
            {/* Developers */}
            <GlassCard className="p-5">
              <h2 className="text-sm font-semibold text-white mb-3">Registered Developers</h2>
              <div className="space-y-2 text-xs">
                {data.developers.map((dev: any) => (
                  <div key={dev.id} className="p-3 rounded-xl bg-white/4 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-white">{dev.username} <span className="text-slate-500">({dev.role})</span></div>
                      <div className="text-slate-400">{dev.email} · {dev.plan_name} · {dev.projects_count} projects</div>
                    </div>
                    <StatusBadge status={dev.status} />
                  </div>
                ))}
              </div>
            </GlassCard>

            {/* Invitations */}
            <GlassCard className="p-5 space-y-4">
              <h2 className="text-sm font-semibold text-white">Invitation Codes</h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch('/api/admin/invitations', { method: 'POST', body: JSON.stringify({ count: 1, max_uses: 5, note: inviteNote }) });
                  setInviteNote('');
                  toast('Invitation code generated.');
                  load();
                }}
                className="flex gap-2"
              >
                <Input placeholder="Optional cohort note..." value={inviteNote} onChange={(e) => setInviteNote(e.target.value)} />
                <Button size="sm" type="submit"><Plus className="w-3.5 h-3.5" /> Generate</Button>
              </form>
              <div className="space-y-2 text-xs max-h-60 overflow-y-auto">
                {data.invitations.map((inv: any) => (
                  <div key={inv.id} className="p-2.5 rounded-xl bg-white/4 flex items-center justify-between">
                    <div>
                      <div className="mono font-semibold text-indigo-300">{inv.code}</div>
                      <div className="text-[10px] text-slate-400">{inv.uses_count}/{inv.max_uses} used · {inv.note || 'No note'}</div>
                    </div>
                    <StatusBadge status={inv.revoked ? 'revoked' : 'active'} />
                  </div>
                ))}
              </div>
            </GlassCard>
          </div>

          {/* Configurable Plans */}
          <GlassCard className="p-5">
            <h2 className="text-sm font-semibold text-white mb-3">Configurable Subscription Plans</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {data.plans.map((p: any) => (
                <div key={p.id} className="p-3.5 rounded-xl bg-white/4 border border-white/6 space-y-1">
                  <div className="font-semibold text-white">{p.name} ({formatCurrency(p.price_monthly_cents)}/mo)</div>
                  <div className="text-slate-400">{p.max_projects} projects · {p.max_scripts_per_project} scripts/proj</div>
                  <div className="text-slate-400">{p.max_active_licenses.toLocaleString()} licenses · {p.max_webhooks} webhooks</div>
                </div>
              ))}
            </div>
          </GlassCard>

          {/* Announcements */}
          <GlassCard className="p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2"><Megaphone className="w-4 h-4 text-indigo-400" /> Platform Announcements</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/admin/announcements', { method: 'POST', body: JSON.stringify(ann) });
                setAnn({ title: '', message: '' });
                toast('Announcement published.');
                load();
              }}
              className="grid sm:grid-cols-3 gap-2"
            >
              <Input required placeholder="Title" value={ann.title} onChange={(e) => setAnn({ ...ann, title: e.target.value })} />
              <Input required placeholder="Message" value={ann.message} onChange={(e) => setAnn({ ...ann, message: e.target.value })} />
              <Button type="submit" size="sm">Publish</Button>
            </form>
            <div className="space-y-2 text-xs">
              {data.announcements.map((a: any) => (
                <div key={a.id} className="p-3 rounded-xl bg-white/4 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-white">{a.title}</div>
                    <div className="text-slate-400">{a.message} · {formatDate(a.created_at)}</div>
                  </div>
                  <Button size="sm" variant="ghost" className="text-rose-400" onClick={async () => { await apiFetch(`/api/admin/announcements/${a.id}`, { method: 'DELETE' }); load(); }}>Remove</Button>
                </div>
              ))}
            </div>
          </GlassCard>
        </>
      )}
    </div>
  );
}
