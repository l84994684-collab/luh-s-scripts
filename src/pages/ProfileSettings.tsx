import { useEffect, useState } from 'react';
import { Lock, Monitor, ShieldCheck } from 'lucide-react';
import { apiFetch, formatRelative } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, Input, PageHeader, Textarea } from '../components/ui';

export function ProfileSettingsPage({ title = 'Profile & Settings' }: { title?: string }) {
  const { account, toast, refreshMe } = useAuth();
  const [profile, setProfile] = useState({ username: '', bio: '', discord_id: '' });
  const [pw, setPw] = useState({ current_password: '', new_password: '' });
  const [sessions, setSessions] = useState<any[]>([]);
  const [totpSetup, setTotpSetup] = useState<{ secret: string; current_code_preview: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');

  const load = async () => {
    const s = await apiFetch('/api/auth/sessions');
    setSessions(s.sessions || []);
  };

  useEffect(() => {
    if (account) {
      setProfile({ username: account.username, bio: account.bio || '', discord_id: account.discord_id || '' });
    }
    load();
  }, [account]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(profile) });
      toast('Profile updated.');
      refreshMe();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/change-password', { method: 'POST', body: JSON.stringify(pw) });
      toast('Password updated.');
      setPw({ current_password: '', new_password: '' });
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title={title} description="Manage your developer identity, password, two-factor authentication, and active sessions." />

      <div className="grid lg:grid-cols-2 gap-6">
        <GlassCard className="p-5">
          <h2 className="text-sm font-semibold text-white mb-4">Account Profile</h2>
          <form onSubmit={saveProfile} className="space-y-4">
            <Input label="Username" value={profile.username} onChange={(e) => setProfile({ ...profile, username: e.target.value })} />
            <Input label="Discord ID" value={profile.discord_id} onChange={(e) => setProfile({ ...profile, discord_id: e.target.value })} />
            <Textarea label="Bio" rows={3} value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} />
            <Button type="submit" size="sm">Save Profile</Button>
          </form>
        </GlassCard>

        <div className="space-y-6">
          <GlassCard className="p-5">
            <h2 className="text-sm font-semibold text-white mb-4 flex items-center gap-2"><Lock className="w-4 h-4 text-indigo-400" /> Change Password</h2>
            <form onSubmit={changePassword} className="space-y-3">
              <Input label="Current Password" type="password" required value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} />
              <Input label="New Password" type="password" required minLength={8} value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} />
              <Button type="submit" size="sm">Update Password</Button>
            </form>
          </GlassCard>

          <GlassCard className="p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-emerald-400" /> Two-Factor Authentication (2FA)</h2>
            {account?.two_factor_enabled ? (
              <div className="flex items-center justify-between text-xs">
                <span className="text-emerald-400 font-medium">2FA is active on this account.</span>
                <Button size="sm" variant="danger" onClick={async () => { await apiFetch('/api/auth/2fa/disable', { method: 'POST' }); toast('2FA disabled.', 'info'); refreshMe(); }}>Disable</Button>
              </div>
            ) : totpSetup ? (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-black/40 mono text-indigo-300">Secret: {totpSetup.secret}<br />Current Code: {totpSetup.current_code_preview}</div>
                <div className="flex gap-2">
                  <Input placeholder="6-digit code" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} />
                  <Button size="sm" onClick={async () => { await apiFetch('/api/auth/2fa/enable', { method: 'POST', body: JSON.stringify({ code: totpCode }) }); toast('2FA enabled!'); setTotpSetup(null); refreshMe(); }}>Verify</Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="secondary" onClick={async () => { const res = await apiFetch('/api/auth/2fa/setup', { method: 'POST' }); setTotpSetup(res); }}>Set Up 2FA</Button>
            )}
          </GlassCard>
        </div>
      </div>

      <GlassCard className="p-5">
        <h2 className="text-sm font-semibold text-white mb-3 flex items-center gap-2"><Monitor className="w-4 h-4 text-cyan-400" /> Active Sessions</h2>
        <div className="space-y-2">
          {sessions.map((s) => (
            <div key={s.id} className="p-3 rounded-xl bg-white/4 border border-white/6 flex items-center justify-between text-xs">
              <div>
                <span className="font-semibold text-white">{s.device_label}</span>
                {s.is_current && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">Current</span>}
                <div className="text-slate-500 mt-0.5">{s.ip_address || 'Local'} · Last active {formatRelative(s.last_used_at)}</div>
              </div>
              {!s.is_current && !s.revoked_at && (
                <Button size="sm" variant="secondary" onClick={async () => { await apiFetch(`/api/auth/sessions/${s.id}`, { method: 'DELETE' }); toast('Session revoked.'); load(); }}>Revoke</Button>
              )}
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
