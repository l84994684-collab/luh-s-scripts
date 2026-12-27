export interface Account {
  id: string;
  email: string;
  username: string;
  role: 'developer' | 'admin';
  status: string;
  email_verified: number;
  two_factor_enabled: number;
  avatar_color: string;
  bio: string;
  discord_id: string | null;
}

export interface Plan {
  id: string;
  slug: string;
  name: string;
  description: string;
  price_monthly_cents: number;
  price_yearly_cents: number;
  max_projects: number;
  max_scripts_per_project: number;
  max_active_licenses: number;
  max_api_requests_monthly: number;
  max_webhooks: number;
  allow_monetization: boolean | number;
  allow_advanced_analytics: boolean | number;
  allow_source_locker: boolean | number;
  allow_custom_branding: boolean | number;
  features: string[];
}

export interface Usage {
  projects: number;
  scripts: number;
  activeLicenses: number;
  webhooks: number;
  apiRequestsMonthly: number;
}

export type AppRoute =
  | '/'
  | '/pricing'
  | '/docs'
  | '/api-docs'
  | '/status'
  | '/redeem'
  | '/login'
  | '/register'
  | '/dashboard'
  | '/projects'
  | '/scripts'
  | '/users'
  | '/licenses'
  | '/devices'
  | '/discord'
  | '/api'
  | '/webhooks'
  | '/monetization'
  | '/locker'
  | '/analytics'
  | '/security'
  | '/notifications'
  | '/billing'
  | '/profile'
  | '/settings'
  | '/admin';
