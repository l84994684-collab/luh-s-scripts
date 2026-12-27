import { useEffect, useState } from 'react';
import { Gift, Plus, Trash2 } from 'lucide-react';
import { apiFetch, formatDate } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, Input, Modal, PageHeader, Select, StatusBadge } from '../components/ui';

export function MonetizationPage() {
  const { toast } = useAuth();
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [allowed, setAllowed] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    project_id: '',
    name: '',
    reward_type: 'trial_access',
    reward_duration_hours: 24,
    max_redemptions: 500,
    checkpoints_required: 2,
    provider_name: 'Verified Partner Gateway',
  });

  const load = async () => {
    const [m, p] = await Promise.all([apiFetch('/api/monetization/campaigns'), apiFetch('/api/projects')]);
    setCampaigns(m.campaigns || []);
    setSessions(m.sessions || []);
    setAllowed(!!m.allowed);
    setProjects(p.projects || []);
    if (p.projects?.length) setForm((f) => (f.project_id ? f : { ...f, project_id: p.projects[0].id }));
  };

  useEffect(() => {
    load();
  }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/monetization/campaigns', { method: 'POST', body: JSON.stringify(form) });
      toast('Reward campaign created.');
      setCreateOpen(false);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Monetization & Rewards"
        description="Server-verified reward campaigns and checkpoint access flows for free/trial licenses."
        actions={<Button size="sm" onClick={() => setCreateOpen(true)} disabled={!allowed}><Plus className="w-4 h-4" /> New Campaign</Button>}
      />

      {!allowed && (
        <GlassCard className="p-4 border-amber-500/35 bg-amber-500/10 text-xs text-amber-200">
          Your current plan does not include reward campaigns. Upgrade to Premium, Pro, or Enterprise in Billing.
        </GlassCard>
      )}

      <div className="grid md:grid-cols-2 gap-5">
        {campaigns.map((c) => (
          <GlassCard key={c.id} className="p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-400"><Gift className="w-4 h-4" /></div>
                <div>
                  <h3 className="text-sm font-semibold text-white">{c.name}</h3>
                  <div className="text-xs text-slate-400">{c.project_name} · {c.provider_name}</div>
                </div>
              </div>
              <StatusBadge status={c.status} />
            </div>
            <div className="grid grid-cols-3 gap-2 text-center py-2.5 rounded-xl bg-white/4 text-xs">
              <div><div className="font-bold text-white">{c.reward_duration_hours}h</div><div className="text-[10px] text-slate-500">Duration</div></div>
              <div><div className="font-bold text-emerald-400">{c.redemptions_count}/{c.max_redemptions}</div><div className="text-[10px] text-slate-500">Claims</div></div>
              <div><div className="font-bold text-indigo-300">{c.checkpoints_required}</div><div className="text-[10px] text-slate-500">Steps</div></div>
            </div>
            <div className="flex justify-between items-center text-[11px] text-slate-500">
              <span>Expires {formatDate(c.expires_at)}</span>
              <button
                onClick={async () => { await apiFetch(`/api/monetization/campaigns/${c.id}`, { method: 'DELETE' }); toast('Campaign deleted.'); load(); }}
                className="text-rose-400 hover:text-rose-300 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </GlassCard>
        ))}
      </div>

      {sessions.length > 0 && (
        <GlassCard className="p-5">
          <h2 className="text-sm font-semibold text-white mb-3">Recent Checkpoint Sessions</h2>
          <div className="space-y-2 text-xs">
            {sessions.map((s) => (
              <div key={s.id} className="p-3 rounded-xl bg-white/4 flex items-center justify-between">
                <span>{s.campaign_name} · {s.claimer_identifier} · {s.checkpoints_completed}/{s.checkpoints_required}</span>
                <StatusBadge status={s.status} />
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Reward Campaign">
        <form onSubmit={create} className="space-y-4">
          <Select label="Project" value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Input label="Campaign Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="24h Trial Pass" />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Reward Duration (hours)" type="number" min={1} value={form.reward_duration_hours} onChange={(e) => setForm({ ...form, reward_duration_hours: Number(e.target.value) })} />
            <Input label="Checkpoints Required" type="number" min={1} max={5} value={form.checkpoints_required} onChange={(e) => setForm({ ...form, checkpoints_required: Number(e.target.value) })} />
          </div>
          <Input label="Max Redemptions" type="number" min={1} value={form.max_redemptions} onChange={(e) => setForm({ ...form, max_redemptions: Number(e.target.value) })} />
          <Button type="submit" className="w-full">Launch Campaign</Button>
        </form>
      </Modal>
    </div>
  );
}
