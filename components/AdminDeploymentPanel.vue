<script setup lang="ts">
/**
 * Deployment pages as cards grouped Senatorial District → LGA → Ward → Polling Unit: polling units
 * (with their agents), polling unit agents, Ward Collation Officers, Senatorial Collation Officers,
 * and every agent (the Agents page). Each level shows counts; the last shows the units or people.
 */
type Kind = "units" | "polling_unit" | "ward" | "senatorial" | "all";

type AgentRow = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  gender: string | null;
  lga: string | null;
  ward: string | null;
  senatorial_district: string | null;
  polling_unit_code: string | null;
  polling_unit_name: string | null;
  accreditation_status: string;
  password_set: boolean;
  disabled: boolean;
  remarks: string | null;
  rank: string | null;
  rank_label: string | null;
};

type UnitRow = {
  code: string;
  name: string;
  lga: string;
  ward: string;
  agents: { id: string; name: string; phone: string | null; accreditation_status: string; password_set: boolean }[];
};

type Group = {
  name: string;
  code: string | null;
  total: number;
  approved: number;
  pending: number;
  not_signed_in: number;
  units: number;
  with_agent: number;
  without_agent: number;
};

type Groups = { level: "district" | "lga" | "ward"; groups: Group[]; here: number; unassigned: number };

const props = defineProps<{ kind: Kind; orgId?: string | null }>();
const emit = defineEmits<{ (e: "open-agent", id: string): void; (e: "error", msg: string): void }>();

const { authHeaders, apiBase } = useAdminAuth();

// Where we are: the path of cards opened so far.
const district = ref("");
const lga = ref("");
const ward = ref("");
const unassignedOpen = ref(false);
const status = ref("");
const coverage = ref("all");
const q = ref("");
const page = ref(1);
const pageSize = 100;

const loading = ref(false);
const groups = ref<Groups | null>(null);
const agentRows = ref<AgentRow[]>([]);
const unitRows = ref<UnitRow[]>([]);
const total = ref(0);
// People who sit at the open level itself (Agents page): district officers, LGA coordinators.
const hereRows = ref<AgentRow[]>([]);

const TITLES: Record<Kind, { title: string; blurb: string; people: string }> = {
  units: { title: "Polling Units", blurb: "Polling units and the agent deployed to each.", people: "units" },
  polling_unit: { title: "Polling Unit Agents", blurb: "Agents deployed to polling units.", people: "agents" },
  ward: { title: "Ward Collation Officers", blurb: "Ward Coordinators: one per ward, at the ward collation centre.", people: "officers" },
  senatorial: { title: "Senatorial Collation Officers", blurb: "One per senatorial district; they oversee every LGA in it.", people: "officers" },
  all: { title: "Agents", blurb: "Every agent, by senatorial district, LGA and ward.", people: "agents" },
};

const STATUS_LABELS: Record<string, string> = { approved: "Approved", pending: "Pending", rejected: "Rejected", none: "Not verified" };

/** Which screen to show: cards of groups, or the units / people themselves. */
const view = computed<"groups" | "leaf" | "search">(() => {
  if (q.value.trim()) return "search";
  if (unassignedOpen.value) return "leaf";
  if (props.kind === "senatorial") return district.value ? "leaf" : "groups";
  if (props.kind === "ward") return lga.value ? "leaf" : "groups";
  return ward.value ? "leaf" : "groups";
});

const crumbs = computed(() => {
  const out: { label: string; go: () => void }[] = [{ label: "All senatorial districts", go: () => openPath("", "", "") }];
  if (unassignedOpen.value) out.push({ label: "No LGA or district", go: () => {} });
  if (district.value) out.push({ label: district.value, go: () => openPath(district.value, "", "") });
  if (lga.value) out.push({ label: lga.value, go: () => openPath(district.value, lga.value, "") });
  if (ward.value) out.push({ label: ward.value, go: () => openPath(district.value, lga.value, ward.value) });
  return out;
});

const levelNoun = computed(() => {
  const level = groups.value?.level;
  return level === "district" ? "Senatorial districts" : level === "lga" ? "Local governments" : "Wards";
});

const lastPage = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

function openPath(d: string, l: string, w: string) {
  district.value = d;
  lga.value = l;
  ward.value = w;
  unassignedOpen.value = false;
  page.value = 1;
  void load();
}

