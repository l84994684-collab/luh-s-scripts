import { useEffect, useState } from 'react';
import { Check, CreditCard } from 'lucide-react';
import { apiFetch, formatCurrency, formatDate } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, PageHeader, StatusBadge } from '../components/ui';

export function BillingPage() {
  const { toast, refreshMe } = useAuth();
  const [data, setData] = useState<any>(null);
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('monthly');

  const load = async () => {
    const d = await apiFetch('/api/billing');
    setData(d);
  };

  useEffect(() => {
    load();
  }, []);

  const changePlan = async (planId: string) => {
    try {
      await apiFetch('/api/billing/change-plan', {
        method: 'POST',
        body: JSON.stringify({ plan_id: planId, billing_cycle: cycle }),
      });
      toast('Subscription plan updated immediately.');
      await load();
      refreshMe();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing & Subscriptions"
        description="Manage your active plan, compare limits, and review invoice history."
        actions={
          <div className="inline-flex p-1 rounded-xl bg-white/5 border border-white/8">
            <button onClick={() => setCycle('monthly')} className={`px-3 py-1 rounded-lg text-xs cursor-pointer ${cycle === 'monthly' ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}>Monthly</button>
            <button onClick={() => setCycle('yearly')} className={`px-3 py-1 rounded-lg text-xs cursor-pointer ${cycle === 'yearly' ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}>Yearly</button>
          </div>
        }
      />

      {data && (
        <>
          <GlassCard className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-xl bg-indigo-500/15 text-indigo-400"><CreditCard className="w-5 h-5" /></div>
              <div>
                <div className="text-sm font-semibold text-white">Current Plan: {data.subscription?.plan_name} ({data.subscription?.billing_cycle})</div>
                <div className="text-xs text-slate-400">Renews {formatDate(data.subscription?.current_period_end)}</div>
              </div>
            </div>
            <StatusBadge status={data.subscription?.status || 'active'} />
          </GlassCard>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5">
            {data.plans.map((p: any) => {
              const isCurrent = data.subscription?.plan_id === p.id;
              return (
                <GlassCard key={p.id} className={`p-5 flex flex-col ${isCurrent ? 'border-indigo-500/50' : ''}`}>
                  <div className="text-sm font-semibold text-indigo-300">{p.name}</div>
                  <div className="text-2xl font-bold text-white mt-1">
                    {formatCurrency(cycle === 'yearly' ? p.price_yearly_cents : p.price_monthly_cents)}
                    <span className="text-xs font-normal text-slate-400">/{cycle === 'yearly' ? 'yr' : 'mo'}</span>
                  </div>
                  <div className="mt-4 space-y-1.5 text-xs text-slate-300 flex-1">
                    <div>{p.max_projects} projects · {p.max_active_licenses.toLocaleString()} licenses</div>
                    <div>{p.max_api_requests_monthly.toLocaleString()} API req/mo · {p.max_webhooks} webhooks</div>
                    {p.features.slice(0, 3).map((f: string) => (
                      <div key={f} className="flex items-center gap-1.5 pt-1">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> {f}
                      </div>
                    ))}
                  </div>
                  <Button
                    className="mt-5 w-full"
                    size="sm"
                    variant={isCurrent ? 'secondary' : 'primary'}
                    disabled={isCurrent}
                    onClick={() => changePlan(p.id)}
                  >
                    {isCurrent ? 'Current Plan' : `Switch to ${p.name}`}
                  </Button>
                </GlassCard>
              );
            })}
          </div>

          <GlassCard className="p-5">
            <h2 className="text-sm font-semibold text-white mb-3">Invoice History</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/8 text-[11px] uppercase text-slate-500">
                    <th className="p-2.5">Invoice</th>
                    <th className="p-2.5">Plan</th>
                    <th className="p-2.5">Amount</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {data.invoices.map((inv: any) => (
                    <tr key={inv.id}>
                      <td className="p-2.5 mono text-white">{inv.invoice_number}</td>
                      <td className="p-2.5 text-slate-300">{inv.plan_name}</td>
                      <td className="p-2.5 text-slate-200">{formatCurrency(inv.amount_cents)}</td>
                      <td className="p-2.5"><StatusBadge status={inv.status} /></td>
                      <td className="p-2.5 text-right text-slate-500">{formatDate(inv.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </>
      )}
    </div>
  );
}
