import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Gift, KeyRound, Webhook } from 'lucide-react';
import { apiFetch } from '../api';
import { GlassCard, PageHeader, StatCard } from '../components/ui';

export function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const [projectId, setProjectId] = useState('');
  const [projects, setProjects] = useState<any[]>([]);
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    apiFetch('/api/projects').then((d) => setProjects(d.projects || []));
  }, []);

  useEffect(() => {
    const q = new URLSearchParams({ days: String(days), ...(projectId ? { project_id: projectId } : {}) });
    apiFetch(`/api/analytics/overview?${q}`).then(setData);
  }, [days, projectId]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics & Telemetry"
        description="Real database-backed execution trends, license growth, API usage, and webhook delivery health."
        actions={
          <div className="flex gap-2">
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="glass-input rounded-xl px-3 py-1.5 text-xs bg-[#0c0e18]"
            >
              <option value="">All Projects</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="glass-input rounded-xl px-3 py-1.5 text-xs bg-[#0c0e18]"
            >
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
          </div>
        }
      />

      {data && (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Redemption Rate" value={`${data.metrics.redemption_rate}%`} icon={KeyRound} accent="emerald" />
            <StatCard label="Webhook Success" value={`${data.metrics.webhook_success_rate}%`} icon={Webhook} accent="indigo" />
            <StatCard label="Reward Claims" value={data.metrics.reward_redemptions} icon={Gift} accent="cyan" />
            <StatCard label="Webhooks Sent" value={data.metrics.total_webhooks_sent} icon={Activity} accent="amber" />
          </div>

          <div className="grid lg:grid-cols-2 gap-5">
            <GlassCard className="p-5">
              <h2 className="text-sm font-semibold text-white mb-4">Executions (Success vs Failed)</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.execution_timeline}>
                    <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                    <XAxis dataKey="date" stroke="#64748b" fontSize={10} tickLine={false} />
                    <YAxis stroke="#64748b" fontSize={10} tickLine={false} />
                    <Tooltip contentStyle={{ backgroundColor: '#0c0e18', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, fontSize: 12 }} />
                    <Bar dataKey="success" fill="#6366f1" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="failed" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>

            <GlassCard className="p-5">
              <h2 className="text-sm font-semibold text-white mb-4">API Request Volume</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.api_usage}>
                    <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                    <XAxis dataKey="date" stroke="#64748b" fontSize={10} tickLine={false} />
                    <YAxis stroke="#64748b" fontSize={10} tickLine={false} />
                    <Tooltip contentStyle={{ backgroundColor: '#0c0e18', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, fontSize: 12 }} />
                    <Line type="monotone" dataKey="requests" stroke="#22d3ee" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="errors" stroke="#fb7185" strokeWidth={1.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>
          </div>
        </>
      )}
    </div>
  );
}
