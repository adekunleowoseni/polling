export type Admin = {
  id: string;
  name: string;
  email: string;
  role: string;
  state?: string | null;
  org_id?: string | null;
  org_name?: string | null;
  org_role?: string | null;
  allowed_tabs?: string[];
  impersonating?: boolean;
  created_at: string;
};

/** Keep in sync with backend `admin_bootstrap` tab tuples. */
export const STATE_ADMIN_NAV_TABS = [
  "overview",
  "members",
  "donors",
  "referrals",
  "my-space",
  "live-monitor",
  "feeds",
  "snaps",
  "recordings",
  "agents",
  "field-agents",
  "deploy-units",
  "deploy-pu-agents",
  "deploy-ward-officers",
  "deploy-senatorial",
  "deploy-collation",
  "hierarchy",
  "sms-analytics",
  "send-sms",
  "votes",
  "disbursements",
  "budget",
  "packages",
  "inbox",
  "audit",
  "parties",
  "elective-offices",
  "org-users",
  "mobile-device-log",
  "telecom",
] as const;

export const SUPER_ADMIN_NAV_TABS = [
  ...STATE_ADMIN_NAV_TABS,
  "budget",
  "payment-gateways",
  "integrations",
  "data",
  "airtime",
  "organizations",
  "mobile-device-log",
  "telecom",
] as const;

export const ORG_ADMIN_NAV_TABS = [
  "overview",
  "members",
  "donors",
  "referrals",
  "my-space",
  "feeds",
  "snaps",
  "recordings",
  "agents",
  "field-agents",
  "deploy-units",
  "deploy-pu-agents",
  "deploy-ward-officers",
  "deploy-senatorial",
  "deploy-collation",
  "hierarchy",
  "sms-analytics",
  "send-sms",
  "votes",
  "disbursements",
  "budget",
  "packages",
  "inbox",
  "audit",
  "mobile-device-log",
  "parties",
  "elective-offices",
  "org-users",
  "telecom",
] as const;

export const ORG_OPERATOR_NAV_TABS = [
  "overview",
  "members",
  "donors",
  "feeds",
  "snaps",
  "recordings",
  "agents",
  "field-agents",
  "deploy-units",
  "deploy-pu-agents",
  "deploy-ward-officers",
  "deploy-senatorial",
  "deploy-collation",
  "hierarchy",
  "votes",
  "inbox",
  "audit",
] as const;

export type AdminOverview = {
  live_feeds: number;
  registered_units: number;
  total_people_on_site: number;
  feed_snapshots: number;
  agents: number;
  form_registrations: number;
  total_votes: number;
  units_with_results: number;
  directory_voters?: number;
  org_id?: string | null;
  org_name?: string | null;
  updated_at: string;
};

const TOKEN_KEY = "lado_admin_token";
const ADMIN_KEY = "lado_admin";
/**
 * "Signed in" marker the server can see (the token itself stays in localStorage), so the
 * admin-auth route middleware can redirect to /admin/login before an admin page renders.
 * It is not a credential: every admin API call still needs the token.
 */
export const ADMIN_SESSION_COOKIE = "lado_admin_session";

export function useAdminAuth() {
  const config = useRuntimeConfig();
  const apiBase = config.public.apiBase;

  const token = useState<string | null>("adminToken", () => null);
  const admin = useState<Admin | null>("admin", () => null);
  const ready = ref(false);
  const sessionCookie = useCookie<string | null>(ADMIN_SESSION_COOKIE, {
    path: "/",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
    secure: !import.meta.dev,
  });

  function persist(session: { api_token: string; admin: Admin }) {
    token.value = session.api_token;
    admin.value = session.admin;
    sessionCookie.value = "1";
    if (import.meta.client) {
      localStorage.setItem(TOKEN_KEY, session.api_token);
      localStorage.setItem(ADMIN_KEY, JSON.stringify(session.admin));
    }
  }

  function clear() {
    token.value = null;
    admin.value = null;
    sessionCookie.value = null;
    if (import.meta.client) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(ADMIN_KEY);
    }
  }

  function loadFromStorage() {
    if (!import.meta.client) return;
    const storedToken = localStorage.getItem(TOKEN_KEY);
    const storedAdmin = localStorage.getItem(ADMIN_KEY);
    if (storedToken) {
      token.value = storedToken;
      // Sessions from before the cookie existed get it now, so the server stops redirecting them.
      if (!sessionCookie.value) sessionCookie.value = "1";
    }
    if (storedAdmin) {
      try {
        admin.value = JSON.parse(storedAdmin) as Admin;
      } catch {
        clear();
      }
    }
    ready.value = true;
  }

  function authHeaders(): Record<string, string> {
    if (!token.value) return {};
    return { "X-Admin-Token": token.value };
  }

  async function login(email: string, password: string) {
    const session = await $fetch<{ api_token: string; admin: Admin }>(`${apiBase}/admin/login`, {
      method: "POST",
      body: { email, password },
    });
    persist(session);
    return session;
  }

  async function refreshMe() {
    if (!token.value) return null;
    try {
      const me = await $fetch<Admin>(`${apiBase}/admin/me`, {
        headers: authHeaders(),
      });
      admin.value = me;
      if (import.meta.client) {
        localStorage.setItem(ADMIN_KEY, JSON.stringify(me));
      }
      return me;
    } catch {
      return null;
    }
  }

  function canAccessTab(tabId: string) {
    if (!admin.value) return false;
    // Prefer server-provided allow-list (covers impersonation + custom roles)
    if (admin.value.allowed_tabs?.length) {
      return admin.value.allowed_tabs.includes(tabId);
    }
    const role = admin.value.role || "super_admin";
    const fullOrgAdmin =
      role === "org_owner" ||
      role === "org_admin" ||
      role === "director_general" ||
      role === "campaign_manager";
    if (fullOrgAdmin) {
      return (ORG_ADMIN_NAV_TABS as readonly string[]).includes(tabId);
    }
    if (role === "org_operator") {
      return (ORG_OPERATOR_NAV_TABS as readonly string[]).includes(tabId);
    }
    const roleTabs =
      role === "state_admin"
        ? (STATE_ADMIN_NAV_TABS as readonly string[])
        : (SUPER_ADMIN_NAV_TABS as readonly string[]);
    return roleTabs.includes(tabId);
  }

  function requireAdmin(next = "/admin/dashboard") {
    if (!ready.value) loadFromStorage();
    if (!token.value) {
      navigateTo({ path: "/admin/login", query: { next } });
      return false;
    }
    return true;
  }

  onMounted(() => {
    loadFromStorage();
  });

  return {
    token,
    admin,
    ready,
    authHeaders,
    login,
    persistSession: persist,
    refreshMe,
    canAccessTab,
    clear,
    requireAdmin,
    isLoggedIn: computed(() => !!token.value),
    isSuperAdmin: computed(() => (admin.value?.role || "super_admin") === "super_admin"),
    isImpersonating: computed(() => !!admin.value?.impersonating),
    /** Organization owners/admins/DG/campaign managers (and a super admin inside an organization). */
    isOrgManager: computed(() => {
      const role = admin.value?.role || "super_admin";
      if (role === "super_admin") return !!admin.value?.impersonating;
      if (role === "state_admin") return !!admin.value?.org_id;
      return ["org_owner", "org_admin", "director_general", "campaign_manager"].includes(role);
    }),
    apiBase,
  };
}
