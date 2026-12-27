import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { apiFetch, formatDate, formatRelative } from '../api';
import { useAuth } from '../context/AuthContext';
import {
  Button,
  ConfirmDialog,
  GlassCard,
  Input,
  Modal,
  PageHeader,
  Select,
  StatusBadge,
} from '../components/ui';

export function LicensesPage({ title = 'Licenses & Users' }: { title?: string }) {
  const { toast, refreshMe } = useAuth();
  const [licenses, setLicenses] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, total: 0, total_pages: 1 });
  const [selected, setSelected] = useState<string[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkKeys, setBulkKeys] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    project_id: '',
    license_type: 'temporary',
    duration_days: 30,
    discord_id: '',
    username: '',
    note: '',
    max_devices: 1,
  });

  const [bulkForm, setBulkForm] = useState({
    project_id: '',
    count: 5,
    license_type: 'temporary',
    duration_days: 30,
    note: 'Bulk batch',
  });

  const load = useCallback(async () => {
    const q = new URLSearchParams({
      page: String(page),
      limit: '15',
      ...(search ? { search } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(projectFilter ? { project_id: projectFilter } : {}),
    });
    const [lData, pData] = await Promise.all([apiFetch(`/api/licenses?${q}`), apiFetch('/api/projects')]);
    setLicenses(lData.licenses || []);
    setPagination(lData.pagination || { page: 1, total: 0, total_pages: 1 });
    setProjects(pData.projects || []);
    if (pData.projects?.length) {
      setForm((f) => (f.project_id ? f : { ...f, project_id: pData.projects[0].id }));
      setBulkForm((f) => (f.project_id ? f : { ...f, project_id: pData.projects[0].id }));
    }
  }, [page, search, statusFilter, projectFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const copyKey = (k: string) => {
    navigator.clipboard.writeText(k);
    toast('License key copied to clipboard.', 'info');
  };

  const createLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch('/api/licenses', { method: 'POST', body: JSON.stringify(form) });
      toast(`Created key ${res.license.license_key}`);
      setCreateOpen(false);
      await load();
      refreshMe();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const runBulkGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch('/api/licenses/bulk-generate', { method: 'POST', body: JSON.stringify(bulkForm) });
      setBulkKeys(res.keys || []);
      toast(`Generated ${res.count} license keys.`);
      await load();
      refreshMe();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const patchLicense = async (id: string, body: Record<string, any>, msg: string) => {
    try {
      await apiFetch(`/api/licenses/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      toast(msg);
      await load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const resetDevice = async (licenseId: string) => {
    try {
      await apiFetch('/api/devices/reset', { method: 'POST', body: JSON.stringify({ license_id: licenseId, reason: 'Admin reset from Users table', force: true }) });
      toast('HWID/Device association cleared.');
      await load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const runBulkAction = async (action: string) => {
    if (!selected.length) return;
    try {
      const res = await apiFetch('/api/licenses/bulk-action', {
        method: 'POST',
        body: JSON.stringify({ ids: selected, action, extend_days: 30 }),
      });
      toast(`Bulk ${action} applied to ${res.affected} record(s).`);
      setSelected([]);
      await load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const exportFile = async (format: 'csv' | 'json' | 'txt') => {
    const token = localStorage.getItem('kw_token');
    const res = await fetch(`/api/licenses/export?format=${format}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `keyward-licenses.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    toast(`Exported licenses as ${format.toUpperCase()}.`, 'info');
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div>
      <PageHeader
        title={title}
        description="Search, filter, generate, extend, ban, reset devices, and export license records."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => exportFile('csv')}>
              <Download className="w-3.5 h-3.5" /> CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => exportFile('json')}>
              JSON
            </Button>
            <Button variant="secondary" size="sm" onClick={() => exportFile('txt')}>
              TXT
            </Button>
            <Button variant="secondary" size="sm" onClick={() => { setBulkKeys([]); setBulkOpen(true); }}>
              <Layers className="w-3.5 h-3.5" /> Bulk Generate
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> New License
            </Button>
          </>
        }
      />

      {/* Search & Filters */}
      <GlassCard className="p-4 mb-5">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search key, username, Discord ID, user ID, note..."
              className="glass-input w-full rounded-xl pl-10 pr-4 py-2 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="glass-input rounded-xl px-3.5 py-2 text-sm bg-[#0c0e18]"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="unclaimed">Unclaimed</option>
            <option value="expired">Expired</option>
            <option value="banned">Banned</option>
            <option value="reset">Reset</option>
            <option value="revoked">Revoked</option>
          </select>
          <select
            value={projectFilter}
            onChange={(e) => { setProjectFilter(e.target.value); setPage(1); }}
            className="glass-input rounded-xl px-3.5 py-2 text-sm bg-[#0c0e18]"
          >
            <option value="">All Projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>

        {selected.length > 0 && (
          <div className="mt-3 pt-3 border-t border-white/8 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-indigo-300 font-semibold">{selected.length} selected:</span>
            <Button size="sm" variant="secondary" onClick={() => runBulkAction('extend')}>Extend +30d</Button>
            <Button size="sm" variant="secondary" onClick={() => runBulkAction('restore')}>Restore</Button>
            <Button size="sm" variant="danger" onClick={() => runBulkAction('suspend')}>Suspend</Button>
            <Button size="sm" variant="ghost" onClick={() => runBulkAction('delete_unused')}>Delete Unused</Button>
          </div>
        )}
      </GlassCard>

      {/* Table */}
      <GlassCard className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/8 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="p-3.5 w-8">
                  <input
                    type="checkbox"
                    checked={licenses.length > 0 && selected.length === licenses.length}
                    onChange={(e) => setSelected(e.target.checked ? licenses.map((l) => l.id) : [])}
                  />
                </th>
                <th className="p-3.5">License Key</th>
                <th className="p-3.5">User / Discord</th>
                <th className="p-3.5">Project</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5">Expiration</th>
                <th className="p-3.5">Devices</th>
                <th className="p-3.5">Execs</th>
                <th className="p-3.5">Last Activity</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {licenses.map((l) => (
                <tr key={l.id} className="hover:bg-white/3 transition">
                  <td className="p-3.5">
                    <input type="checkbox" checked={selected.includes(l.id)} onChange={() => toggleSelect(l.id)} />
                  </td>
                  <td className="p-3.5">
                    <div className="flex items-center gap-1.5">
                      <span className="mono font-medium text-slate-100">{l.license_key}</span>
                      <button onClick={() => copyKey(l.license_key)} className="text-slate-500 hover:text-indigo-300 cursor-pointer">
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{l.license_type} {l.note ? `· ${l.note}` : ''}</div>
                  </td>
                  <td className="p-3.5">
                    <div className="text-slate-200 font-medium">{l.username || <span className="text-slate-500">Unclaimed</span>}</div>
                    <div className="text-[10px] mono text-slate-500">{l.discord_id || l.user_id}</div>
                  </td>
                  <td className="p-3.5 text-slate-300">{l.project_name}</td>
                  <td className="p-3.5"><StatusBadge status={l.effective_status || l.status} /></td>
                  <td className="p-3.5 text-slate-300">{l.expires_at ? formatDate(l.expires_at) : 'Permanent'}</td>
                  <td className="p-3.5 text-slate-300 mono">{l.bound_devices}/{l.max_devices} ({l.reset_count}r)</td>
                  <td className="p-3.5 text-slate-300 tabular-nums">{l.execution_count}</td>
                  <td className="p-3.5 text-slate-500">{formatRelative(l.last_activity_at)}</td>
                  <td className="p-3.5">
                    <div className="flex items-center justify-end gap-1">
                      <button title="Extend +30d" onClick={() => patchLicense(l.id, { extend_days: 30 }, 'Extended by 30 days.')} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/10 cursor-pointer">
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      <button title="Reset HWID" onClick={() => resetDevice(l.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-amber-300 hover:bg-amber-500/10 cursor-pointer">
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      {l.status === 'banned' ? (
                        <button title="Unban" onClick={() => patchLicense(l.id, { status: 'active', ban_reason: '' }, 'License restored.')} className="p-1.5 rounded-lg text-emerald-400 hover:bg-emerald-500/10 cursor-pointer">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button title="Ban" onClick={() => patchLicense(l.id, { status: 'banned', ban_reason: 'Admin suspension' }, 'License banned.')} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer">
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button title="Delete" onClick={() => setDeleting(l)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-white/8 flex items-center justify-between text-xs text-slate-400">
          <span>Showing {licenses.length} of {pagination.total} licenses</span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
            <Button size="sm" variant="secondary" disabled={page >= pagination.total_pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      </GlassCard>

      {/* Create License Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create New License">
        <form onSubmit={createLicense} className="space-y-4">
          <Select label="Project" value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <div className="grid grid-cols-2 gap-4">
            <Select label="License Type" value={form.license_type} onChange={(e) => setForm({ ...form, license_type: e.target.value })}>
              <option value="temporary">Temporary</option>
              <option value="permanent">Permanent</option>
              <option value="trial">Trial</option>
              <option value="free">Free</option>
              <option value="premium">Premium</option>
              <option value="custom">Custom</option>
            </Select>
            <Input label="Duration (days)" type="number" min={0} disabled={form.license_type === 'permanent'} value={form.duration_days} onChange={(e) => setForm({ ...form, duration_days: Number(e.target.value) })} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Username (Optional)" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            <Input label="Discord ID (Optional)" value={form.discord_id} onChange={(e) => setForm({ ...form, discord_id: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Max Devices" type="number" min={1} max={20} value={form.max_devices} onChange={(e) => setForm({ ...form, max_devices: Number(e.target.value) })} />
            <Input label="Note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create License</Button>
          </div>
        </form>
      </Modal>

      {/* Bulk Generate Modal */}
      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="Bulk Generate Licenses">
        <form onSubmit={runBulkGenerate} className="space-y-4">
          <Select label="Project" value={bulkForm.project_id} onChange={(e) => setBulkForm({ ...bulkForm, project_id: e.target.value })}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Quantity" type="number" min={1} max={200} value={bulkForm.count} onChange={(e) => setBulkForm({ ...bulkForm, count: Number(e.target.value) })} />
            <Input label="Duration (days)" type="number" min={0} value={bulkForm.duration_days} onChange={(e) => setBulkForm({ ...bulkForm, duration_days: Number(e.target.value) })} />
          </div>
          <Input label="Batch Note" value={bulkForm.note} onChange={(e) => setBulkForm({ ...bulkForm, note: e.target.value })} />
          <Button type="submit" className="w-full" loading={saving}>Generate Keys</Button>
        </form>
        {bulkKeys.length > 0 && (
          <div className="mt-4 p-3 rounded-xl bg-black/40 border border-white/10 mono text-xs text-emerald-300 max-h-40 overflow-y-auto space-y-1">
            {bulkKeys.map((k) => <div key={k}>{k}</div>)}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          await apiFetch(`/api/licenses/${deleting.id}`, { method: 'DELETE' });
          toast('License deleted.');
          setDeleting(null);
          load();
          refreshMe();
        }}
        title="Delete License"
        message={`Permanently delete license key ${deleting?.license_key}? This cannot be undone.`}
        confirmLabel="Delete Key"
      />
    </div>
  );
}
