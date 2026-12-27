import { useEffect, useState } from 'react';
import { FileCode2, History, Plus, Power, RotateCcw, Trash2, Upload } from 'lucide-react';
import { apiFetch, formatRelative } from '../api';
import { useAuth } from '../context/AuthContext';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  GlassCard,
  Input,
  Modal,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
  Toggle,
} from '../components/ui';

export function ScriptsPage() {
  const { toast } = useAuth();
  const [scripts, setScripts] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<{ script: any; versions: any[] } | null>(null);
  const [deleting, setDeleting] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [newVer, setNewVer] = useState({ version: '', changelog: '', content: '' });

  const [form, setForm] = useState({
    project_id: '',
    name: '',
    description: '',
    version: '1.0.0',
    script_type: 'luau',
    visibility: 'licensed',
    content: '-- Enter script source here\nreturn { ok = true }\n',
    changelog: 'Initial release',
    setting_ffa: false,
    setting_silent_mode: false,
    setting_heartbeat: true,
    setting_lightning_mode: false,
    setting_prefer_v4_loader: true,
  });

  const load = async () => {
    const [sData, pData] = await Promise.all([apiFetch('/api/scripts'), apiFetch('/api/projects')]);
    setScripts(sData.scripts || []);
    setProjects(pData.projects || []);
    if (!form.project_id && pData.projects?.length) {
      setForm((f) => ({ ...f, project_id: pData.projects[0].id }));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openDetail = async (id: string) => {
    const d = await apiFetch(`/api/scripts/${id}`);
    setDetail(d);
    setNewVer({ version: '', changelog: '', content: d.versions?.[0]?.content || '' });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/scripts', { method: 'POST', body: JSON.stringify(form) });
      toast('Script uploaded and published.');
      setCreateOpen(false);
      await load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleKillSwitch = async (s: any) => {
    try {
      const next = !s.kill_switch;
      await apiFetch(`/api/scripts/${s.id}`, { method: 'PATCH', body: JSON.stringify({ kill_switch: next }) });
      toast(next ? `Kill Switch activated for ${s.name}!` : `Access restored for ${s.name}.`, next ? 'error' : 'success');
      await load();
      if (detail?.script.id === s.id) openDetail(s.id);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const updateSetting = async (field: string, value: boolean) => {
    if (!detail) return;
    await apiFetch(`/api/scripts/${detail.script.id}`, { method: 'PATCH', body: JSON.stringify({ [field]: value }) });
    toast('Script setting updated.');
    openDetail(detail.script.id);
    load();
  };

  const publishVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSaving(true);
    try {
      await apiFetch(`/api/scripts/${detail.script.id}/versions`, { method: 'POST', body: JSON.stringify(newVer) });
      toast(`Version ${newVer.version} published.`);
      openDetail(detail.script.id);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const restoreVersion = async (verId: string) => {
    if (!detail) return;
    await apiFetch(`/api/scripts/${detail.script.id}/versions/${verId}/restore`, { method: 'POST' });
    toast('Previous version restored.');
    openDetail(detail.script.id);
    load();
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>, target: 'create' | 'version') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      if (target === 'create') {
        setForm((f) => ({ ...f, name: f.name || file.name, content: text }));
      } else {
        setNewVer((v) => ({ ...v, content: text }));
      }
    };
    reader.readAsText(file);
  };

  return (
    <div>
      <PageHeader
        title="Script Manager"
        description="Upload scripts, manage version history, configure runtime profiles, and trigger emergency Kill Switches."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Upload Script
          </Button>
        }
      />

      {scripts.length === 0 ? (
        <GlassCard>
          <EmptyState
            icon={FileCode2}
            title="No scripts uploaded"
            description="Upload your first Lua, Luau, TXT, or TypeScript build to start licensed distribution."
            action={<Button onClick={() => setCreateOpen(true)}><Upload className="w-4 h-4" /> Upload Script</Button>}
          />
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {scripts.map((s) => (
            <GlassCard key={s.id} className={`p-5 ${s.kill_switch ? 'border-rose-500/45' : ''}`} hover>
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-white truncate mono">{s.name}</h3>
                    <span className="text-[10px] mono px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300">
                      v{s.current_version}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">{s.project_name} · {s.script_type.toUpperCase()} · {s.visibility}</div>
                </div>
                <StatusBadge status={s.kill_switch ? 'critical' : s.status} />
              </div>

              <p className="text-xs text-slate-400 mb-4 line-clamp-2">{s.description || 'No description provided.'}</p>

              <div className="flex flex-wrap gap-1.5 mb-4 text-[10px] font-semibold">
                {!!s.setting_ffa && <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300">FFA</span>}
                {!!s.setting_silent_mode && <span className="px-2 py-0.5 rounded bg-slate-500/20 text-slate-300">SILENT</span>}
                {!!s.setting_heartbeat && <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">HEARTBEAT</span>}
                {!!s.setting_lightning_mode && <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">LIGHTNING</span>}
                {!!s.setting_prefer_v4_loader && <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300">V4 LOADER</span>}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 mb-4">
                <span>{s.execution_count.toLocaleString()} executions · {s.versions_count} version(s)</span>
                <span>Updated {formatRelative(s.updated_at)}</span>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => openDetail(s.id)}>
                  <History className="w-3.5 h-3.5" /> Versions &amp; Settings
                </Button>
                <Button
                  size="sm"
                  variant={s.kill_switch ? 'success' : 'danger'}
                  onClick={() => toggleKillSwitch(s)}
                >
                  <Power className="w-3.5 h-3.5" /> {s.kill_switch ? 'Restore Access' : 'Kill Switch'}
                </Button>
                <Button size="sm" variant="ghost" className="ml-auto text-rose-400" onClick={() => setDeleting(s)}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {/* Upload Script Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Upload New Script" maxWidth="max-w-2xl">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <Select label="Project" value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <Input label="Script Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="my_module.luau" />
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            <Input label="Version" required value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} />
            <Select label="File Type" value={form.script_type} onChange={(e) => setForm({ ...form, script_type: e.target.value })}>
              <option value="luau">Luau (.luau)</option>
              <option value="lua">Lua (.lua)</option>
              <option value="txt">Text (.txt)</option>
              <option value="ts">TypeScript (.ts)</option>
              <option value="js">JavaScript (.js)</option>
              <option value="json">JSON (.json)</option>
            </Select>
            <Select label="Visibility" value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}>
              <option value="licensed">Licensed Only</option>
              <option value="public">Public (FFA)</option>
              <option value="private">Private</option>
            </Select>
          </div>
          <Input label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Load From File (Optional)</label>
            <input type="file" onChange={(e) => handleFilePick(e, 'create')} className="text-xs text-slate-400" />
          </div>
          <Textarea label="Script Source" className="mono text-xs" rows={7} required value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Publish Script</Button>
          </div>
        </form>
      </Modal>

      {/* Version History & Settings Modal */}
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.script.name} (v${detail.script.current_version})` : ''}
        subtitle="Manage configuration profiles and release versions."
        maxWidth="max-w-3xl"
      >
        {detail && (
          <div className="space-y-6">
            <div className="grid sm:grid-cols-2 gap-2.5">
              <Toggle checked={!!detail.script.setting_ffa} onChange={(v) => updateSetting('setting_ffa', v)} label="Free For All (FFA)" description="Allow unrestricted access to this public script." />
              <Toggle checked={!!detail.script.setting_silent_mode} onChange={(v) => updateSetting('setting_silent_mode', v)} label="Silent Mode" description="Suppress optional platform-generated messages." />
              <Toggle checked={!!detail.script.setting_heartbeat} onChange={(v) => updateSetting('setting_heartbeat', v)} label="Heartbeat" description="Continuous authorization health-check verification." />
              <Toggle checked={!!detail.script.setting_lightning_mode} onChange={(v) => updateSetting('setting_lightning_mode', v)} label="Lightning Mode" description="Performance profile preserving essential security checks." />
              <Toggle checked={!!detail.script.setting_prefer_v4_loader} onChange={(v) => updateSetting('setting_prefer_v4_loader', v)} label="Prefer V4 Loader" description="Select authorized v4 client integration profile." />
            </div>

            <form onSubmit={publishVersion} className="p-4 rounded-xl bg-white/4 border border-white/8 space-y-3">
              <div className="text-sm font-semibold text-white">Publish New Version</div>
              <div className="grid sm:grid-cols-2 gap-3">
                <Input label="Version Tag" required placeholder="2.5.0" value={newVer.version} onChange={(e) => setNewVer({ ...newVer, version: e.target.value })} />
                <Input label="Changelog" placeholder="Bug fixes & performance" value={newVer.changelog} onChange={(e) => setNewVer({ ...newVer, changelog: e.target.value })} />
              </div>
              <input type="file" onChange={(e) => handleFilePick(e, 'version')} className="text-xs text-slate-400" />
              <Textarea label="Source Content" className="mono text-xs" rows={5} required value={newVer.content} onChange={(e) => setNewVer({ ...newVer, content: e.target.value })} />
              <Button type="submit" size="sm" loading={saving}>Publish Release</Button>
            </form>

            <div>
              <div className="text-sm font-semibold text-white mb-2">Version History</div>
              <div className="space-y-2">
                {detail.versions.map((v) => (
                  <div key={v.id} className="p-3 rounded-xl bg-white/4 border border-white/6 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-white mono">v{v.version} <span className="text-slate-500 font-normal">· {v.file_size} bytes · by {v.author_name}</span></div>
                      <div className="text-slate-400 mt-0.5">{v.changelog || 'No changelog'} · {formatRelative(v.created_at)}</div>
                    </div>
                    {v.version !== detail.script.current_version ? (
                      <Button size="sm" variant="secondary" onClick={() => restoreVersion(v.id)}>
                        <RotateCcw className="w-3 h-3" /> Restore
                      </Button>
                    ) : (
                      <span className="text-emerald-400 font-semibold">Current</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          await apiFetch(`/api/scripts/${deleting.id}`, { method: 'DELETE' });
          toast('Script archived.');
          setDeleting(null);
          load();
        }}
        title="Delete Script"
        message={`Archive "${deleting?.name}"? Authorized users will stop receiving updates for this script.`}
        confirmLabel="Delete Script"
      />
    </div>
  );
}
