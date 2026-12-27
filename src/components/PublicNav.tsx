import { Shield, Menu, X } from 'lucide-react';
import { useState } from 'react';
import type { AppRoute } from '../types';
import { Button } from './ui';
import { useAuth } from '../context/AuthContext';

export function PublicNav({
  route,
  navigate,
}: {
  route: AppRoute;
  navigate: (r: AppRoute) => void;
}) {
  const { account } = useAuth();
  const [open, setOpen] = useState(false);

  const links: Array<{ label: string; route: AppRoute }> = [
    { label: 'Home', route: '/' },
    { label: 'Features', route: '/' },
    { label: 'Documentation', route: '/docs' },
    { label: 'API', route: '/api-docs' },
    { label: 'Pricing', route: '/pricing' },
    { label: 'Status', route: '/status' },
    { label: 'Redeem', route: '/redeem' },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-white/8 bg-[#05060a]/75 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-2.5 cursor-pointer group"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/30 group-hover:scale-105 transition">
            <Shield className="w-5 h-5 text-white" />
          </div>
          <span className="text-lg font-bold tracking-tight text-white">
            Key<span className="text-indigo-400">ward</span>
          </span>
        </button>

        <nav className="hidden md:flex items-center gap-1">
          {links.map((l) => (
            <button
              key={l.label}
              onClick={() => navigate(l.route)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition cursor-pointer ${
                route === l.route && l.label !== 'Features'
                  ? 'text-white bg-white/8'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              {l.label}
            </button>
          ))}
        </nav>

        <div className="hidden md:flex items-center gap-2.5">
          {account ? (
            <Button onClick={() => navigate('/dashboard')} size="sm">
              Open Dashboard
            </Button>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => navigate('/login')}>
                Login
              </Button>
              <Button size="sm" onClick={() => navigate('/register')}>
                Get Started
              </Button>
            </>
          )}
        </div>

        <button
          className="md:hidden p-2 rounded-lg text-slate-300 hover:bg-white/10"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {open && (
        <div className="md:hidden border-t border-white/8 bg-[#070912]/95 px-4 py-3 space-y-1">
          {links.map((l) => (
            <button
              key={l.label}
              onClick={() => {
                navigate(l.route);
                setOpen(false);
              }}
              className="block w-full text-left px-3 py-2 rounded-lg text-sm text-slate-300 hover:bg-white/8"
            >
              {l.label}
            </button>
          ))}
          <div className="pt-2 flex gap-2 border-t border-white/8 mt-2">
            {account ? (
              <Button className="w-full" size="sm" onClick={() => navigate('/dashboard')}>
                Dashboard
              </Button>
            ) : (
              <>
                <Button variant="secondary" className="flex-1" size="sm" onClick={() => navigate('/login')}>
                  Login
                </Button>
                <Button className="flex-1" size="sm" onClick={() => navigate('/register')}>
                  Get Started
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
