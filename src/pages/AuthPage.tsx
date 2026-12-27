import { useState } from 'react';
import { Shield } from 'lucide-react';
import type { AppRoute } from '../types';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, GlassCard, Input } from '../components/ui';

export function AuthPage({
  mode,
  navigate,
}: {
  mode: 'login' | 'register';
  navigate: (r: AppRoute) => void;
}) {
  const { setSession, toast } = useAuth();
  const [view, setView] = useState<'login' | 'register' | 'forgot'>(mode);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [totp, setTotp] = useState('');
  const [needs2fa, setNeeds2fa] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (view === 'login') {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password, totp_code: totp }),
        });
        if (res.requires_2fa) {
          setNeeds2fa(true);
          toast('Enter your 6-digit 2FA code.', 'info');
          return;
        }
        setSession(res.token, res.account);
        toast(`Welcome back, ${res.account.username}!`);
        navigate('/dashboard');
      } else if (view === 'register') {
        const res = await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, username, password, invitation_code: invite }),
        });
        setSession(res.token, res.account);
        toast('Account created! Welcome to Keyward.');
        navigate('/dashboard');
      } else {
        const res = await apiFetch('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        toast(res.message, 'info');
        setView('login');
      }
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (em: string, pw: string) => {
    setView('login');
    setEmail(em);
    setPassword(pw);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-2.5 mx-auto mb-8 cursor-pointer"
        >
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/30">
            <Shield className="w-5 h-5 text-white" />
          </div>
          <span className="text-xl font-bold text-white">
            Key<span className="text-indigo-400">ward</span>
          </span>
        </button>

        <GlassCard className="p-7">
          <h1 className="text-xl font-bold text-white">
            {view === 'login' ? 'Sign in to Keyward' : view === 'register' ? 'Create Developer Account' : 'Recover Password'}
          </h1>
          <p className="text-xs text-slate-400 mt-1 mb-6">
            {view === 'login'
              ? 'Access your projects, licenses, scripts, and API keys.'
              : view === 'register'
                ? 'Launch your script licensing workspace in seconds.'
                : 'Enter your email address to generate a recovery token.'}
          </p>

          <form onSubmit={submit} className="space-y-4">
            <Input
              label={view === 'login' ? 'Email or Username' : 'Email'}
              type={view === 'login' ? 'text' : 'email'}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="developer@studio.dev"
            />
            {view === 'register' && (
              <Input
                label="Username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="my_studio"
              />
            )}
            {view !== 'forgot' && (
              <Input
                label="Password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            )}
            {view === 'register' && (
              <Input
                label="Invitation Code (if required)"
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                placeholder="INV-XXXX-XXXX-XXXX"
              />
            )}
            {needs2fa && view === 'login' && (
              <Input
                label="2FA Verification Code"
                required
                value={totp}
                onChange={(e) => setTotp(e.target.value)}
                placeholder="123456"
              />
            )}
            <Button type="submit" className="w-full" loading={loading}>
              {view === 'login' ? 'Sign In' : view === 'register' ? 'Create Account' : 'Send Reset Token'}
            </Button>
          </form>

          <div className="mt-5 flex items-center justify-between text-xs text-slate-400">
            {view === 'login' ? (
              <>
                <button onClick={() => setView('forgot')} className="hover:text-indigo-300 cursor-pointer">
                  Forgot password?
                </button>
                <button onClick={() => setView('register')} className="hover:text-indigo-300 cursor-pointer">
                  Create account
                </button>
              </>
            ) : (
              <button onClick={() => setView('login')} className="hover:text-indigo-300 cursor-pointer">
                Back to login
              </button>
            )}
          </div>

          {view === 'login' && (
            <div className="mt-6 pt-5 border-t border-white/8 space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Demo Credentials</div>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" size="sm" type="button" onClick={() => quickFill('demo@keyward.dev', 'Demo1234!')}>
                  Developer Demo
                </Button>
                <Button variant="secondary" size="sm" type="button" onClick={() => quickFill('admin@keyward.dev', 'Admin1234!')}>
                  Owner Admin
                </Button>
              </div>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
