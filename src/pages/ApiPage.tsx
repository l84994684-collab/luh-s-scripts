import { useEffect, useState } from 'react';
import { Copy, KeyRound, Plus, RotateCw, Trash2 } from 'lucide-react';
import { apiFetch, formatRelative } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, Input, Modal, PageHeader, StatusBadge } from '../components/ui';

export function ApiPage() {
  const { toast } = useAuth();
  const [keys, setKeys] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['read', 'write', 'licenses', 'scripts', 'analytics']);
  const [rateLimitVal, setRateLimitVal] = useState(120);
  const [secretOnce, setSecretOnce] = useState<string | null>(null);

  const load = async () => {
    const d = await apiFetch('/api/auth/api-keys');
    setKeys(d.api_keys || []);
  };

  useEffect(() => {
    load();
  }, []);

  const toggleScope = (sc: string) => {
    setScopes((prev) => (prev.includes(sc) ? prev.filter((x) => x !== sc) : [...prev, sc]));
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/auth/api-keys', {
        method: 'POST',
        body: JSON.stringify({ name, scopes, rate_limit_per_min: rateLimitVal }),
      });
      setSecretOnce(res.api_key.secret_once);
      setCreateOpen(false);
      setName('');
      toast('API key created. Copy it now — it will not be shown again.');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const rotate = async (id: string) => {
    const res = await apiFetch(`/api/auth/api-keys/${id}/rotate`, { method: 'POST' });
    setSecretOnce(res.secret_once);
    toast('API key rotated.', 'info');
    load();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Developer API Keys"
        description="Manage scoped credentials for /api/v1/* endpoints with per-key rate limits and instant rotation."
        actions={<Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" /> Create API Key</Button>}
      />

      {secretOnce && (
        <GlassCard className="p-5 border-emerald-500/40 bg-emerald-950/25">
          <div className="text-sm font-semibold text-emerald-300">Save your API key now</div>
          <p className="text-xs text-slate-300 mt-1 mb-3">For security reasons, private keys are hashed and cannot be viewed again.</p>
          <div className="flex items-center gap-2">
            <code className="mono text-xs bg-black/50 px-3 py-2 rounded-lg text-emerald-200 flex-1 overflow-x-auto">{secretOnce}</code>
            <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard.writeText(secretOnce); toast('Copied!'); }}>
              <Copy className="w-3.5 h-3.5" /> Copy
            </Button>
          </div>
        </GlassCard>
      )}

      <div className="grid gap-4">
        {keys.map((k) => (
          <GlassCard key={k.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-indigo-400" />
                <span className="font-semibold text-white text-sm">{k.name}</span>
                <StatusBadge status={k.status} />
              </div>
              <div className="mono text-xs text-slate-400">{k.key_prefix}•••••••••••• · {k.rate_limit_per_min} req/min · last used {formatRelative(k.last_used_at)}</div>
              <div className="flex flex-wrap gap-1 pt-1">
                {k.scopes.map((s: string) => (
                  <span key={s} className="text-[10px] mono px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300">{s}</span>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => rotate(k.id)}><RotateCw className="w-3.5 h-3.5" /> Rotate</Button>
              <Button size="sm" variant="ghost" className="text-rose-400" onClick={async () => { await apiFetch(`/api/auth/api-keys/${k.id}`, { method: 'DELETE' }); toast('API key revoked.'); load(); }}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          </GlassCard>
        ))}
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Scoped API Key">
        <form onSubmit={create} className="space-y-4">
          <Input label="Key Name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Discord Bot Production" />
          <Input label="Rate Limit (requests / min)" type="number" min={10} max={5000} value={rateLimitVal} onChange={(e) => setRateLimitVal(Number(e.target.value))} />
          <div>
            <div className="text-xs font-medium text-slate-300 mb-2">Permission Scopes</div>
            <div className="flex flex-wrap gap-2">
              {['read', 'write', 'licenses', 'scripts', 'analytics'].map((sc) => (
                <button
                  type="button"
                  key={sc}
                  onClick={() => toggleScope(sc)}
                  className={`px-3 py-1 rounded-lg text-xs mono border cursor-pointer transition ${
                    scopes.includes(sc) ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200' : 'bg-white/4 border-white/10 text-slate-400'
                  }`}
                >
                  {sc}
                </button>
              ))}
            </div>
          </div>
          <Button type="submit" className="w-full" disabled={scopes.length === 0}>Generate API Key</Button>
        </form>
      </Modal>
    </div>
  );
}
