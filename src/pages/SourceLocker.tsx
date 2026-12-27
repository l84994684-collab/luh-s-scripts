import { useEffect, useState } from 'react';
import { Lock, Plus, Trash2, Unlock } from 'lucide-react';
import { apiFetch, formatRelative } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, Input, Modal, PageHeader, Select, Textarea } from '../components/ui';

export function SourceLockerPage() {
  const { toast } = useAuth();
  const [backups, setBackups] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [decryptTarget, setDecryptTarget] = useState<any>(null);
  const [passphrase, setPassphrase] = useState('');
  const [decryptedContent, setDecryptedContent] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', filename: '', project_id: '', content: '', passphrase: '', note: '' });

  const load = async () => {
    const [b, p] = await Promise.all([apiFetch('/api/locker'), apiFetch('/api/projects')]);
    setBackups(b.backups || []);
    setProjects(p.projects || []);
  };

  useEffect(() => {
    load();
  }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/locker', { method: 'POST', body: JSON.stringify(form) });
      toast(res.recovery_notice || 'Encrypted backup saved.');
      setCreateOpen(false);
      setForm({ name: '', filename: '', project_id: '', content: '', passphrase: '', note: '' });
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const decrypt = async (b: any, pass = '') => {
    try {
      const res = await apiFetch(`/api/locker/${b.id}/decrypt`, {
        method: 'POST',
        body: JSON.stringify({ passphrase: pass }),
      });
      setDecryptedContent(res.content);
      setDecryptTarget(b);
      toast('Authenticated AES-256-GCM decryption verified.');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Source Locker"
        description="Authenticated AES-256-GCM encrypted source backups with unique nonces, scrypt KDF salts, and SHA-256 integrity checksums."
        actions={<Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" /> Encrypt Backup</Button>}
      />

      <div className="grid gap-4">
        {backups.map((b) => (
          <GlassCard key={b.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-emerald-400" />
                <span className="font-semibold text-white text-sm">{b.name}</span>
                <span className="text-[10px] mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">AES-256-GCM</span>
                {!!b.uses_custom_passphrase && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">Custom Key</span>
                )}
              </div>
              <div className="mono text-xs text-slate-400">
                {b.filename} · {b.file_size} bytes · {b.project_name || 'Global'} · {formatRelative(b.created_at)}
              </div>
              <div className="mono text-[10px] text-slate-500">SHA-256: {b.checksum_sha256.slice(0, 32)}...</div>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (b.uses_custom_passphrase) {
                    setDecryptTarget(b);
                    setDecryptedContent(null);
                    setPassphrase('');
                  } else {
                    decrypt(b);
                  }
                }}
              >
                <Unlock className="w-3.5 h-3.5" /> Decrypt &amp; View
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-rose-400"
                onClick={async () => { await apiFetch(`/api/locker/${b.id}`, { method: 'DELETE' }); toast('Backup deleted.'); load(); }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          </GlassCard>
        ))}
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Encrypted Backup" maxWidth="max-w-xl">
        <form onSubmit={create} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <Input label="Backup Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Release Snapshot" />
            <Input label="Filename" required value={form.filename} onChange={(e) => setForm({ ...form, filename: e.target.value })} placeholder="core_v2.4.luau" />
          </div>
          <Select label="Project (Optional)" value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}>
            <option value="">Global Vault</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Input label="Custom Passphrase (Optional)" type="password" value={form.passphrase} onChange={(e) => setForm({ ...form, passphrase: e.target.value })} placeholder="Leave blank to use vault master key" />
          <Textarea label="Source Code to Encrypt" className="mono text-xs" rows={7} required value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
          <Button type="submit" className="w-full">Encrypt &amp; Store</Button>
        </form>
      </Modal>

      <Modal
        open={!!decryptTarget}
        onClose={() => { setDecryptTarget(null); setDecryptedContent(null); }}
        title={decryptTarget ? `Decrypt: ${decryptTarget.name}` : ''}
        maxWidth="max-w-2xl"
      >
        {decryptTarget?.uses_custom_passphrase && decryptedContent === null ? (
          <div className="space-y-4">
            <p className="text-xs text-slate-400">This archive is sealed with a custom passphrase. Keyward cannot recover it without your key.</p>
            <Input label="Passphrase" type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
            <Button onClick={() => decrypt(decryptTarget, passphrase)}>Unlock Archive</Button>
          </div>
        ) : (
          <pre className="p-4 rounded-xl bg-black/50 border border-white/10 mono text-xs text-emerald-200 overflow-x-auto max-h-96">
            {decryptedContent}
          </pre>
        )}
      </Modal>
    </div>
  );
}
