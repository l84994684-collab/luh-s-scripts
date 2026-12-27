import { useEffect, useState } from 'react';
import { Check, CheckCircle2, KeyRound, Server, Terminal } from 'lucide-react';
import type { AppRoute, Plan } from '../types';
import { apiFetch, formatCurrency, formatDate } from '../api';
import { PublicNav } from '../components/PublicNav';
import { Button, GlassCard, Input, StatusBadge } from '../components/ui';
import { useAuth } from '../context/AuthContext';

export function PublicPricing({ navigate }: { navigate: (r: AppRoute) => void }) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [yearly, setYearly] = useState(false);

  useEffect(() => {
    apiFetch('/api/public/plans').then((d) => setPlans(d.plans || [])).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      <PublicNav route="/pricing" navigate={navigate} />
      <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-16">
        <div className="text-center mb-10">
          <h1 className="text-3xl sm:text-4xl font-bold text-white">Simple, configurable SaaS pricing</h1>
          <p className="text-sm text-slate-400 mt-2">Every limit below is loaded live from the database and enforced server-side.</p>
          <div className="mt-6 inline-flex p-1 rounded-xl bg-white/6 border border-white/10">
            <button
              onClick={() => setYearly(false)}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${!yearly ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
            >
              Monthly
            </button>
            <button
              onClick={() => setYearly(true)}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${yearly ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
            >
              Yearly (Save ~20%)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {plans.map((p) => (
            <GlassCard key={p.id} className={`p-6 flex flex-col ${p.slug === 'pro' ? 'border-indigo-500/45' : ''}`} hover>
              <h2 className="text-lg font-bold text-white">{p.name}</h2>
              <p className="text-xs text-slate-400 mt-1 min-h-[34px]">{p.description}</p>
              <div className="mt-5 flex items-baseline gap-1">
                <span className="text-3xl font-bold text-white">
                  {formatCurrency(yearly ? Math.round(p.price_yearly_cents / 12) : p.price_monthly_cents)}
                </span>
                <span className="text-xs text-slate-400">/mo</span>
              </div>
              <div className="mt-5 pt-5 border-t border-white/8 space-y-2 text-xs text-slate-300 flex-1">
                <div><strong>{p.max_projects}</strong> projects</div>
                <div><strong>{p.max_scripts_per_project}</strong> scripts / project</div>
                <div><strong>{p.max_active_licenses.toLocaleString()}</strong> active licenses</div>
                <div><strong>{p.max_api_requests_monthly.toLocaleString()}</strong> API req / month</div>
                <div><strong>{p.max_webhooks}</strong> webhooks</div>
                {p.features.map((f) => (
                  <div key={f} className="flex items-start gap-2 pt-1">
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </div>
                ))}
              </div>
              <Button className="mt-6 w-full" onClick={() => navigate('/register')}>
                Get Started
              </Button>
            </GlassCard>
          ))}
        </div>
      </main>
    </div>
  );
}

export function PublicDocs({ navigate, isApi = false }: { navigate: (r: AppRoute) => void; isApi?: boolean }) {
  const endpoints = [
    { method: 'GET', path: '/api/v1/account', scope: 'read', desc: 'Retrieve account metadata, active plan limits, and monthly usage.' },
    { method: 'GET', path: '/api/v1/projects', scope: 'read', desc: 'List all active projects owned by the API key tenant.' },
    { method: 'GET', path: '/api/v1/scripts', scope: 'read', desc: 'List script metadata, current versions, and execution counts.' },
    { method: 'GET', path: '/api/v1/licenses', scope: 'licenses', desc: 'Paginated list of licenses with status and expiration.' },
    { method: 'POST', path: '/api/v1/licenses', scope: 'licenses', desc: 'Create a new license key programmatically.' },
    { method: 'POST', path: '/api/v1/licenses/:id/reset-hwid', scope: 'licenses', desc: 'Clear authorized device bindings for a license.' },
    { method: 'GET', path: '/api/v1/analytics', scope: 'analytics', desc: 'Fetch total executions, active licenses, and API usage.' },
    { method: 'GET', path: '/api/v1/webhooks', scope: 'read', desc: 'Inspect configured webhook destinations and events.' },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <PublicNav route={isApi ? '/api-docs' : '/docs'} navigate={navigate} />
      <main className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-14 space-y-8">
        <div>
          <h1 className="text-3xl font-bold text-white">{isApi ? 'REST API Reference (v1)' : 'Platform Documentation'}</h1>
          <p className="text-sm text-slate-400 mt-2">
            Authenticate requests using your scoped API key via the <code className="mono text-indigo-300">X-API-Key</code> header. All responses include <code className="mono text-indigo-300">X-Request-Id</code> and sliding-window <code className="mono text-indigo-300">X-RateLimit-*</code> headers.
          </p>
        </div>

        <GlassCard className="p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Terminal className="w-4 h-4 text-indigo-400" />
            Quick Start Guide
          </div>
          <ol className="list-decimal list-inside space-y-2 text-sm text-slate-300">
            <li>Create an account or sign in with the demo developer credentials.</li>
            <li>Create a <strong>Project</strong> and configure HWID reset cooldown &amp; default license duration.</li>
            <li>Upload a <strong>Script</strong> (Lua, Luau, TXT, TS) and toggle Heartbeat, Lightning Mode, or Kill Switch.</li>
            <li>Generate a <strong>License Key</strong> and share the public redemption URL (<code className="mono text-indigo-300">/redeem</code>).</li>
            <li>Create a scoped <strong>API Key</strong> and connect webhooks or Discord bots for real-time automation.</li>
          </ol>
        </GlassCard>

        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-white">Endpoints</h2>
          {endpoints.map((ep) => (
            <GlassCard key={ep.path + ep.method} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  className={`mono text-xs font-bold px-2.5 py-1 rounded-lg ${
                    ep.method === 'POST'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                  }`}
                >
                  {ep.method}
                </span>
                <div>
                  <div className="mono text-sm text-white">{ep.path}</div>
                  <div className="text-xs text-slate-400">{ep.desc}</div>
                </div>
              </div>
              <span className="text-[11px] mono text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 px-2.5 py-1 rounded-lg self-start sm:self-center">
                scope: {ep.scope}
              </span>
            </GlassCard>
          ))}
        </div>
      </main>
    </div>
  );
}

export function PublicStatus({ navigate }: { navigate: (r: AppRoute) => void }) {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    apiFetch('/api/public/status').then(setData).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      <PublicNav route="/status" navigate={navigate} />
      <main className="max-w-4xl mx-auto w-full px-4 sm:px-6 py-14 space-y-6">
        <GlassCard className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">System Status</h1>
              <p className="text-xs text-slate-400">Live telemetry from the Keyward backend database.</p>
            </div>
          </div>
          {data && <StatusBadge status={data.overall} />}
        </GlassCard>

        {data && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <GlassCard className="p-4">
                <div className="text-xs text-slate-400">API Uptime</div>
                <div className="text-2xl font-bold text-emerald-400 mt-1">{data.uptime_percent}%</div>
              </GlassCard>
              <GlassCard className="p-4">
                <div className="text-xs text-slate-400">Active Projects</div>
                <div className="text-2xl font-bold text-white mt-1">{data.metrics.projects}</div>
              </GlassCard>
              <GlassCard className="p-4">
                <div className="text-xs text-slate-400">API Requests Tracked</div>
                <div className="text-2xl font-bold text-white mt-1">{data.metrics.api_requests_tracked}</div>
              </GlassCard>
            </div>

            <GlassCard className="divide-y divide-white/6">
              {data.components.map((c: any) => (
                <div key={c.name} className="px-5 py-4 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-white">{c.name}</div>
                    <div className="text-xs text-slate-500">{c.latency_ms}ms avg latency</div>
                  </div>
                  <StatusBadge status={c.status} />
                </div>
              ))}
            </GlassCard>
          </>
        )}
      </main>
    </div>
  );
}

