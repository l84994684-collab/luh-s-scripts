import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  CreditCard,
  FileCode2,
  FolderKanban,
  Gift,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MonitorSmartphone,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  User,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import type { AppRoute } from '../types';
import { useAuth } from '../context/AuthContext';

interface NavGroup {
  label: string;
  items: Array<{ label: string; route: AppRoute; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ label: 'Dashboard', route: '/dashboard', icon: LayoutDashboard }],
  },
  {
    label: 'Management',
    items: [
      { label: 'Projects', route: '/projects', icon: FolderKanban },
      { label: 'Scripts', route: '/scripts', icon: FileCode2 },
      { label: 'Users', route: '/users', icon: Users },
      { label: 'Licenses', route: '/licenses', icon: KeyRound },
      { label: 'Devices', route: '/devices', icon: MonitorSmartphone },
    ],
  },
  {
    label: 'Integrations',
    items: [
      { label: 'Discord', route: '/discord', icon: Bot },
      { label: 'API', route: '/api', icon: Terminal },
      { label: 'Webhooks', route: '/webhooks', icon: Webhook },
    ],
  },
  {
    label: 'Tools',
    items: [
      { label: 'Monetization', route: '/monetization', icon: Gift },
      { label: 'Source Locker', route: '/locker', icon: Lock },
      { label: 'Analytics', route: '/analytics', icon: BarChart3 },
      { label: 'Security', route: '/security', icon: ShieldAlert },
    ],
  },
  {
    label: 'Account',
    items: [
      { label: 'Notifications', route: '/notifications', icon: Bell },
      { label: 'Billing', route: '/billing', icon: CreditCard },
      { label: 'Profile', route: '/profile', icon: User },
      { label: 'Settings', route: '/settings', icon: Settings },
    ],
  },
];

export function AppLayout({
  route,
  navigate,
  children,
}: {
  route: AppRoute;
  navigate: (r: AppRoute) => void;
  children: React.ReactNode;
}) {
  const { account, plan, unreadNotifications, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');

  const allItems = [
    ...NAV_GROUPS.flatMap((g) => g.items),
    ...(account?.role === 'admin' ? [{ label: 'Admin Console', route: '/admin' as AppRoute, icon: ShieldCheck }] : []),
    { label: 'Public Site', route: '/' as AppRoute, icon: Activity },
  ];
  const filteredCmd = allItems.filter((i) => i.label.toLowerCase().includes(cmdQuery.toLowerCase()));

  const renderSidebar = () => (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/7">
        <button onClick={() => navigate('/dashboard')} className="flex items-center gap-2.5 cursor-pointer">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/25">
            <Shield className="w-4 h-4 text-white" />
          </div>
          <span className="text-base font-bold text-white tracking-tight">
            Key<span className="text-indigo-400">ward</span>
          </span>
        </button>
        <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-slate-400 hover:text-white">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = route === item.route;
                return (
                  <button
                    key={item.route}
                    onClick={() => {
                      navigate(item.route);
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
                      active
                        ? 'bg-indigo-600/20 text-indigo-200 border border-indigo-500/30 shadow-inner'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 ${active ? 'text-indigo-400' : 'text-slate-500'}`} />
                      {item.label}
                    </span>
                    {item.route === '/notifications' && unreadNotifications > 0 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-indigo-500 text-white">
                        {unreadNotifications}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {account?.role === 'admin' && (
          <div>
            <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-pink-400/80">
              Platform Owner
            </div>
            <button
              onClick={() => {
                navigate('/admin');
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
                route === '/admin'
                  ? 'bg-pink-500/20 text-pink-200 border border-pink-500/30'
                  : 'text-pink-300/80 hover:text-pink-100 hover:bg-pink-500/10 border border-transparent'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              Admin Console
            </button>
          </div>
        )}
      </div>

      <div className="p-3 border-t border-white/7 space-y-2">
        <div className="px-3 py-2 rounded-xl bg-white/4 border border-white/6 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
              style={{ backgroundColor: account?.avatar_color || '#6366f1' }}
            >
              {account?.username?.slice(0, 2).toUpperCase() || 'KW'}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">{account?.username}</div>
              <div className="text-[11px] text-indigo-300 truncate">{plan?.name || 'Basic'} Plan</div>
            </div>
          </div>
          <button
            onClick={async () => {
              await logout();
              navigate('/');
            }}
            title="Sign out"
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 glass-sidebar sticky top-0 h-screen">
        {renderSidebar()}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 glass-sidebar h-full">{renderSidebar()}</div>
          <div className="flex-1 bg-black/60 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 border-b border-white/7 bg-[#060810]/70 backdrop-blur-xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 max-w-md">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:bg-white/10"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              onClick={() => setCmdOpen(true)}
              className="w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/8 border border-white/8 text-xs text-slate-400 transition cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Search className="w-3.5 h-3.5" />
                Jump to module or action...
              </span>
              <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-white/8 text-[10px] font-mono">⌘K</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/')}
              className="hidden sm:inline-flex px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-white hover:bg-white/6 transition cursor-pointer"
            >
              Public Site
            </button>
            <button
              onClick={() => navigate('/notifications')}
              className="relative p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/8 transition cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-indigo-500 ring-2 ring-[#060810]" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>

      {/* Command Palette */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-start justify-center pt-24 p-4"
          onClick={() => setCmdOpen(false)}
        >
          <div
            className="glass-panel w-full max-w-lg rounded-2xl border border-white/15 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-white/8">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                autoFocus
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Navigate to any module..."
                className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button onClick={() => setCmdOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-2">
              {filteredCmd.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.route}
                    onClick={() => {
                      navigate(item.route);
                      setCmdOpen(false);
                      setCmdQuery('');
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-slate-200 hover:bg-indigo-600/20 hover:text-white transition cursor-pointer"
                  >
                    <Icon className="w-4 h-4 text-indigo-400" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
