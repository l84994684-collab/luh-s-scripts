import { useEffect, useState } from 'react';
import { MonitorSmartphone, RefreshCw } from 'lucide-react';
import { apiFetch, formatRelative } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, PageHeader, StatusBadge } from '../components/ui';

export function DevicesPage() {
  const { toast } = useAuth();
  const [devices, setDevices] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);

  const load = async () => {
    const d = await apiFetch('/api/devices');
    setDevices(d.devices || []);
    setRequests(d.reset_requests || []);
  };

  useEffect(() => {
    load();
  }, []);

  const reset = async (licenseId: string) => {
    try {
      await apiFetch('/api/devices/reset', {
        method: 'POST',
        body: JSON.stringify({ license_id: licenseId, reason: 'Manual admin reset', force: true }),
      });
      toast('Device association reset successfully.');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Devices & HWID Management"
        description="Review authorized device tokens, cooldown policies, and reset audit history."
      />

      <GlassCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-white/8 flex items-center gap-2 text-sm font-semibold text-white">
          <MonitorSmartphone className="w-4 h-4 text-indigo-400" /> Authorized Device Associations
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/8 text-[11px] uppercase text-slate-500">
                <th className="p-3.5">Device Token</th>
                <th className="p-3.5">User / Key</th>
                <th className="p-3.5">Project</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5">Resets</th>
                <th className="p-3.5">Last Seen</th>
                <th className="p-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {devices.map((d) => (
                <tr key={d.id} className="hover:bg-white/3">
                  <td className="p-3.5">
                    <div className="mono text-slate-200">{d.device_token}</div>
                    <div className="text-[10px] text-slate-500">{d.device_label}</div>
                  </td>
                  <td className="p-3.5">
                    <div className="text-slate-200 font-medium">{d.username || 'N/A'}</div>
                    <div className="mono text-[10px] text-slate-500">{d.license_key}</div>
                  </td>
                  <td className="p-3.5 text-slate-300">{d.project_name}</td>
                  <td className="p-3.5"><StatusBadge status={d.status} /></td>
                  <td className="p-3.5 text-slate-300">{d.reset_count}</td>
                  <td className="p-3.5 text-slate-500">{formatRelative(d.last_seen_at)}</td>
                  <td className="p-3.5 text-right">
                    {d.status === 'active' && (
                      <Button size="sm" variant="secondary" onClick={() => reset(d.license_id)}>
                        <RefreshCw className="w-3 h-3" /> Reset
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        <h2 className="text-sm font-semibold text-white mb-3">Reset Audit Log</h2>
        {requests.length === 0 ? (
          <p className="text-xs text-slate-500">No device resets recorded yet.</p>
        ) : (
          <div className="space-y-2">
            {requests.map((r) => (
              <div key={r.id} className="p-3 rounded-xl bg-white/4 border border-white/6 flex items-center justify-between text-xs">
                <div>
                  <span className="font-semibold text-white">{r.username || r.license_key}</span>
                  <span className="text-slate-400"> · {r.reset_type} reset · {r.reason}</span>
                </div>
                <span className="text-slate-500">{formatRelative(r.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