function openGroup(g: Group) {
  if (!groups.value) return;
  if (groups.value.level === "district") openPath(g.name, "", "");
  else if (groups.value.level === "lga") openPath(district.value, g.name, "");
  else openPath(district.value, lga.value, g.name);
}

function openUnassigned() {
  district.value = "";
  lga.value = "";
  ward.value = "";
  unassignedOpen.value = true;
  page.value = 1;
  void load();
}

function scopeParams(): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (district.value) out.district = district.value;
  if (lga.value) out.lga = lga.value;
  if (ward.value) out.ward = ward.value;
  if (status.value && props.kind !== "units") out.status = status.value;
  if (props.orgId) out.org_id = props.orgId;
  return out;
}

async function fetchAgents(params: Record<string, string | number>) {
  return $fetch<{ total: number; page: number; rows: AgentRow[] }>(`${apiBase}/admin/deployment/agents`, {
    headers: authHeaders(),
    query: { role: props.kind === "units" ? "polling_unit" : props.kind, page_size: pageSize, ...params },
  });
}

async function load() {
  loading.value = true;
  hereRows.value = [];
  try {
    if (view.value === "groups") {
      const params: Record<string, string> = { kind: props.kind };
      if (district.value) params.district = district.value;
      if (lga.value) params.lga = lga.value;
      if (status.value && props.kind !== "units") params.status = status.value;
      if (props.orgId) params.org_id = props.orgId;
      groups.value = await $fetch<Groups>(`${apiBase}/admin/deployment/groups`, { headers: authHeaders(), query: params });
      // Agents page: the people at this level itself, shown above the cards.
      if (props.kind === "all" && groups.value.here && (district.value || lga.value)) {
        const level = lga.value ? "lga_level" : "district_level";
        hereRows.value = (await fetchAgents({ ...scopeParams(), level, page: 1 })).rows;
      }
      return;
    }
    const params: Record<string, string | number> = { ...scopeParams(), page: page.value };
    if (view.value === "search") params.q = q.value.trim();
    if (unassignedOpen.value) params.level = "unassigned";
    if (props.kind === "units") {
      const res = await $fetch<{ total: number; page: number; rows: UnitRow[] }>(`${apiBase}/admin/deployment/polling-units`, {
        headers: authHeaders(),
        query: { ...params, coverage: coverage.value, page_size: pageSize },
      });
      unitRows.value = res.rows;
      total.value = res.total;
      page.value = res.page;
    } else {
      const res = await fetchAgents(params);
      agentRows.value = res.rows;
      total.value = res.total;
      page.value = res.page;
    }
  } catch (e: unknown) {
    const detail = (e as { data?: { detail?: string } })?.data?.detail;
    emit("error", typeof detail === "string" ? detail : "Could not load the list.");
  } finally {
    loading.value = false;
  }
}

let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(q, () => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    page.value = 1;
    void load();
  }, 350);
});

watch([status, coverage], () => {
  page.value = 1;
  void load();
});

watch(
  () => props.kind,
  () => {
    status.value = "";
    coverage.value = "all";
    q.value = "";
    openPath("", "", "");
  },
);

function goTo(p: number) {
  page.value = Math.min(Math.max(1, p), lastPage.value);
  void load();
}

