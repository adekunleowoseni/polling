<script setup lang="ts">
/**
 * Election-day deployment lists: polling units (with their agents), polling unit agents, Ward
 * Collation Officers and Senatorial Collation Officers, filtered by LGA / ward (district for
 * senatorial officers), searchable, paged and exportable.
 */
type Kind = "units" | "polling_unit" | "ward" | "senatorial";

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
};

type UnitRow = {
  code: string;
  name: string;
  lga: string;
  ward: string;
  agents: { id: string; name: string; phone: string | null; accreditation_status: string; password_set: boolean }[];
};

const props = defineProps<{ kind: Kind; orgId?: string | null }>();
const emit = defineEmits<{ (e: "open-agent", id: string): void; (e: "error", msg: string): void }>();

const { authHeaders, apiBase } = useAdminAuth();
const { lgas, wards, loadLgas, loadWards } = useOgunGeo();

const lga = ref("");
const ward = ref("");
const district = ref("");
const status = ref("");
const coverage = ref("all");
const q = ref("");
const page = ref(1);
const pageSize = 100;
const loading = ref(false);
const total = ref(0);
const agentRows = ref<AgentRow[]>([]);
const unitRows = ref<UnitRow[]>([]);
const summary = ref<Record<string, number>>({});
const districts = ref<string[]>([]);

const TITLES: Record<Kind, { title: string; blurb: string }> = {
  units: { title: "Polling Units", blurb: "Every polling unit in the geography and the agent deployed there. Filter to units still without an agent." },
  polling_unit: { title: "Polling Unit Agents", blurb: "Agents deployed to polling units." },
  ward: { title: "Ward Collation Officers", blurb: "Ward Coordinators: one per ward, at the ward collation centre." },
  senatorial: { title: "Senatorial Collation Officers", blurb: "One per senatorial district; they oversee every LGA in it." },
};

const STATUS_LABELS: Record<string, string> = { approved: "Approved", pending: "Pending", rejected: "Rejected", none: "Not verified" };

const lastPage = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

function query(): Record<string, string | number> {
  const out: Record<string, string | number> = { page: page.value, page_size: pageSize };
  if (lga.value) out.lga = lga.value;
  if (ward.value && props.kind !== "senatorial") out.ward = ward.value;
  if (district.value && props.kind === "senatorial") out.district = district.value;
  if (status.value && props.kind !== "units") out.status = status.value;
  if (props.kind === "units") out.coverage = coverage.value;
  if (q.value.trim()) out.q = q.value.trim();
  if (props.orgId) out.org_id = props.orgId;
  return out;
}

