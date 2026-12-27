import { useEffect, useState } from 'react';
import { Plus, RefreshCw, Send, Trash2, Webhook } from 'lucide-react';
import { apiFetch, formatRelative } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, Input, Modal, PageHeader, StatusBadge } from '../components/ui';

const EVENT_OPTIONS = [
  'license.created',
  'license.redeemed',
  'license.expired',
  'license.banned',
  'license.restored',
  'device.reset',
  'script.created',
  'script.updated',
  'script.disabled',
  'webhook.test',
];

export function WebhooksPage() {
  const { toast } = useAuth();
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', url: '', events: ['license.redeemed', 'script.updated'] });

  const load = async () => {
    const d = await apiFetch('/api/webhooks');
    setWebhooks(d.webhooks || []);
    setDeliveries(d.deliveries || []);
  };

  useEffect(() => {
    load();
  }, []);

  const toggleEvent = (ev: string) => {
    setForm((f) => ({
      ...f,
      events: f.events.includes(ev) ? f.events.filter((x) => x !== ev) : [...f.events, ev],
    }));
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/webhooks', { method: 'POST', body: JSON.stringify(form) });
      toast('Webhook endpoint created with HMAC-SHA256 signing.');
      setCreateOpen(false);
      setForm({ name: '', url: '', events: ['license.redeemed', 'script.updated'] });
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const testHook = async (id: string) => {
    await apiFetch(`/api/webhooks/${id}/test`, { method: 'POST' });
    toast('Test event dispatched.');
    load();
  };

  const retryDelivery = async (id: string) => {
    await apiFetch(`/api/webhooks/deliveries/${id}/retry`, { method: 'POST' });
    toast('Delivery retried.');
    load();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Webhooks"
        description="HMAC-SHA256 signed event streams with timestamp replay protection and delivery retries."
        actions={<Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" /> Add Webhook</Button>}
      />

      <div className="grid gap-4">
        {webhooks.map((w) => (
          <GlassCard key={w.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Webhook className="w-4 h-4 text-indigo-400" />
                <span className="font-semibold text-white text-sm">{w.name}</span>
                <StatusBadge status={w.enabled ? 'active' : 'disabled'} />
              </div>
              <div className="mono text-xs text-slate-400">{w.url}</div>
              <div className="flex flex-wrap gap-1 pt-1">
                {w.events.map((ev: string) => (
                  <span key={ev} className="text-[10px] mono px-2 py-0.5 rounded bg-white/6 text-slate-300">{ev}</span>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => testHook(w.id)}><Send className="w-3.5 h-3.5" /> Test</Button>
              <Button size="sm" variant="ghost" className="text-rose-400" onClick={async () => { await apiFetch(`/api/webhooks/${w.id}`, { method: 'DELETE' }); toast('Webhook deleted.'); load(); }}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          </GlassCard>
        ))}
      </div>

      <GlassCard className="p-5">
        <h2 className="text-sm font-semibold text-white mb-3">Delivery History</h2>
        <div className="space-y-2">
          {deliveries.map((d) => (
            <div key={d.id} className="p-3 rounded-xl bg-white/4 border border-white/6 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <span className="mono font-semibold text-white">{d.event_type}</span>
                <span className="text-slate-400"> · {d.webhook_name} · HTTP {d.response_status} · {d.attempts} attempt(s)</span>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={d.status} />
                <span className="text-slate-500">{formatRelative(d.created_at)}</span>
                {d.status === 'failed' && (
                  <Button size="sm" variant="secondary" onClick={() => retryDelivery(d.id)}>
                    <RefreshCw className="w-3 h-3" /> Retry
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </GlassCard>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Webhook Endpoint">
        <form onSubmit={create} className="space-y-4">
          <Input label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="License Events Stream" />
          <Input label="Target URL" type="url" required value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://hooks.example.com/keyward" />
          <div>
            <div className="text-xs font-medium text-slate-300 mb-2">Subscribed Events</div>
            <div className="flex flex-wrap gap-1.5">
              {EVENT_OPTIONS.map((ev) => (
                <button
                  type="button"
                  key={ev}
                  onClick={() => toggleEvent(ev)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] mono border cursor-pointer ${
                    form.events.includes(ev) ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200' : 'bg-white/4 border-white/10 text-slate-400'
                  }`}
                >
                  {ev}
                </button>
              ))}
            </div>
          </div>
          <Button type="submit" className="w-full" disabled={form.events.length === 0}>Create Webhook</Button>
        </form>
      </Modal>
    </div>
  );
}
