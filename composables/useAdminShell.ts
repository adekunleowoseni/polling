export type AdminNavItem = {
  id: string;
  label: string;
  icon: string;
  /** A page of its own instead of a dashboard tab. */
  to?: string;
};

export type AdminNavGroup = {
  id: string;
  label: string;
  items: readonly AdminNavItem[];
};

export const ADMIN_NAV_GROUPS = [
  {
    id: "command",
    label: "Command Center",
    items: [
      { id: "overview", label: "Overview", icon: "space_dashboard" },
      { id: "live-monitor", label: "Live Monitor", icon: "videocam" },
      { id: "feeds", label: "Live Operations & Maps", icon: "map" },
      { id: "snaps", label: "Pictures", icon: "photo_library" },
    ],
  },
  {
    id: "crm",
    label: "Supporter CRM",
    items: [
      { id: "agents", label: "Voter Directory", icon: "groups" },
      { id: "field-agents", label: "Agents", icon: "badge" },
      { id: "send-sms", label: "Send SMS", icon: "sms", to: "/admin/sms-area" },
      { id: "sms-analytics", label: "SMS Delivery Analytics", icon: "cell_tower" },
      { id: "inbox", label: "In-App Messages", icon: "forum" },
    ],
  },
  {
    id: "people",
    label: "Members & Donors",
    items: [
      { id: "members", label: "Members", icon: "card_membership" },
      { id: "donors", label: "Donors", icon: "savings" },
      { id: "referrals", label: "Referrals & Incentives", icon: "share", to: "/admin/referral-program" },
      { id: "my-space", label: "My Space", icon: "diversity_3" },
    ],
  },
  {
    id: "deployment",
    label: "Election Deployment",
    items: [
      { id: "deploy-units", label: "Polling Units", icon: "where_to_vote" },
      { id: "deploy-pu-agents", label: "Polling Unit Agents", icon: "person_pin_circle" },
      { id: "deploy-ward-officers", label: "Ward Collation Officers", icon: "holiday_village" },
      { id: "deploy-senatorial", label: "Senatorial Collation Officers", icon: "account_tree" },
      { id: "deploy-collation", label: "Collation Centres", icon: "fact_check" },
    ],
  },
  {
    id: "field",
    label: "Field Operations",
    items: [
      { id: "recordings", label: "Field Canvassing", icon: "how_to_reg" },
      { id: "hierarchy", label: "Team Hierarchy", icon: "account_tree" },
      { id: "votes", label: "Vote Results", icon: "how_to_vote" },
      { id: "parties", label: "Parties & Candidates", icon: "flag" },
      { id: "elective-offices", label: "Elective Offices", icon: "account_balance" },
    ],
  },
  {
    id: "fundraising",
    label: "Fundraising",
    items: [
      { id: "disbursements", label: "Fundraising", icon: "volunteer_activism" },
      { id: "budget", label: "Budget", icon: "account_balance" },
      { id: "packages", label: "Package Distribution", icon: "inventory_2" },
    ],
  },
  {
    id: "system",
    label: "System",
    items: [
      { id: "audit", label: "Telemetry & Security", icon: "verified_user" },
      { id: "mobile-device-log", label: "Mobile Device Log", icon: "phonelink_setup" },
      { id: "organizations", label: "Organizations (SaaS)", icon: "apartment" },
      { id: "org-users", label: "Org Users & Roles", icon: "manage_accounts" },
      { id: "payment-gateways", label: "Payment Gateways", icon: "payments" },
      { id: "integrations", label: "Integrations", icon: "vpn_key" },
      { id: "telecom", label: "Airtime & Data packs", icon: "contactless" },
      { id: "data", label: "Data Plans", icon: "sim_card" },
      { id: "airtime", label: "Airtime", icon: "phone_iphone" },
    ],
  },
] as const satisfies readonly AdminNavGroup[];

export const ADMIN_NAV = ADMIN_NAV_GROUPS.flatMap((group) => [...group.items]);

export type AdminTabId = (typeof ADMIN_NAV)[number]["id"];

export function useAdminShell() {
  const activeTab = useState<AdminTabId>("adminActiveTab", () => "overview");
  const searchQuery = useState("adminSearchQuery", () => "");
  const sidebarOpen = useState("adminSidebarOpen", () => false);
  const openNavGroups = useState<string[]>("adminOpenNavGroups", () => [
    "command",
    "crm",
    "people",
    "deployment",
    "field",
    "fundraising",
    "system",
  ]);
  const smsAnalyticsDispatchId = useState<string | null>("adminSmsAnalyticsDispatchId", () => null);
  // Captured during setup: composables can't be resolved later inside click handlers.
  const route = useRoute();

  function setTab(id: AdminTabId) {
    const page = (ADMIN_NAV as readonly AdminNavItem[]).find((item) => item.id === id)?.to;
    if (page) {
      sidebarOpen.value = false;
      void navigateTo(page);
      return;
    }
    activeTab.value = id;
    sidebarOpen.value = false;
    // Tabs live on the dashboard; from a standalone admin page (e.g. an agent page) go back to it.
    if (route.path !== "/admin/dashboard") void navigateTo("/admin/dashboard");
    const group = ADMIN_NAV_GROUPS.find((g) => g.items.some((item) => item.id === id));
    if (group && !openNavGroups.value.includes(group.id)) {
      openNavGroups.value = [...openNavGroups.value, group.id];
    }
  }

  function toggleNavGroup(groupId: string) {
    if (openNavGroups.value.includes(groupId)) {
      openNavGroups.value = openNavGroups.value.filter((id) => id !== groupId);
    } else {
      openNavGroups.value = [...openNavGroups.value, groupId];
    }
  }

  function openSmsAnalytics(dispatchId?: string | null) {
    if (dispatchId) smsAnalyticsDispatchId.value = dispatchId;
    setTab("sms-analytics");
  }

  return {
    activeTab,
    searchQuery,
    sidebarOpen,
    openNavGroups,
    smsAnalyticsDispatchId,
    setTab,
    toggleNavGroup,
    openSmsAnalytics,
  };
}