async function load() {
  loading.value = true;
  try {
    if (props.kind === "units") {
      const res = await $fetch<{ total: number; page: number; summary: Record<string, number>; rows: UnitRow[] }>(
        `${apiBase}/admin/deployment/polling-units`,
        { headers: authHeaders(), query: query() },
      );
      unitRows.value = res.rows;
      total.value = res.total;
      page.value = res.page;
      summary.value = res.summary;
    } else {
      const res = await $fetch<{ total: number; page: number; summary: Record<string, number>; rows: AgentRow[] }>(
        `${apiBase}/admin/deployment/agents`,
        { headers: authHeaders(), query: { role: props.kind, ...query() } },
      );
      agentRows.value = res.rows;
      total.value = res.total;
      page.value = res.page;
      summary.value = res.summary;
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

watch(lga, async (value) => {
  ward.value = "";
  await loadWards(value);
});

watch([lga, ward, district, status, coverage], () => {
  page.value = 1;
  void load();
});

watch(
  () => props.kind,
  () => {
    lga.value = "";
    ward.value = "";
    district.value = "";
    status.value = "";
    coverage.value = "all";
    q.value = "";
    page.value = 1;
    void load();
  },
);

function goTo(p: number) {
  page.value = Math.min(Math.max(1, p), lastPage.value);
  void load();
}

/** Every row matching the filters (all pages), as CSV. */
async function exportCsv() {
  const all: string[][] = [];
  const base = query();
  const pages = lastPage.value;
  for (let p = 1; p <= pages; p += 1) {
    const params = { ...base, page: p, page_size: 500 };
    if (props.kind === "units") {
      const res = await $fetch<{ rows: UnitRow[]; total: number }>(`${apiBase}/admin/deployment/polling-units`, { headers: authHeaders(), query: params });
      for (const r of res.rows) {
        const a = r.agents[0];
        all.push([r.lga, r.ward, r.code, r.name, a?.name || "", a?.phone || "", a ? STATUS_LABELS[a.accreditation_status] || a.accreditation_status : "", r.agents.length > 1 ? String(r.agents.length) : ""]);
      }
      if (p * 500 >= res.total) break;
    } else {
      const res = await $fetch<{ rows: AgentRow[]; total: number }>(`${apiBase}/admin/deployment/agents`, { headers: authHeaders(), query: { role: props.kind, ...params } });
      for (const r of res.rows) {
        all.push([
          props.kind === "senatorial" ? r.senatorial_district || "" : r.lga || "",
          r.ward || "",
          r.polling_unit_code || "",
          r.polling_unit_name || "",
          r.name,
          r.gender || "",
          r.phone || "",
          STATUS_LABELS[r.accreditation_status] || r.accreditation_status,
          r.password_set ? "Yes" : "Not yet",
          r.remarks || "",
        ]);
      }
      if (p * 500 >= res.total) break;
    }
  }
  const header =
    props.kind === "units"
      ? ["LGA", "Ward", "Polling unit code", "Polling unit", "Agent", "Phone", "Verification", "Agents at unit"]
      : [props.kind === "senatorial" ? "Senatorial district" : "LGA", "Ward", "Polling unit code", "Polling unit", "Name", "Gender", "Phone", "Verification", "Signed in", "Remarks"];
  const quote = (v: string) => `"${v.replace(/"/g, '""')}"`;
  // Codes and phones as text so Excel keeps leading zeros.
  const textCols = props.kind === "units" ? [2, 5] : [2, 6];
  const lines = [header.map(quote).join(","), ...all.map((row) => row.map((v, i) => (textCols.includes(i) && v ? `="${v}"` : quote(v))).join(","))];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${TITLES[props.kind].title.toLowerCase().replace(/\s+/g, "-")}${lga.value ? `-${lga.value.toLowerCase().replace(/\s+/g, "-")}` : ""}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function statusClass(s: string) {
  if (s === "approved") return "bg-action-green/15 text-deep-navy";
  if (s === "pending") return "bg-secondary-fixed text-on-secondary-fixed";
  if (s === "rejected") return "bg-error-container text-error";
  return "bg-surface-container-high text-outline";
}

onMounted(async () => {
  await loadLgas();
  if (props.kind === "senatorial") {
    try {
      const data = await $fetch<{ districts: Record<string, string[]> }>(`${apiBase}/admin/parties/elections`, { headers: authHeaders() });
      districts.value = data.districts?.senatorial_district || [];
    } catch {
      districts.value = [];
    }
  }
  await load();
});

const selectClass =
  "h-10 rounded-lg bg-off-white px-3 text-sm text-on-surface outline-none ring-1 ring-outline-variant/30 focus:ring-2 focus:ring-electric-pink/30 disabled:opacity-50";
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-col gap-1">
      <h1 class="font-headline-md text-2xl font-bold text-primary">{{ TITLES[kind].title }}</h1>
      <p class="text-sm text-on-surface-variant">{{ TITLES[kind].blurb }}</p>
    </div>

    <!-- Summary -->
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <template v-if="kind === 'units'">
        <div class="rounded-xl bg-surface-container-lowest p-4 shadow-sm"><p class="text-xs uppercase text-outline">Polling units</p><p class="mt-1 text-2xl font-bold text-primary">{{ (summary.units || 0).toLocaleString() }}</p></div>
        <div class="rounded-xl bg-surface-container-lowest p-4 shadow-sm"><p class="text-xs uppercase text-outline">With an agent</p><p class="mt-1 text-2xl font-bold text-primary">{{ (summary.with_agent || 0).toLocaleString() }}</p></div>
        <div class="rounded-xl bg-surface-container-lowest p-4 shadow-sm"><p class="text-xs uppercase text-outline">Without an agent</p><p class="mt-1 text-2xl font-bold" :class="summary.without_agent ? 'text-error' : 'text-primary'">{{ (summary.without_agent || 0).toLocaleString() }}</p></div>
        <div class="rounded-xl bg-surface-container-lowest p-4 shadow-sm"><p class="text-xs uppercase text-outline">Agents not signed in yet</p><p class="mt-1 text-2xl font-bold text-primary">{{ (summary.agents_not_signed_in || 0).toLocaleString() }}</p></div>
      </template>
      <template v-else>
        <div class="rounded-xl bg-surface-container-lowest p-4 shadow-sm"><p class="text-xs uppercase text-outline">Total</p><p class="mt-1 text-2xl font-bold text-primary">{{ (summary.total || 0).toLocaleString() }}</p></div>
        <div class="rounded-xl bg-surface-container-lowest p-4 shadow-sm"><p class="text-xs uppercase text-outline">Approved</p><p class="mt-1 text-2xl font-bold text-primary">{{ (summary.approved || 0).toLocaleString() }}</p></div>
        <div class="rounded-xl bg-surface-container-lowest p-4 shadow-sm"><p class="text-xs uppercase text-outline">Pending</p><p class="mt-1 text-2xl font-bold text-primary">{{ (summary.pending || 0).toLocaleString() }}</p></div>
        <div class="rounded-xl bg-surface-container-lowest p-4 shadow-sm"><p class="text-xs uppercase text-outline">Not signed in yet</p><p class="mt-1 text-2xl font-bold text-primary">{{ (summary.not_signed_in || 0).toLocaleString() }}</p></div>
      </template>
    </div>

    <!-- Filters -->
    <div class="flex flex-wrap items-end gap-3 rounded-xl bg-surface-container-lowest p-4 shadow-sm">
      <label v-if="kind === 'senatorial'" class="flex flex-col gap-1 text-xs font-semibold uppercase text-outline">
        Senatorial district
        <select v-model="district" :class="selectClass">
          <option value="">All districts</option>
          <option v-for="d in districts" :key="d" :value="d">{{ d }}</option>
        </select>
      </label>
      <label class="flex flex-col gap-1 text-xs font-semibold uppercase text-outline">
        LGA
        <select v-model="lga" :class="selectClass">
          <option value="">All LGAs</option>
          <option v-for="name in lgas" :key="name" :value="name">{{ name }}</option>
        </select>
      </label>
      <label v-if="kind !== 'senatorial'" class="flex flex-col gap-1 text-xs font-semibold uppercase text-outline">
        Ward
        <select v-model="ward" :class="selectClass" :disabled="!lga">
          <option value="">{{ lga ? "All wards" : "Pick an LGA first" }}</option>
          <option v-for="name in wards" :key="name" :value="name">{{ name }}</option>
        </select>
      </label>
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
        Search
        <input v-model="q" type="search" :placeholder="kind === 'units' ? 'Unit code, unit or agent name' : 'Name, phone or unit'" :class="selectClass" />
      </label>
      <button type="button" class="h-10 rounded-lg border border-outline-variant/40 px-4 text-sm font-semibold text-primary hover:bg-surface-container" :disabled="loading || !total" @click="exportCsv">
        Export CSV
      </button>
    </div>

    <!-- Table -->
    <div class="overflow-hidden rounded-xl bg-surface-container-lowest shadow-sm">
      <div class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead class="border-b border-outline-variant/30 text-xs uppercase text-outline">
            <tr v-if="kind === 'units'">
              <th class="px-4 py-3">Polling unit</th>
              <th class="px-4 py-3">LGA / Ward</th>
              <th class="px-4 py-3">Agent</th>
              <th class="px-4 py-3">Phone</th>
              <th class="px-4 py-3">Status</th>
            </tr>
            <tr v-else>
              <th class="px-4 py-3">Name</th>
              <th class="px-4 py-3">{{ kind === "senatorial" ? "District" : "LGA / Ward" }}</th>
              <th v-if="kind === 'polling_unit'" class="px-4 py-3">Polling unit</th>
              <th class="px-4 py-3">Phone</th>
              <th class="px-4 py-3">Gender</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3">Signed in</th>
            </tr>
          </thead>
          <tbody>
            <template v-if="kind === 'units'">
              <tr v-for="r in unitRows" :key="r.code" class="border-b border-outline-variant/10">
                <td class="px-4 py-2.5"><p class="font-medium text-on-surface">{{ r.name }}</p><p class="font-mono text-xs text-outline">{{ r.code }}</p></td>
                <td class="px-4 py-2.5 text-on-surface-variant">{{ r.lga }}<br /><span class="text-xs">{{ r.ward }}</span></td>
                <td class="px-4 py-2.5">
                  <template v-if="r.agents.length">
                    <button v-for="a in r.agents" :key="a.id" type="button" class="block text-left font-medium text-electric-pink hover:underline" @click="emit('open-agent', a.id)">
                      {{ a.name }}
                    </button>
                    <span v-if="r.agents.length > 1" class="text-xs text-error">{{ r.agents.length }} agents at this unit</span>
                  </template>
                  <span v-else class="text-xs font-semibold text-error">No agent</span>
                </td>
                <td class="px-4 py-2.5 font-mono text-xs text-on-surface-variant">{{ r.agents[0]?.phone || "—" }}</td>
                <td class="px-4 py-2.5">
                  <span v-if="r.agents[0]" class="rounded-full px-2 py-0.5 text-xs font-semibold" :class="statusClass(r.agents[0].accreditation_status)">
                    {{ STATUS_LABELS[r.agents[0].accreditation_status] || r.agents[0].accreditation_status }}
                  </span>
                </td>
              </tr>
            </template>
            <template v-else>
              <tr
                v-for="r in agentRows"
                :key="r.id"
                class="cursor-pointer border-b border-outline-variant/10 hover:bg-surface-container-low"
                :class="r.disabled ? 'opacity-50' : ''"
                @click="emit('open-agent', r.id)"
              >
                <td class="px-4 py-2.5">
                  <p class="font-medium text-on-surface">{{ r.name }}</p>
                  <p v-if="r.remarks" class="max-w-xs truncate text-xs text-outline" :title="r.remarks">{{ r.remarks }}</p>
                </td>
                <td class="px-4 py-2.5 text-on-surface-variant">
                  <template v-if="kind === 'senatorial'">{{ r.senatorial_district || "—" }}</template>
                  <template v-else>{{ r.lga || "—" }}<br /><span class="text-xs">{{ r.ward || "" }}</span></template>
                </td>
                <td v-if="kind === 'polling_unit'" class="px-4 py-2.5">
                  <p class="text-on-surface">{{ r.polling_unit_name || "—" }}</p>
                  <p class="font-mono text-xs text-outline">{{ r.polling_unit_code || "" }}</p>
                </td>
                <td class="px-4 py-2.5 font-mono text-xs text-on-surface-variant">{{ r.phone || r.email || "—" }}</td>
                <td class="px-4 py-2.5 text-on-surface-variant">{{ r.gender === "M" ? "Male" : r.gender === "F" ? "Female" : r.gender || "—" }}</td>
                <td class="px-4 py-2.5">
                  <span class="rounded-full px-2 py-0.5 text-xs font-semibold" :class="statusClass(r.accreditation_status)">
                    {{ STATUS_LABELS[r.accreditation_status] || r.accreditation_status }}
                  </span>
                </td>
                <td class="px-4 py-2.5 text-xs" :class="r.password_set ? 'text-on-surface-variant' : 'font-semibold text-secondary'">
                  {{ r.password_set ? "Yes" : "Not yet" }}
                </td>
              </tr>
            </template>
            <tr v-if="!loading && !total">
              <td colspan="7" class="px-4 py-10 text-center text-outline">Nothing matches these filters.</td>
            </tr>
            <tr v-if="loading && !total">
              <td colspan="7" class="px-4 py-10 text-center text-outline">Loading…</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/20 px-4 py-3 text-sm text-on-surface-variant">
        <span>{{ total.toLocaleString() }} {{ kind === "units" ? "unit(s)" : "people" }}<template v-if="loading"> · loading…</template></span>
        <div class="flex items-center gap-2">
          <button type="button" class="rounded-lg px-3 py-1.5 hover:bg-surface-container disabled:opacity-40" :disabled="page <= 1 || loading" @click="goTo(page - 1)">Previous</button>
          <span>Page {{ page }} of {{ lastPage }}</span>
          <button type="button" class="rounded-lg px-3 py-1.5 hover:bg-surface-container disabled:opacity-40" :disabled="page >= lastPage || loading" @click="goTo(page + 1)">Next</button>
        </div>
      </div>
    </div>
  </div>
</template>