export function PublicRedeem({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { toast } = useAuth();
  const [form, setForm] = useState({ license_key: '', username: '', discord_id: '' });
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setResult(null);
    try {
      const res = await apiFetch('/api/public/redeem', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setResult(res);
      toast('License redeemed successfully!');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <PublicNav route="/redeem" navigate={navigate} />
      <main className="max-w-lg mx-auto w-full px-4 sm:px-6 py-16">
        <GlassCard className="p-7">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Redeem License Key</h1>
              <p className="text-xs text-slate-400">Activate your software access securely.</p>
            </div>
          </div>

          <form onSubmit={submit} className="space-y-4">
            <Input
              label="License Key"
              required
              className="mono uppercase"
              placeholder="KW-DEMO-FREE-2026-0001"
              value={form.license_key}
              onChange={(e) => setForm({ ...form, license_key: e.target.value })}
            />
            <Input
              label="Username"
              required
              placeholder="your_username"
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
            />
            <Input
              label="Discord ID (Optional)"
              placeholder="123456789012345678"
              value={form.discord_id}
              onChange={(e) => setForm({ ...form, discord_id: e.target.value })}
            />
            <Button type="submit" className="w-full" loading={loading}>
              Redeem &amp; Activate
            </Button>
          </form>

          {result?.ok && (
            <div className="mt-5 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-200 text-xs space-y-1">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4" /> Activated: {result.license.project_name}
              </div>
              <div>Type: {result.license.license_type}</div>
              <div>Expires: {formatDate(result.license.expires_at)}</div>
            </div>
          )}

          <p className="mt-5 text-[11px] text-slate-500 text-center">
            Demo unclaimed key to try: <code className="mono text-indigo-300">KW-DEMO-FREE-2026-0001</code>
          </p>
        </GlassCard>
      </main>
    </div>
  );
}
