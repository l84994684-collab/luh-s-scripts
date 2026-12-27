import { useEffect, useState } from 'react';
import { FolderKanban, Plus, Settings2, Trash2 } from 'lucide-react';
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

export function ProjectsPage() {
  const { toast, refreshMe } = useAuth();
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [deleting, setDeleting] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  const emptyForm = {
    name: '',
    description: '',
    category: 'Developer Tools',
    logs_webhook: '',
    alerts_webhook: '',
    hwid_reset_enabled: true,
    hwid_reset_cooldown_hours: 24,
    default_license_duration_days: 30,
    default_user_role: 'buyer',
    visibility: 'private',
    status: 'active',
  };
  const [form, setForm] = useState(emptyForm);

  const load = async () => {
    setLoading(true);
    try {
      const d = await apiFetch('/api/projects');
      setProjects(d.projects || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openEdit = (p: any) => {
    setEditing(p);
    setForm({
      name: p.name,
      description: p.description || '',
      category: p.category || 'Software',
      logs_webhook: p.logs_webhook || '',
      alerts_webhook: p.alerts_webhook || '',
      hwid_reset_enabled: !!p.hwid_reset_enabled,
      hwid_reset_cooldown_hours: p.hwid_reset_cooldown_hours ?? 24,
      default_license_duration_days: p.default_license_duration_days ?? 30,
      default_user_role: p.default_user_role || 'buyer',
      visibility: p.visibility || 'private',
      status: p.status || 'active',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/projects/${editing.id}`, { method: 'PATCH', body: JSON.stringify(form) });
        toast('Project updated.');
        setEditing(null);
      } else {
        await apiFetch('/api/projects', { method: 'POST', body: JSON.stringify(form) });
        toast('Project created.');
        setCreateOpen(false);
      }
      setForm(emptyForm);
      await load();
      refreshMe();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await apiFetch(`/api/projects/${deleting.id}`, { method: 'DELETE' });
      toast('Project archived and removed.');
      setDeleting(null);
      await load();
      refreshMe();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Projects"
        description="Manage isolated workspaces, HWID reset policies, webhook endpoints, and license defaults."
        actions={
          <Button onClick={() => { setForm(emptyForm); setEditing(null); setCreateOpen(true); }}>
            <Plus className="w-4 h-4" /> Create Project
          </Button>
        }
      />

      {!loading && projects.length === 0 ? (
        <GlassCard>
          <EmptyState
            icon={FolderKanban}
            title="No projects yet"
            description="Create your first project to upload scripts, issue license keys, and configure Discord automation."
            action={<Button onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" /> Create Project</Button>}
          />
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {projects.map((p) => (
            <GlassCard key={p.id} className="p-5 flex flex-col" hover>
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center text-indigo-400 shrink-0">
                    <FolderKanban className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-white truncate">{p.name}</h3>
                    <div className="text-[11px] text-slate-400">{p.category} · {p.visibility}</div>
                  </div>
                </div>
                <StatusBadge status={p.status} />
              </div>
              <p className="text-xs text-slate-400 mb-4 line-clamp-2 min-h-[32px]">
                {p.description || 'No description provided.'}
              </p>

              <div className="grid grid-cols-3 gap-2 text-center py-3 px-2 rounded-xl bg-white/4 border border-white/6 mb-4">
                <div>
                  <div className="text-sm font-bold text-white">{p.total_users || 0}</div>
                  <div className="text-[10px] text-slate-500 uppercase">Users</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-emerald-400">{p.active_users || 0}</div>
                  <div className="text-[10px] text-slate-500 uppercase">Active</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-indigo-300">{p.scripts_count || 0}</div>
                  <div className="text-[10px] text-slate-500 uppercase">Scripts</div>
                </div>
              </div>

              <div className="text-[11px] text-slate-500 mb-4 flex justify-between">
                <span>HWID Cooldown: {p.hwid_reset_cooldown_hours}h</span>
                <span>Updated {formatRelative(p.updated_at)}</span>
              </div>

              <div className="mt-auto flex gap-2">
                <Button size="sm" variant="secondary" className="flex-1" onClick={() => openEdit(p)}>
                  <Settings2 className="w-3.5 h-3.5" /> Configure
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleting(p)} className="text-rose-400 hover:text-rose-300">
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <Modal
        open={createOpen || !!editing}
        onClose={() => { setCreateOpen(false); setEditing(null); }}
        title={editing ? `Configure ${editing.name}` : 'Create New Project'}
        subtitle="Tenant-isolated project with customizable licensing defaults."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="Project Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Aurora Suite" />
            <Input label="Category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Developer Tools" />
          </div>
          <Textarea label="Description" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="HWID Reset Cooldown (hours)" type="number" min={0} value={form.hwid_reset_cooldown_hours} onChange={(e) => setForm({ ...form, hwid_reset_cooldown_hours: Number(e.target.value) })} />
            <Input label="Default License Duration (days)" type="number" min={1} value={form.default_license_duration_days} onChange={(e) => setForm({ ...form, default_license_duration_days: Number(e.target.value) })} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Select label="Visibility" value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}>
              <option value="private">Private</option>
              <option value="unlisted">Unlisted</option>
              <option value="public">Public</option>
            </Select>
            <Select label="Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
              <option value="archived">Archived</option>
            </Select>
          </div>
          <Input label="Logs Webhook URL (Optional)" value={form.logs_webhook} onChange={(e) => setForm({ ...form, logs_webhook: e.target.value })} placeholder="https://discord.com/api/webhooks/..." />
          <Input label="Alerts Webhook URL (Optional)" value={form.alerts_webhook} onChange={(e) => setForm({ ...form, alerts_webhook: e.target.value })} placeholder="https://discord.com/api/webhooks/..." />
          <Toggle
            checked={form.hwid_reset_enabled}
            onChange={(v) => setForm({ ...form, hwid_reset_enabled: v })}
            label="Enable User HWID Resets"
            description="Allow license holders to request device resets respecting the cooldown."
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => { setCreateOpen(false); setEditing(null); }}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save Changes' : 'Create Project'}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        loading={saving}
        title="Delete Project"
        message={`Deleting "${deleting?.name}" will archive the project and immediately suspend access to associated scripts and licenses. This action is logged in the audit trail.`}
        confirmLabel="Archive & Delete"
      />
    </div>
  );
}
