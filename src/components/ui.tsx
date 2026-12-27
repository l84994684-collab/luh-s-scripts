import React from 'react';
import { Loader2, X, AlertTriangle } from 'lucide-react';

export function GlassCard({
  children,
  className = '',
  hover = false,
}: {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
}) {
  return (
    <div className={`glass-panel rounded-2xl ${hover ? 'glass-panel-hover' : ''} ${className}`}>
      {children}
    </div>
  );
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  disabled,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}) {
  const variants = {
    primary:
      'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/25 border border-indigo-400/25',
    secondary:
      'bg-white/6 hover:bg-white/10 text-slate-100 border border-white/10 hover:border-white/20',
    danger:
      'bg-rose-600/90 hover:bg-rose-500 text-white border border-rose-400/25 shadow-lg shadow-rose-900/30',
    success:
      'bg-emerald-600/90 hover:bg-emerald-500 text-white border border-emerald-400/25',
    ghost: 'bg-transparent hover:bg-white/6 text-slate-300 hover:text-white border border-transparent',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs rounded-lg gap-1.5',
    md: 'px-4 py-2 text-sm rounded-xl gap-2',
    lg: 'px-6 py-3 text-sm rounded-xl gap-2.5 font-semibold',
  };
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Input({
  label,
  error,
  className = '',
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string }) {
  return (
    <div className="space-y-1.5">
      {label && <label className="block text-xs font-medium text-slate-300">{label}</label>}
      <input
        className={`glass-input w-full rounded-xl px-3.5 py-2.5 text-sm placeholder:text-slate-500 ${className}`}
        {...props}
      />
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}

export function Textarea({
  label,
  className = '',
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }) {
  return (
    <div className="space-y-1.5">
      {label && <label className="block text-xs font-medium text-slate-300">{label}</label>}
      <textarea
        className={`glass-input w-full rounded-xl px-3.5 py-2.5 text-sm placeholder:text-slate-500 ${className}`}
        {...props}
      />
    </div>
  );
}

export function Select({
  label,
  children,
  className = '',
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  return (
    <div className="space-y-1.5">
      {label && <label className="block text-xs font-medium text-slate-300">{label}</label>}
      <select
        className={`glass-input w-full rounded-xl px-3.5 py-2.5 text-sm bg-[#0c0e18] ${className}`}
        {...props}
      >
        {children}
      </select>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = (status || '').toLowerCase();
  const map: Record<string, string> = {
    active: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    operational: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    delivered: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    paid: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    completed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    enforced: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    approved: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    connected: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    unclaimed: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    in_progress: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    info: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    reset: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    paused: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    warning: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    expired: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    banned: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    revoked: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
    failed: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    critical: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
    disabled: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
    archived: 'bg-slate-500/20 text-slate-400 border-slate-500/30',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
        map[s] || 'bg-slate-500/15 text-slate-300 border-slate-500/25'
      }`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {s.replace(/_/g, ' ') || 'unknown'}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md">
      <div
        className={`glass-panel w-full ${maxWidth} rounded-2xl border border-white/12 shadow-2xl max-h-[90vh] flex flex-col`}
      >
        <div className="flex items-start justify-between px-6 py-4 border-b border-white/8">
          <div>
            <h3 className="text-base font-semibold text-white">{title}</h3>
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  loading?: boolean;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <div className="flex items-start gap-3 mb-5">
        <div className="p-2 rounded-xl bg-rose-500/15 text-rose-400 shrink-0">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <p className="text-sm text-slate-300 leading-relaxed">{message}</p>
      </div>
      <div className="flex justify-end gap-2.5">
        <Button variant="secondary" onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>
        {description && <p className="text-sm text-slate-400 mt-1">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-14 px-6 text-center">
      <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-4">
        <Icon className="w-6 h-6" />
      </div>
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="text-sm text-slate-400 mt-1 max-w-sm">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-white/6 ${className}`} />;
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex items-start justify-between gap-4 w-full text-left p-3 rounded-xl bg-white/3 hover:bg-white/6 border border-white/6 transition cursor-pointer"
    >
      <div>
        <div className="text-sm font-medium text-slate-100">{label}</div>
        {description && <div className="text-xs text-slate-400 mt-0.5">{description}</div>}
      </div>
      <div
        className={`relative shrink-0 w-10 h-5 rounded-full transition-colors ${
          checked ? 'bg-indigo-600' : 'bg-slate-700'
        }`}
      >
        <div
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </div>
    </button>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  accent = 'indigo',
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: 'indigo' | 'emerald' | 'rose' | 'amber' | 'cyan';
}) {
  const colors = {
    indigo: 'text-indigo-400 bg-indigo-500/12 border-indigo-500/20',
    emerald: 'text-emerald-400 bg-emerald-500/12 border-emerald-500/20',
    rose: 'text-rose-400 bg-rose-500/12 border-rose-500/20',
    amber: 'text-amber-400 bg-amber-500/12 border-amber-500/20',
    cyan: 'text-cyan-400 bg-cyan-500/12 border-cyan-500/20',
  };
  return (
    <GlassCard className="p-5" hover>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">{label}</p>
          <p className="text-2xl font-bold text-white mt-1.5 tabular-nums">{value}</p>
          {sub && <p className="text-xs text-slate-400 mt-1">{sub}</p>}
        </div>
        <div className={`p-2.5 rounded-xl border ${colors[accent]}`}>
          <Icon className="w-5 h-5" />
        </div>
      </div>
    </GlassCard>
  );
}