/** Everything in the open scope (all pages), as CSV. */
async function exportCsv() {
  const rows: string[][] = [];
  const params: Record<string, string | number> = { ...scopeParams(), page_size: 500 };
  if (q.value.trim()) params.q = q.value.trim();
  for (let p = 1; p < 200; p += 1) {
    if (props.kind === "units") {
      const res = await $fetch<{ rows: UnitRow[]; total: number }>(`${apiBase}/admin/deployment/polling-units`, {
        headers: authHeaders(),
        query: { ...params, coverage: coverage.value, page: p },
      });
      for (const r of res.rows) {
        const a = r.agents[0];
        rows.push([r.lga, r.ward, r.code, r.name, a?.name || "", a?.phone || "", a ? STATUS_LABELS[a.accreditation_status] || a.accreditation_status : ""]);
      }
      if (p * 500 >= res.total) break;
    } else {
      const res = await $fetch<{ rows: AgentRow[]; total: number }>(`${apiBase}/admin/deployment/agents`, {
        headers: authHeaders(),
        query: { role: props.kind, ...params, page: p },
      });
      for (const r of res.rows) {
        rows.push([
          r.senatorial_district || "", r.lga || "", r.ward || "", r.polling_unit_code || "", r.polling_unit_name || "",
          r.name, r.rank_label || "", r.gender || "", r.phone || "", STATUS_LABELS[r.accreditation_status] || r.accreditation_status,
          r.password_set ? "Yes" : "Not yet", r.remarks || "",
        ]);
      }
      if (p * 500 >= res.total) break;
    }
  }
  const header =
    props.kind === "units"
      ? ["LGA", "Ward", "Polling unit code", "Polling unit", "Agent", "Phone", "Verification"]
      : ["Senatorial district", "LGA", "Ward", "Polling unit code", "Polling unit", "Name", "Role", "Gender", "Phone", "Verification", "Signed in", "Remarks"];
  const quote = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const textCols = props.kind === "units" ? [2, 5] : [3, 8];
  const lines = [header.map(quote).join(","), ...rows.map((row) => row.map((v, i) => (textCols.includes(i) && v ? `="${v}"` : quote(v))).join(","))];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  const scope = [district.value, lga.value, ward.value].filter(Boolean).join("-");
  link.download = `${TITLES[props.kind].title}${scope ? `-${scope}` : ""}`.toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".csv";
  link.click();
  URL.revokeObjectURL(url);
}

function statusClass(s: string) {
  if (s === "approved") return "bg-action-green/15 text-deep-navy";
  if (s === "pending") return "bg-secondary-fixed text-on-secondary-fixed";
  if (s === "rejected") return "bg-error-container text-error";
  return "bg-surface-container-high text-outline";
}

function genderLabel(g: string | null) {
  return g === "M" ? "Male" : g === "F" ? "Female" : g || "";
}

function pct(part: number, whole: number) {
  return whole ? Math.round((part / whole) * 100) : 0;
}

onMounted(() => void load());

