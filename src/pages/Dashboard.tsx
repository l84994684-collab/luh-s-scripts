import { useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  Code2,
  FolderKanban,
  KeyRound,
  Plus,
  ShieldAlert,
  Terminal,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AppRoute } from '../types';
import { apiFetch, formatRelative } from '../api';
import { Button, GlassCard, PageHeader, Skeleton, StatCard, StatusBadge } from '../components/ui';

export function Dashboard({ navigate }: { navigate: (r: AppRoute) => void }) {
  const [range, setRange] = useState<'24h' | '7d' | '30d' | '90d'>('30d');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiFetch(`/api/dashboard/summary?range=${range}`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [range]);

  const usagePct = (used: number, max: number) => Math.min(100, Math.round((used / Math.max(1, max)) * 100));

  return (
    <div>
      <PageHeader
        title="Developer Dashboard"
        description="Real-time licensing metrics, execution telemetry, and resource usage from your database."
        actions={
          <>
            <div className="inline-flex p-1 rounded-xl bg-white/5 border border-white/8">
              {(['24h', '7d', '30d', '90d'] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer transition ${
                    range === r ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <Button size="sm" onClick={() => navigate('/projects')}>
              <Plus className="w-4 h-4" /> New Project
            </Button>
          </>
        }
      />

      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28" />)}
        </div>
      ) : data ? (
        <>
          {data.announcements?.length > 0 && (
            <div className="mb-5 p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-indigo-300">{data.announcements[0].title}</div>
                <div className="text-xs text-slate-300 mt-0.5">{data.announcements[0].message}</div>
              </div>
              <StatusBadge status={data.announcements[0].severity} />
            </div>
          )}

          {/* KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatCard label="Projects" value={data.kpis.total_projects} sub={`${data.kpis.total_scripts} total scripts`} icon={FolderKanban} accent="indigo" />
            <StatCard label="Active Licenses" value={data.kpis.active_licenses} sub={`${data.kpis.inactive_licenses} unclaimed/reset · ${data.kpis.expired_licenses} expired`} icon={KeyRound} accent="emerald" />
            <StatCard label="Total Executions" value={data.kpis.total_executions.toLocaleString()} sub={`${data.kpis.successful_executions} ok · ${data.kpis.failed_executions} failed`} icon={Zap} accent="cyan" />
            <StatCard label="API Requests" value={data.kpis.api_requests.toLocaleString()} sub={`${data.kpis.banned_licenses} banned · ${data.kpis.api_errors} API errors`} icon={Terminal} accent={data.kpis.banned_licenses > 0 ? 'amber' : 'indigo'} />
          </div>

          {/* Chart & Resource Limits */}
          <div className="grid lg:grid-cols-3 gap-5 mb-6">
            <GlassCard className="p-5 lg:col-span-2">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">Execution Timeline</h2>
                  <p className="text-xs text-slate-400">Authorized script executions over last {range}</p>
                </div>
                <Activity className="w-4 h-4 text-indigo-400" />
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.chart}>
                    <defs>
                      <linearGradient id="gradOk" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#6366f1" stopOpacity={0.45} />
                        <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gradFail" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#f43f5e" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                    <XAxis dataKey="bucket" stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'rgba(10,12,22,0.95)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                    <Area type="monotone" dataKey="success" name="Successful" stroke="#818cf8" fill="url(#gradOk)" strokeWidth={2} />
                    <Area type="monotone" dataKey="failed" name="Failed" stroke="#fb7185" fill="url(#gradFail)" strokeWidth={1.5} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>

            <GlassCard className="p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-semibold text-white">Plan &amp; Limits</h2>
                  <span className="text-xs font-semibold text-indigo-300 bg-indigo-500/15 px-2.5 py-0.5 rounded-full">
                    {data.plan.name}
                  </span>
                </div>
                <div className="space-y-4">
                  {[
                    { label: 'Projects', used: data.usage.projects, max: data.plan.max_projects },
                    { label: 'Active Licenses', used: data.usage.activeLicenses, max: data.plan.max_active_licenses },
                    { label: 'Webhooks', used: data.usage.webhooks, max: data.plan.max_webhooks },
                    { label: 'API Requests (mo)', used: data.usage.apiRequestsMonthly, max: data.plan.max_api_requests_monthly },
                  ].map((item) => (
                    <div key={item.label}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-400">{item.label}</span>
                        <span className="text-slate-200 mono">{item.used.toLocaleString()} / {item.max.toLocaleString()}</span>
                      </div>
                      <div className="h-2 rounded-full bg-white/8 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all"
                          style={{ width: `${usagePct(item.used, item.max)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-5 pt-4 border-t border-white/8 grid grid-cols-2 gap-2">
                <Button size="sm" variant="secondary" onClick={() => navigate('/licenses')}>
                  <KeyRound className="w-3.5 h-3.5" /> Licenses
                </Button>
                <Button size="sm" onClick={() => navigate('/billing')}>
                  Manage Plan
                </Button>
              </div>
            </GlassCard>
          </div>

          {/* Activity, Redemptions, Security */}
          <div className="grid lg:grid-cols-3 gap-5">
            <GlassCard className="p-5">
              <h2 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                <Code2 className="w-4 h-4 text-indigo-400" /> Recent Activity
              </h2>
              <div className="space-y-2.5">
                {data.recent_activity.map((a: any) => (
                  <div key={a.id} className="p-2.5 rounded-xl bg-white/4 border border-white/5 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium text-slate-200">{a.action}</span>
                      <span className="text-slate-500 shrink-0">{formatRelative(a.created_at)}</span>
                    </div>
                    <div className="text-slate-400 mt-0.5">{a.actor_name} · {a.target_type}</div>
                  </div>
                ))}
              </div>
            </GlassCard>

            <GlassCard className="p-5">
              <h2 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-400" /> Recent Redemptions
              </h2>
              <div className="space-y-2.5">
                {data.recent_redemptions.map((r: any) => (
                  <div key={r.id} className="p-2.5 rounded-xl bg-white/4 border border-white/5 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium text-white">{r.username || 'Anonymous'}</span>
                      <span className="text-slate-500">{formatRelative(r.redeemed_at)}</span>
                    </div>
                    <div className="text-slate-400 mt-0.5">{r.project_name} · {r.license_type}</div>
                  </div>
                ))}
              </div>
            </GlassCard>

            <GlassCard className="p-5">
              <h2 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400" /> Security Events
              </h2>
              <div className="space-y-2.5">
                {data.recent_security.map((s: any) => (
                  <div key={s.id} className="p-2.5 rounded-xl bg-white/4 border border-white/5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-200 truncate">{s.title}</span>
                      <StatusBadge status={s.severity} />
                    </div>
                    <div className="text-slate-400 mt-1 line-clamp-1">{s.description}</div>
                  </div>
                ))}
              </div>
              {data.kpis.banned_licenses > 0 && (
                <div className="mt-3 flex items-center gap-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                  <Ban className="w-3.5 h-3.5" /> {data.kpis.banned_licenses} banned license(s) monitored
                </div>
              )}
            </GlassCard>
          </div>
        </>
      ) : null}
    </div>
  );
}
