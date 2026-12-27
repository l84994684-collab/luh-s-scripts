import { useEffect, useState } from 'react';
import { Bot, Plus, Send, Trash2 } from 'lucide-react';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, Input, Modal, PageHeader, Select, StatusBadge, Textarea } from '../components/ui';

export function DiscordPage() {
  const { toast } = useAuth();
  const [data, setData] = useState<any>(null);
  const [projects, setProjects] = useState<any[]>([]);
  const [addServerOpen, setAddServerOpen] = useState(false);
  const [serverForm, setServerForm] = useState({ guild_id: '', guild_name: '', project_id: '', log_channel_id: '', notification_channel_id: '' });
  const [cmd, setCmd] = useState('/stats');
  const [cmdOutput, setCmdOutput] = useState<any>(null);
  const [panel, setPanel] = useState({ panel_title: '', panel_description: '', panel_footer: '', panel_color: '#6366f1' });

  const load = async () => {
    const [d, p] = await Promise.all([apiFetch('/api/discord/config'), apiFetch('/api/projects')]);
    setData(d);
    setProjects(p.projects || []);
    setPanel({
      panel_title: d.config.panel_title,
      panel_description: d.config.panel_description,
      panel_footer: d.config.panel_footer,
      panel_color: d.config.panel_color,
    });
  };

  useEffect(() => {
    load();
  }, []);

  const savePanel = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/discord/config', { method: 'PATCH', body: JSON.stringify(panel) });
    toast('Discord user panel updated.');
    load();
  };

  const addServer = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/discord/servers', { method: 'POST', body: JSON.stringify(serverForm) });
    toast('Discord server connected.');
    setAddServerOpen(false);
    setServerForm({ guild_id: '', guild_name: '', project_id: '', log_channel_id: '', notification_channel_id: '' });
    load();
  };

  const runCmd = async () => {
    try {
      const res = await apiFetch('/api/discord/commands/execute', { method: 'POST', body: JSON.stringify({ command: cmd }) });
      setCmdOutput(res.embed);
      toast(`Executed ${cmd}`);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Discord Bot Integration"
        description="Multi-server Discord setup, role synchronization, customizable interactive panel, and slash command console."
        actions={<Button size="sm" onClick={() => setAddServerOpen(true)}><Plus className="w-4 h-4" /> Connect Server</Button>}
      />

      {data && (
        <div className="grid lg:grid-cols-2 gap-6">
          {/* Connected Servers & Roles */}
          <div className="space-y-5">
            <GlassCard className="p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2"><Bot className="w-4 h-4 text-indigo-400" /> Connected Servers</h2>
                <StatusBadge status={data.config.bot_connected ? 'connected' : 'disabled'} />
              </div>
              <div className="space-y-2.5">
                {data.servers.map((s: any) => (
                  <div key={s.id} className="p-3 rounded-xl bg-white/4 border border-white/6 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-white">{s.guild_name}</div>
                      <div className="mono text-slate-400">{s.guild_id} · {s.project_name || 'All projects'}</div>
                    </div>
                    <button
                      onClick={async () => { await apiFetch(`/api/discord/servers/${s.id}`, { method: 'DELETE' }); toast('Server disconnected.'); load(); }}
                      className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </GlassCard>

            <GlassCard className="p-5">
              <h2 className="text-sm font-semibold text-white mb-3">Automated Role Mapping</h2>
              <div className="space-y-2">
                {data.roles.map((r: any) => (
                  <div key={r.id} className="p-3 rounded-xl bg-white/4 border border-white/6 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-white">{r.role_name}</span>
                      <span className="ml-2 uppercase text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300">{r.role_type}</span>
                    </div>
                    <span className="mono text-slate-400">{r.role_id || 'Unmapped'}</span>
                  </div>
                ))}
              </div>
            </GlassCard>

            <GlassCard className="p-5">
              <h2 className="text-sm font-semibold text-white mb-3">Slash Command Console</h2>
              <div className="flex gap-2">
                <Select value={cmd} onChange={(e) => setCmd(e.target.value)} className="flex-1">
                  <option value="/stats">/stats — Project statistics</option>
                  <option value="/help">/help — Available commands</option>
                  <option value="/whitelist">/whitelist — Issue new key</option>
                  <option value="/license">/license — License lookup</option>
                  <option value="/resethwid">/resethwid — Device reset</option>
                </Select>
                <Button onClick={runCmd}><Send className="w-3.5 h-3.5" /> Run</Button>
              </div>
              {cmdOutput && (
                <div className="mt-4 p-4 rounded-xl bg-[#0d111d] border-l-4 border-indigo-500 text-xs space-y-1.5">
                  <div className="font-bold text-white">{cmdOutput.title}</div>
                  {cmdOutput.description && <div className="text-slate-300 whitespace-pre-line">{cmdOutput.description}</div>}
                  {cmdOutput.fields?.map((f: any) => (
                    <div key={f.name}><span className="text-slate-400">{f.name}:</span> <span className="mono text-indigo-300">{f.value}</span></div>
                  ))}
                </div>
              )}
            </GlassCard>
          </div>

          {/* Interactive Panel Customizer & Live Preview */}
          <GlassCard className="p-5 space-y-5">
            <h2 className="text-sm font-semibold text-white">Interactive User Panel Customizer</h2>
            <form onSubmit={savePanel} className="space-y-3">
              <Input label="Embed Title" value={panel.panel_title} onChange={(e) => setPanel({ ...panel, panel_title: e.target.value })} />
              <Textarea label="Embed Description" rows={3} value={panel.panel_description} onChange={(e) => setPanel({ ...panel, panel_description: e.target.value })} />
              <div className="grid grid-cols-2 gap-3">
                <Input label="Footer" value={panel.panel_footer} onChange={(e) => setPanel({ ...panel, panel_footer: e.target.value })} />
                <Input label="Accent Color" type="color" value={panel.panel_color} onChange={(e) => setPanel({ ...panel, panel_color: e.target.value })} className="h-[42px] p-1" />
              </div>
              <Button type="submit" size="sm">Save Panel Configuration</Button>
            </form>

            {/* Discord Embed Preview */}
            <div className="pt-4 border-t border-white/8">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-2">Live Embed Preview</div>
              <div className="p-4 rounded-xl bg-[#111420] border border-white/10" style={{ borderLeft: `4px solid ${panel.panel_color}` }}>
                <div className="text-sm font-bold text-white">{panel.panel_title}</div>
                <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">{panel.panel_description}</p>
                <div className="flex flex-wrap gap-1.5 mt-4">
                  {['GET SCRIPT', 'REDEEM KEY', 'RESET HWID', 'MY LICENSE', 'HELP'].map((btn) => (
                    <span key={btn} className="px-2.5 py-1 rounded bg-white/10 text-[10px] font-semibold text-slate-200">{btn}</span>
                  ))}
                </div>
                <div className="text-[10px] text-slate-500 mt-3">{panel.panel_footer}</div>
              </div>
            </div>
          </GlassCard>
        </div>
      )}

      <Modal open={addServerOpen} onClose={() => setAddServerOpen(false)} title="Connect Discord Server">
        <form onSubmit={addServer} className="space-y-4">
          <Input label="Guild (Server) ID" required value={serverForm.guild_id} onChange={(e) => setServerForm({ ...serverForm, guild_id: e.target.value })} placeholder="112233445566778899" />
          <Input label="Server Name" required value={serverForm.guild_name} onChange={(e) => setServerForm({ ...serverForm, guild_name: e.target.value })} placeholder="My Studio Discord" />
          <Select label="Linked Project" value={serverForm.project_id} onChange={(e) => setServerForm({ ...serverForm, project_id: e.target.value })}>
            <option value="">All Projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Log Channel ID" value={serverForm.log_channel_id} onChange={(e) => setServerForm({ ...serverForm, log_channel_id: e.target.value })} />
            <Input label="Notification Channel ID" value={serverForm.notification_channel_id} onChange={(e) => setServerForm({ ...serverForm, notification_channel_id: e.target.value })} />
          </div>
          <Button type="submit" className="w-full">Connect Server</Button>
        </form>
      </Modal>
    </div>
  );
}
