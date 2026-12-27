import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import type { AppRoute } from './types';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppLayout } from './components/Layout';
import { PublicHome } from './pages/PublicHome';
import { PublicDocs, PublicPricing, PublicRedeem, PublicStatus } from './pages/PublicPages';
import { AuthPage } from './pages/AuthPage';
import { Dashboard } from './pages/Dashboard';
import { ProjectsPage } from './pages/Projects';
import { ScriptsPage } from './pages/Scripts';
import { LicensesPage } from './pages/Licenses';
import { DevicesPage } from './pages/Devices';
import { DiscordPage } from './pages/DiscordPage';
import { ApiPage } from './pages/ApiPage';
import { WebhooksPage } from './pages/WebhooksPage';
import { MonetizationPage } from './pages/Monetization';
import { SourceLockerPage } from './pages/SourceLocker';
import { AnalyticsPage } from './pages/Analytics';
import { SecurityCenterPage } from './pages/SecurityCenter';
import { NotificationsPage } from './pages/Notifications';
import { BillingPage } from './pages/Billing';
import { ProfileSettingsPage } from './pages/ProfileSettings';
import { AdminPage } from './pages/AdminPage';

const PUBLIC_ROUTES = new Set<AppRoute>(['/', '/pricing', '/docs', '/api-docs', '/status', '/redeem', '/login', '/register']);

function AppRouter() {
  const { account, loading } = useAuth();
  const [route, setRoute] = useState<AppRoute>(() => {
    const p = window.location.pathname as AppRoute;
    return p || '/';
  });

  const navigate = (next: AppRoute) => {
    if (window.location.pathname !== next) {
      window.history.pushState({}, '', next);
    }
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  useEffect(() => {
    const onPop = () => setRoute((window.location.pathname as AppRoute) || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  if (route === '/') return <PublicHome navigate={navigate} />;
  if (route === '/pricing') return <PublicPricing navigate={navigate} />;
  if (route === '/docs') return <PublicDocs navigate={navigate} />;
  if (route === '/api-docs') return <PublicDocs navigate={navigate} isApi />;
  if (route === '/status') return <PublicStatus navigate={navigate} />;
  if (route === '/redeem') return <PublicRedeem navigate={navigate} />;
  if (route === '/login') return <AuthPage mode="login" navigate={navigate} />;
  if (route === '/register') return <AuthPage mode="register" navigate={navigate} />;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-400 text-sm">
        Loading Keyward workspace...
      </div>
    );
  }

  if (!account && !PUBLIC_ROUTES.has(route)) {
    return <AuthPage mode="login" navigate={navigate} />;
  }

  const renderPage = () => {
    switch (route) {
      case '/dashboard':
        return <Dashboard navigate={navigate} />;
      case '/projects':
        return <ProjectsPage />;
      case '/scripts':
        return <ScriptsPage />;
      case '/users':
        return <LicensesPage title="Users" />;
      case '/licenses':
        return <LicensesPage title="Licenses" />;
      case '/devices':
        return <DevicesPage />;
      case '/discord':
        return <DiscordPage />;
      case '/api':
        return <ApiPage />;
      case '/webhooks':
        return <WebhooksPage />;
      case '/monetization':
        return <MonetizationPage />;
      case '/locker':
        return <SourceLockerPage />;
      case '/analytics':
        return <AnalyticsPage />;
      case '/security':
        return <SecurityCenterPage />;
      case '/notifications':
        return <NotificationsPage />;
      case '/billing':
        return <BillingPage />;
      case '/profile':
        return <ProfileSettingsPage title="Profile" />;
      case '/settings':
        return <ProfileSettingsPage title="Settings" />;
      case '/admin':
        return <AdminPage />;
      default:
        return <Dashboard navigate={navigate} />;
    }
  };

  return (
    <AppLayout route={route} navigate={navigate}>
      {renderPage()}
    </AppLayout>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  </React.StrictMode>
);
