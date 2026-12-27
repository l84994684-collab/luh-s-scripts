import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiFetch, formatRelative } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, PageHeader, StatCard, StatusBadge } from '../components/ui';

export function SecurityCenterPage() {
  const { toast } = useAuth();
  const [data, setData] = useState<any>(null);

  const load = async () => {
    const d = await apiFetch('/api/security/overview');
    setData(d);
  };

  useEffect(() => {
    load();
  }, []);

  const resolveEvent = async (id: string) => {
    await apiFetch(`/api/security/events/${id}/resolve`, { method: 'PATCH' });
    toast('Security event marked resolved.');
    load();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Security Center"
        description="Monitor authentication activity, active policies, unresolved alerts, and immutable audit logs."
      />

      {data && (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Active Sessions" value={data.summary.active_sessions} icon={ShieldCheck} accent="emerald" />
            <StatCard label="Unresolved Alerts" value={data.summary.unresolved_events} icon={ShieldAlert} accent={data.summary.unresolved_events > 0 ? 'amber' : 'emerald'} />
            <StatCard label="API Errors (24h)" value={data.summary.api_errors_24h} icon={ShieldAlert} accent="rose" />
            <StatCard label="2FA Status" value={data.summary.two_factor_enabled ? 'Enabled' : 'Off'} icon={CheckCircle2} accent={data.summary.two_factor_enabled ? 'emerald' : 'amber'} />
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <GlassCard className="p-5">
              <h2 className="text-sm font-semibold text-white mb-3">Enforced Security Policies</h2>
              <div className="space-y-2.5">
                {data.policies.map((p: any) => (
                  <div key={p.id} className="p-3 rounded-xl bg-white/4 border border-white/6 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-white">{p.name}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{p.description}</div>
                    </div>
                    <StatusBadge status={p.status} />
                  </div>
                ))}
              </div>
            </GlassCard>

            <GlassCard className="p-5">
              <h2 className="text-sm font-semibold text-white mb-3">Security Events</h2>
              <div className="space-y-2.5 max-h-96 overflow-y-auto">
                {data.events.map((ev: any) => (
                  <div key={ev.id} className="p-3 rounded-xl bg-white/4 border border-white/6 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">{ev.title}</span>
                      <StatusBadge status={ev.severity} />
                    </div>
                    <div className="text-slate-400">{ev.description}</div>
                    <div className="flex items-center justify-between pt-1 text-[10px] text-slate-500">
                      <span>{ev.category} · {ev.ip_address || 'internal'} · {formatRelative(ev.created_at)}</span>
                      {!ev.resolved ? (
                        <Button size="sm" variant="secondary" onClick={() => resolveEvent(ev.id)}>Resolve</Button>
                      ) : (
                        <span className="text-emerald-400">Resolved</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </GlassCard>
          </div>

          <GlassCard className="p-5">
            <h2 className="text-sm font-semibold text-white mb-3">Audit Trail</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/8 text-[11px] uppercase text-slate-500">
                    <th className="p-2.5">Action</th>
                    <th className="p-2.5">Actor</th>
                    <th className="p-2.5">Target</th>
                    <th className="p-2.5">IP</th>
                    <th className="p-2.5 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {data.audit_logs.map((a: any) => (
                    <tr key={a.id}>
                      <td className="p-2.5 mono text-indigo-300">{a.action}</td>
                      <td className="p-2.5 text-slate-200">{a.actor_name}</td>
                      <td className="p-2.5 text-slate-400">{a.target_type}:{a.target_id}</td>
                      <td className="p-2.5 mono text-slate-500">{a.ip_address || '-'}</td>
                      <td className="p-2.5 text-right text-slate-500">{formatRelative(a.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </>
      )}
    </div>
  );
}
