import { useEffect, useState } from 'react';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { apiFetch, formatRelative } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, EmptyState, GlassCard, PageHeader } from '../components/ui';

export function NotificationsPage() {
  const { toast, refreshMe } = useAuth();
  const [items, setItems] = useState<any[]>([]);

  const load = async () => {
    const d = await apiFetch('/api/notifications');
    setItems(d.notifications || []);
  };

  useEffect(() => {
    load();
  }, []);

  const markAllRead = async () => {
    await apiFetch('/api/notifications/mark-all-read', { method: 'POST' });
    toast('All notifications marked read.');
    await load();
    refreshMe();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="System, license, script, security, Discord, and billing alerts."
        actions={
          <Button variant="secondary" size="sm" onClick={markAllRead}>
            <CheckCheck className="w-4 h-4" /> Mark All Read
          </Button>
        }
      />

      <GlassCard className="divide-y divide-white/6">
        {items.length === 0 ? (
          <EmptyState icon={Bell} title="You're all caught up" description="No notifications to display right now." />
        ) : (
          items.map((n) => (
            <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${!n.is_read ? 'bg-indigo-500/6' : ''}`}>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {!n.is_read && <span className="w-2 h-2 rounded-full bg-indigo-500" />}
                  <span className="text-sm font-semibold text-white">{n.title}</span>
                  <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-white/8 text-slate-400">{n.type}</span>
                </div>
                <p className="text-xs text-slate-400">{n.message}</p>
                <div className="text-[11px] text-slate-500">{formatRelative(n.created_at)}</div>
              </div>
              <div className="flex gap-1.5">
                {!n.is_read && (
                  <Button size="sm" variant="secondary" onClick={async () => { await apiFetch(`/api/notifications/${n.id}/read`, { method: 'PATCH' }); load(); refreshMe(); }}>
                    Read
                  </Button>
                )}
                <button
                  onClick={async () => { await apiFetch(`/api/notifications/${n.id}`, { method: 'DELETE' }); load(); refreshMe(); }}
                  className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </GlassCard>
    </div>
  );
}