const selectClass =
  "h-10 rounded-lg bg-off-white px-3 text-sm text-on-surface outline-none ring-1 ring-outline-variant/30 focus:ring-2 focus:ring-electric-pink/30";
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-col gap-1">
      <h1 class="font-headline-md text-2xl font-bold text-primary">{{ TITLES[kind].title }}</h1>
      <p class="text-sm text-on-surface-variant">{{ TITLES[kind].blurb }}</p>
    </div>

    <!-- Path and filters -->
    <div class="flex flex-col gap-3 rounded-xl bg-surface-container-lowest p-4 shadow-sm">
      <nav class="flex flex-wrap items-center gap-1 text-sm" aria-label="Where you are">
        <template v-for="(c, i) in crumbs" :key="c.label">
          <span v-if="i" class="material-symbols-outlined text-[16px] text-outline">chevron_right</span>
          <button
            type="button"
            class="rounded px-1.5 py-0.5"
            :class="i === crumbs.length - 1 ? 'font-semibold text-primary' : 'text-electric-pink hover:underline'"
            @click="c.go()"
          >
            {{ c.label }}
          </button>
        </template>
      </nav>
      <div class="flex flex-wrap items-end gap-3">
        <label v-if="kind === 'units'" class="flex flex-col gap-1 text-xs font-semibold uppercase text-outline">
          Agent
          <select v-model="coverage" :class="selectClass">
            <option value="all">All units</option>
            <option value="with">With an agent</option>
            <option value="without">Without an agent</option>
          </select>
        </label>
        <label v-else class="flex flex-col gap-1 text-xs font-semibold uppercase text-outline">
          Status
          <select v-model="status" :class="selectClass">
            <option value="">Any status</option>
            <option value="approved">Approved</option>
            <option value="pending">Pending</option>
            <option value="rejected">Rejected</option>
            <option value="none">Not verified</option>
            <option value="not_signed_in">Not signed in yet</option>
          </select>
        </label>
        <label class="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-semibold uppercase text-outline">
          Search {{ crumbs.length > 1 ? `in ${crumbs[crumbs.length - 1].label}` : "everywhere" }}
          <input v-model="q" type="search" :placeholder="kind === 'units' ? 'Unit code, unit or agent name' : 'Name, phone or unit'" :class="selectClass" />
        </label>
        <button type="button" class="h-10 rounded-lg border border-outline-variant/40 px-4 text-sm font-semibold text-primary hover:bg-surface-container" :disabled="loading" @click="exportCsv">
          Export CSV
        </button>
      </div>
    </div>

    <p v-if="loading && !groups && !total" class="rounded-xl bg-surface-container-lowest p-10 text-center text-outline shadow-sm">Loading…</p>

    <!-- Group cards -->
    <template v-if="view === 'groups' && groups">
      <!-- People at this level itself (Agents page): district officers, LGA coordinators -->
      <div v-if="hereRows.length" class="flex flex-col gap-2">
        <h2 class="text-sm font-semibold uppercase text-outline">{{ lga ? `${lga} coordinators` : `${district} officers` }}</h2>
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <button
            v-for="r in hereRows"
            :key="r.id"
            type="button"
            class="rounded-xl border-l-4 border-electric-pink bg-surface-container-lowest p-4 text-left shadow-sm hover:bg-surface-container-low"
            @click="emit('open-agent', r.id)"
          >
            <p class="font-semibold text-primary">{{ r.name }}</p>
            <p class="text-xs font-semibold text-electric-pink">{{ r.rank_label }}</p>
            <p class="mt-1 font-mono text-xs text-on-surface-variant">{{ r.phone || r.email || "" }}</p>
          </button>
        </div>
      </div>

      <h2 class="text-sm font-semibold uppercase text-outline">{{ levelNoun }}</h2>
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <button
          v-for="g in groups.groups"
          :key="g.name"
          type="button"
          class="flex flex-col gap-3 rounded-xl bg-surface-container-lowest p-5 text-left shadow-sm transition hover:bg-surface-container-low hover:shadow"
          @click="openGroup(g)"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="truncate font-headline-md text-lg font-bold text-primary">{{ g.name }}</p>
              <p v-if="g.code" class="font-mono text-xs text-outline">{{ g.code }}</p>
            </div>
            <span class="material-symbols-outlined text-outline">chevron_right</span>
          </div>
          <template v-if="kind === 'units'">
            <div class="flex items-baseline gap-2">
              <span class="text-2xl font-bold text-primary">{{ g.units.toLocaleString() }}</span>
              <span class="text-sm text-on-surface-variant">polling units</span>
            </div>
            <div class="h-2 overflow-hidden rounded-full bg-surface-container-high">
              <div class="h-full rounded-full bg-action-green" :style="{ width: `${pct(g.with_agent, g.units)}%` }" />
            </div>
            <div class="flex flex-wrap gap-2 text-xs">
              <span class="rounded-full bg-action-green/15 px-2 py-0.5 font-semibold text-deep-navy">{{ g.with_agent }} with agent</span>
              <span class="rounded-full px-2 py-0.5 font-semibold" :class="g.without_agent ? 'bg-error-container text-error' : 'bg-surface-container-high text-outline'">{{ g.without_agent }} without</span>
            </div>
          </template>
          <template v-else>
            <div class="flex items-baseline gap-2">
              <span class="text-2xl font-bold text-primary">{{ g.total.toLocaleString() }}</span>
              <span class="text-sm text-on-surface-variant">{{ TITLES[kind].people }}</span>
            </div>
            <div class="flex flex-wrap gap-2 text-xs">
              <span class="rounded-full bg-action-green/15 px-2 py-0.5 font-semibold text-deep-navy">{{ g.approved }} approved</span>
              <span v-if="g.pending" class="rounded-full bg-secondary-fixed px-2 py-0.5 font-semibold text-on-secondary-fixed">{{ g.pending }} pending</span>
              <span v-if="g.not_signed_in" class="rounded-full bg-surface-container-high px-2 py-0.5 font-semibold text-outline">{{ g.not_signed_in }} not signed in</span>
            </div>
          </template>
        </button>
        <button
          v-if="groups.unassigned && groups.level === 'district'"
          type="button"
          class="flex flex-col gap-2 rounded-xl border-2 border-dashed border-outline-variant/50 p-5 text-left hover:bg-surface-container-low"
          @click="openUnassigned"
        >
          <p class="font-headline-md text-lg font-bold text-primary">No LGA or district</p>
          <p class="text-sm text-on-surface-variant">{{ groups.unassigned }} {{ TITLES[kind].people }} not yet placed</p>
        </button>
        <p v-if="!groups.groups.length" class="col-span-full rounded-xl bg-surface-container-lowest p-8 text-center text-outline shadow-sm">
          No {{ levelNoun.toLowerCase() }} set up. Check the geography page.
        </p>
      </div>
    </template>

    <!-- Units -->
    <template v-else-if="view !== 'groups' && kind === 'units'">
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <div
          v-for="r in unitRows"
          :key="r.code"
          class="flex flex-col gap-2 rounded-xl bg-surface-container-lowest p-4 shadow-sm"
          :class="r.agents.length ? '' : 'border-l-4 border-error'"
        >
          <div>
            <p class="font-semibold text-primary">{{ r.name }}</p>
            <p class="font-mono text-xs text-outline">{{ r.code }}<template v-if="view === 'search'"> · {{ r.ward }}, {{ r.lga }}</template></p>
          </div>
          <template v-if="r.agents.length">
            <button
              v-for="a in r.agents"
              :key="a.id"
              type="button"
              class="flex items-center justify-between gap-2 rounded-lg bg-surface-container-low px-3 py-2 text-left hover:bg-surface-container"
              @click="emit('open-agent', a.id)"
            >
              <span class="min-w-0">
                <span class="block truncate text-sm font-medium text-on-surface">{{ a.name }}</span>
                <span class="block font-mono text-xs text-on-surface-variant">{{ a.phone || "" }}</span>
              </span>
              <span class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold" :class="statusClass(a.accreditation_status)">
                {{ STATUS_LABELS[a.accreditation_status] || a.accreditation_status }}
              </span>
            </button>
            <p v-if="r.agents.length > 1" class="text-xs font-semibold text-error">{{ r.agents.length }} agents at this unit</p>
          </template>
          <p v-else class="text-sm font-semibold text-error">No agent deployed</p>
        </div>
      </div>
    </template>

    <!-- People -->
    <template v-else-if="view !== 'groups'">
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <button
          v-for="r in agentRows"
          :key="r.id"
          type="button"
          class="flex flex-col gap-2 rounded-xl bg-surface-container-lowest p-4 text-left shadow-sm transition hover:bg-surface-container-low"
          :class="r.disabled ? 'opacity-50' : ''"
          @click="emit('open-agent', r.id)"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="truncate font-semibold text-primary">{{ r.name }}</p>
              <p v-if="kind === 'all' || view === 'search'" class="text-xs font-semibold text-electric-pink">{{ r.rank_label }}</p>
            </div>
            <span class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold" :class="statusClass(r.accreditation_status)">
              {{ STATUS_LABELS[r.accreditation_status] || r.accreditation_status }}
            </span>
          </div>
          <p v-if="r.polling_unit_code" class="text-sm text-on-surface">
            {{ r.polling_unit_name || "Polling unit" }} <span class="font-mono text-xs text-outline">{{ r.polling_unit_code }}</span>
          </p>
          <p class="text-xs text-on-surface-variant">
            <template v-if="r.senatorial_district">{{ r.senatorial_district }}</template>
            <template v-else>{{ [r.ward, r.lga].filter(Boolean).join(", ") || "Not placed" }}</template>
          </p>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant">
            <span class="font-mono">{{ r.phone || r.email || "—" }}</span>
            <span v-if="r.gender">{{ genderLabel(r.gender) }}</span>
            <span :class="r.password_set ? '' : 'font-semibold text-secondary'">{{ r.password_set ? "Signed in" : "Not signed in yet" }}</span>
          </div>
          <p v-if="r.remarks" class="truncate text-xs text-outline" :title="r.remarks">{{ r.remarks }}</p>
        </button>
      </div>
    </template>

    <p
      v-if="view !== 'groups' && !loading && !total"
      class="rounded-xl bg-surface-container-lowest p-8 text-center text-outline shadow-sm"
    >
      Nothing here{{ q ? " matches your search" : "" }}.
    </p>

    <div
      v-if="view !== 'groups' && total > pageSize"
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-container-lowest px-4 py-3 text-sm text-on-surface-variant shadow-sm"
    >
      <span>{{ total.toLocaleString() }} {{ TITLES[kind].people }}</span>
      <div class="flex items-center gap-2">
        <button type="button" class="rounded-lg px-3 py-1.5 hover:bg-surface-container disabled:opacity-40" :disabled="page <= 1 || loading" @click="goTo(page - 1)">Previous</button>
        <span>Page {{ page }} of {{ lastPage }}</span>
        <button type="button" class="rounded-lg px-3 py-1.5 hover:bg-surface-container disabled:opacity-40" :disabled="page >= lastPage || loading" @click="goTo(page + 1)">Next</button>
      </div>
    </div>
  </div>
</template>
