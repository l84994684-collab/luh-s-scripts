import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  Code2,
  KeyRound,
  Lock,
  ShieldCheck,
  Terminal,
  Webhook,
  Zap,
} from 'lucide-react';
import type { AppRoute, Plan } from '../types';
import { apiFetch, formatCurrency } from '../api';
import { PublicNav } from '../components/PublicNav';
import { Button, GlassCard, Input, Textarea } from '../components/ui';
import { useAuth } from '../context/AuthContext';

export function PublicHome({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { toast } = useAuth();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [contact, setContact] = useState({ name: '', email: '', subject: '', message: '' });
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch('/api/public/plans')
      .then((d) => setPlans(d.plans || []))
      .catch(() => {});
  }, []);

  const submitContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      await apiFetch('/api/public/contact', { method: 'POST', body: JSON.stringify(contact) });
      toast('Message received! Our team will respond shortly.');
      setContact({ name: '', email: '', subject: '', message: '' });
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  const features = [
    {
      icon: KeyRound,
      title: 'License & Key Lifecycle',
      desc: 'Generate, extend, redeem, suspend, revoke, and audit temporary, trial, permanent, or custom licenses with atomic conflict protection.',
    },
    {
      icon: Code2,
      title: 'Versioned Script Delivery',
      desc: 'Upload Lua, Luau, TXT, and TypeScript builds with full version history, rollbacks, heartbeat checks, and instant Kill Switch.',
    },
    {
      icon: Bot,
      title: 'Native Discord Integration',
      desc: 'Connect multi-server Discord bots with role synchronization, interactive user panels, and permission-checked slash commands.',
    },
    {
      icon: Lock,
      title: 'AES-256-GCM Source Locker',
      desc: 'Encrypted source archives using authenticated encryption, unique nonces, per-backup KDF salts, and optional custom passphrases.',
    },
    {
      icon: Webhook,
      title: 'Signed Webhooks & REST API',
      desc: 'Versioned JSON API with scoped keys, sliding-window rate limits, HMAC-SHA256 webhook signatures, and retry queues.',
    },
    {
      icon: Zap,
      title: 'Real-Time Analytics',
      desc: 'Live database-backed execution timelines, redemption funnels, API usage metrics, and security event telemetry.',
    },
  ];

  const faqs = [
    {
      q: 'How does tenant isolation work on Keyward?',
      a: 'Every project, script, license, webhook, and encrypted backup is strictly scoped to your authenticated account ID at the database query layer.',
    },
    {
      q: 'Can I configure plan limits without editing code?',
      a: 'Yes. Platform owners can adjust pricing, project caps, active license limits, API quotas, and feature flags dynamically in the Admin Console.',
    },
    {
      q: 'How is my source code encrypted in the Source Locker?',
      a: 'Backups are encrypted with AES-256-GCM authenticated encryption, unique 12-byte nonces, and scrypt-derived keys with optional user passphrases.',
    },
    {
      q: 'Does Keyward support Discord bot automation?',
      a: 'Yes. Developers can connect Discord servers, map buyer/trial/expired/admin roles, customize the persistent embed panel, and execute verified slash commands.',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <PublicNav route="/" navigate={navigate} />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden py-20 sm:py-28 px-4 sm:px-6">
          <div className="max-w-5xl mx-auto text-center">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-500/12 border border-indigo-500/25 text-indigo-300 text-xs font-medium mb-6">
              <ShieldCheck className="w-3.5 h-3.5" />
              Enterprise-Grade Script Licensing &amp; Developer SaaS
            </div>
            <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-white leading-[1.08]">
              Control, License &amp; Distribute Your Scripts with{' '}
              <span className="bg-gradient-to-r from-indigo-400 via-purple-400 to-cyan-400 bg-clip-text text-transparent">
                Confidence
              </span>
            </h1>
            <p className="mt-6 text-base sm:text-lg text-slate-400 max-w-2xl mx-auto leading-relaxed">
              Keyward is a unified platform for legitimate software distribution — combining multi-project script versioning, HWID device authorization, Discord bot automation, AES-256-GCM source backups, and a fully documented REST API.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Button size="lg" onClick={() => navigate('/register')}>
                Start Building Free
                <ArrowRight className="w-4 h-4" />
              </Button>
              <Button size="lg" variant="secondary" onClick={() => navigate('/docs')}>
                Read Documentation
              </Button>
              <Button size="lg" variant="ghost" onClick={() => navigate('/redeem')}>
                Redeem a Key
              </Button>
            </div>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-xs text-slate-500">
              <span>✓ Strict Tenant Isolation</span>
              <span>✓ AES-256-GCM Vault</span>
              <span>✓ HMAC-SHA256 Webhooks</span>
              <span>✓ Role-Based Access Control</span>
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section className="py-16 px-4 sm:px-6 max-w-7xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold text-white">Everything you need to run software licensing</h2>
            <p className="text-sm text-slate-400 mt-2">Built with modular architecture and real relational database persistence.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {features.map((f) => {
              const Icon = f.icon;
              return (
                <GlassCard key={f.title} className="p-6" hover>
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/12 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-4">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-semibold text-white">{f.title}</h3>
                  <p className="text-sm text-slate-400 mt-2 leading-relaxed">{f.desc}</p>
                </GlassCard>
              );
            })}
          </div>
        </section>

        {/* API & Security Spotlight */}
        <section className="py-16 px-4 sm:px-6 max-w-7xl mx-auto">
          <div className="grid lg:grid-cols-2 gap-6 items-center">
            <GlassCard className="p-7">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-400 mb-3">
                <Terminal className="w-4 h-4" />
                Developer REST API
              </div>
              <h3 className="text-2xl font-bold text-white">Integrate licensing into any workflow</h3>
              <p className="text-sm text-slate-400 mt-3 leading-relaxed">
                Scoped API keys, consistent JSON envelopes, request IDs, sliding-window rate limit headers, and versioned endpoints for projects, scripts, licenses, devices, webhooks, and analytics.
              </p>
              <div className="mt-6 flex gap-3">
                <Button size="sm" onClick={() => navigate('/api-docs')}>Explore API Reference</Button>
                <Button size="sm" variant="secondary" onClick={() => navigate('/status')}>System Status</Button>
              </div>
            </GlassCard>
            <GlassCard className="p-5 mono text-xs overflow-x-auto bg-[#070912]/90">
              <div className="text-slate-500 mb-2"># Create a license via Keyward v1 REST API</div>
              <pre className="text-indigo-200 leading-relaxed">{`curl -X POST https://api.keyward.dev/api/v1/licenses \\
  -H "X-API-Key: kw_live_your_scoped_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "project_id": "proj_aurora_hub",
    "license_type": "premium",
    "duration_days": 30,
    "max_devices": 1
  }'`}</pre>
              <div className="mt-3 pt-3 border-t border-white/8 text-emerald-300">
                {`{ "data": { "license_key": "KW-8F2A-41C9-B7E0-D421", "status": "unclaimed" } }`}
              </div>
            </GlassCard>
          </div>
        </section>

        {/* Pricing Preview */}
        <section className="py-16 px-4 sm:px-6 max-w-7xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold text-white">Transparent, database-configured plans</h2>
            <p className="text-sm text-slate-400 mt-2">Limits are enforced directly on the backend and editable by administrators.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {plans.map((p) => (
              <GlassCard
                key={p.id}
                className={`p-6 flex flex-col ${p.slug === 'pro' ? 'border-indigo-500/40 shadow-indigo-900/30' : ''}`}
                hover
              >
                <div className="text-sm font-semibold text-indigo-300">{p.name}</div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-3xl font-bold text-white">{formatCurrency(p.price_monthly_cents)}</span>
                  <span className="text-xs text-slate-400">/month</span>
                </div>
                <p className="text-xs text-slate-400 mt-2 min-h-[36px]">{p.description}</p>
                <ul className="mt-5 space-y-2 flex-1">
                  {p.features.slice(0, 5).map((feat) => (
                    <li key={feat} className="flex items-start gap-2 text-xs text-slate-300">
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      {feat}
                    </li>
                  ))}
                </ul>
                <Button
                  className="mt-6 w-full"
                  variant={p.slug === 'pro' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => navigate('/register')}
                >
                  Choose {p.name}
                </Button>
              </GlassCard>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section className="py-16 px-4 sm:px-6 max-w-3xl mx-auto">
          <h2 className="text-2xl font-bold text-white text-center mb-8">Frequently asked questions</h2>
          <div className="space-y-3">
            {faqs.map((f, i) => (
              <GlassCard key={f.q} className="overflow-hidden">
                <button
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  className="w-full px-5 py-4 flex items-center justify-between text-left text-sm font-medium text-white cursor-pointer"
                >
                  {f.q}
                  <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${openFaq === i ? 'rotate-180' : ''}`} />
                </button>
                {openFaq === i && (
                  <div className="px-5 pb-4 text-sm text-slate-400 leading-relaxed">{f.a}</div>
                )}
              </GlassCard>
            ))}
          </div>
        </section>

        {/* Contact */}
        <section className="py-16 px-4 sm:px-6 max-w-2xl mx-auto">
          <GlassCard className="p-7">
            <h2 className="text-xl font-bold text-white">Contact Support</h2>
            <p className="text-xs text-slate-400 mt-1 mb-5">Questions about enterprise licensing, integrations, or onboarding?</p>
            <form onSubmit={submitContact} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <Input label="Name" required value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} placeholder="Jane Doe" />
                <Input label="Email" type="email" required value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder="jane@studio.dev" />
              </div>
              <Input label="Subject" required value={contact.subject} onChange={(e) => setContact({ ...contact, subject: e.target.value })} placeholder="Enterprise plan inquiry" />
              <Textarea label="Message" required rows={4} value={contact.message} onChange={(e) => setContact({ ...contact, message: e.target.value })} placeholder="Tell us about your project..." />
              <Button type="submit" loading={sending}>Send Message</Button>
            </form>
          </GlassCard>
        </section>
      </main>

      <footer className="border-t border-white/8 py-10 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div>© {new Date().getFullYear()} Keyward Software Licensing Platform. Original implementation &amp; branding.</div>
          <div className="flex gap-5">
            <button onClick={() => navigate('/docs')} className="hover:text-slate-300 cursor-pointer">Docs</button>
            <button onClick={() => navigate('/api-docs')} className="hover:text-slate-300 cursor-pointer">API</button>
            <button onClick={() => navigate('/pricing')} className="hover:text-slate-300 cursor-pointer">Pricing</button>
            <button onClick={() => navigate('/status')} className="hover:text-slate-300 cursor-pointer">Status</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
