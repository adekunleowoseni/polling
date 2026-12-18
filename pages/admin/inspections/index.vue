<script setup lang="ts">
import {
  ARRIVAL_LABELS,
  arrivalClass,
  criticalCount,
  inspectionPath,
  latestPerUnit,
  severityClass,
  submittedMs,
  type Inspection,
} from "~/composables/useInspections";

definePageMeta({ layout: "admin" });

const route = useRoute();
const router = useRouter();
const { requireAdmin } = useAdminAuth();
const { loadInspections } = useInspections();
const { activeTab, setTab } = useAdminShell();

const rows = ref<Inspection[]>([]);
const loading = ref(true);
const loadError = ref("");

// Filters live in the query string so a filtered view can be shared or reloaded.
const lga = ref(String(route.query.lga || ""));
const ward = ref(String(route.query.ward || ""));
const issuesOnly = ref(route.query.issues === "1");
const allVersions = ref(route.query.versions === "all");
const search = ref(String(route.query.q || ""));

watch([lga, ward, issuesOnly, allVersions, search], () => {
  const query: Record<string, string> = {};
  if (lga.value) query.lga = lga.value;
  if (ward.value) query.ward = ward.value;
  if (issuesOnly.value) query.issues = "1";
  if (allVersions.value) query.versions = "all";
  if (search.value.trim()) query.q = search.value.trim();
  void router.replace({ query });
});

watch(lga, () => {
  if (ward.value && !wardOptions.value.includes(ward.value)) ward.value = "";
});

const latest = computed(() => latestPerUnit(rows.value));
const versionsByCode = computed(() => {
  const counts = new Map<string, number>();
  for (const row of rows.value) counts.set(row.code, (counts.get(row.code) || 0) + 1);
  return counts;
});

const lgaOptions = computed(() => [...new Set(rows.value.map((r) => r.lga).filter(Boolean))].sort());
const wardOptions = computed(() =>
  [...new Set(rows.value.filter((r) => !lga.value || r.lga === lga.value).map((r) => r.ward).filter(Boolean))].sort(),
);

const visible = computed(() => {
  const base = allVersions.value ? [...rows.value].sort((a, b) => submittedMs(b) - submittedMs(a)) : latest.value;
  const needle = search.value.trim().toLowerCase();
  return base.filter((r) => {
    if (lga.value && r.lga !== lga.value) return false;
    if (ward.value && r.ward !== ward.value) return false;
    if (issuesOnly.value && !r.issues.length) return false;
    if (needle) {
      const hay = `${r.polling_unit_name} ${r.code} ${r.agent_name || ""}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
});

/** Headline figures always describe the latest record per unit within the LGA/ward filter. */
const scoped = computed(() =>
  latest.value.filter((r) => (!lga.value || r.lga === lga.value) && (!ward.value || r.ward === ward.value)),
);
const stats = computed(() => {
  return {
    units: scoped.value.length,
    withIssues: scoped.value.filter((r) => r.issues.length).length,
    critical: scoped.value.filter((r) => criticalCount(r) > 0).length,
    late: scoped.value.filter((r) => r.arrival_status === "late" || r.arrival_status === "very_late").length,
    corrected: scoped.value.filter((r) => (versionsByCode.value.get(r.code) || 0) > 1).length,
  };
});

async function refresh() {
  loading.value = true;
  loadError.value = "";
  try {
    rows.value = await loadInspections();
  } catch (e: unknown) {
    const status = (e as { statusCode?: number })?.statusCode;
    loadError.value =
      status === 401 || status === 403
        ? "Your session can't read inspections. Sign in again."
        : "Could not load inspections.";
  } finally {
    loading.value = false;
  }
}

function clearFilters() {
  lga.value = "";
  ward.value = "";
  issuesOnly.value = false;
  search.value = "";
}

function formatWhen(iso: string | null) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return iso;
  }
}


onMounted(() => {
  if (!requireAdmin(route.fullPath)) return;
  // Inspections hang off Vote Results, so keep that item lit in the sidebar.
  activeTab.value = "votes";
  void refresh();
});

useHead({ title: "Material inspections" });

const card = "rounded-2xl bg-surface-container-lowest shadow-sm";
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
</script>

<template>
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <nav class="flex flex-wrap items-center gap-1 text-xs text-outline" aria-label="Breadcrumb">
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 font-semibold text-primary hover:bg-surface-container-low"
        @click="setTab('votes')"
      >
        <span class="material-symbols-outlined text-[16px]">how_to_vote</span>
        Vote results
      </button>
      <span class="material-symbols-outlined text-[14px]">chevron_right</span>
      <span class="px-1.5 font-semibold text-on-surface">Material inspections</span>
    </nav>

    <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p :class="capsLabel">Pre-voting</p>
        <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">Material inspections</h1>
        <p class="mt-1 max-w-2xl text-sm text-outline">
          What INEC delivered to each polling unit before voting opened, as recorded by our agent. Units are flagged
          when materials were short, damaged, tampered with, missing or late, serials or counts don't add up, or the
          BVAS failed its checks.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
      <NuxtLink
        to="/admin/situation/alerts?source=inspection"
        class="inline-flex h-10 items-center gap-2 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white hover:opacity-90"
      >
        <span class="material-symbols-outlined text-[18px]">notification_important</span>
        Alerts
      </NuxtLink>
      <button
        type="button"
        class="inline-flex h-10 items-center gap-2 rounded-xl bg-surface-container px-4 text-sm font-semibold text-on-surface hover:bg-surface-container-high disabled:opacity-60"
        :disabled="loading"
        @click="refresh"
      >
        <span class="material-symbols-outlined text-[18px]" :class="loading ? 'animate-spin' : ''">refresh</span>
        {{ loading ? "Loading…" : "Refresh" }}
      </button>
      </div>
    </div>

    <!-- Headline figures -->
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <div :class="card" class="p-4">
        <p :class="capsLabel">Units inspected</p>
        <p class="mt-1 font-headline-md text-2xl font-bold text-on-surface">{{ stats.units.toLocaleString() }}</p>
      </div>
      <button
        type="button"
        :class="[card, issuesOnly ? 'ring-2 ring-error' : '']"
        class="p-4 text-left transition hover:bg-error/5"
        :aria-pressed="issuesOnly"
        @click="issuesOnly = !issuesOnly"
      >
        <p :class="capsLabel">Units with issues</p>
        <p class="mt-1 font-headline-md text-2xl font-bold" :class="stats.withIssues ? 'text-error' : 'text-on-surface'">
          {{ stats.withIssues.toLocaleString() }}
        </p>
      </button>
      <div :class="card" class="p-4">
        <p :class="capsLabel">Units with critical issues</p>
        <p class="mt-1 font-headline-md text-2xl font-bold" :class="stats.critical ? 'text-error' : 'text-on-surface'">
          {{ stats.critical.toLocaleString() }}
        </p>
      </div>
      <div :class="card" class="p-4">
        <p :class="capsLabel">Materials arrived late</p>
        <p class="mt-1 font-headline-md text-2xl font-bold" :class="stats.late ? 'text-amber-700 dark:text-amber-300' : 'text-on-surface'">
          {{ stats.late.toLocaleString() }}
        </p>
      </div>
      <div :class="card" class="p-4">
        <p :class="capsLabel">Units with corrections</p>
        <p class="mt-1 font-headline-md text-2xl font-bold text-on-surface">{{ stats.corrected.toLocaleString() }}</p>
      </div>
    </div>

    <!-- Filters -->
    <div :class="card" class="flex flex-wrap items-end gap-3 p-4">
      <label class="flex min-w-[10rem] flex-1 flex-col gap-1">
        <span :class="capsLabel">LGA</span>
        <select v-model="lga" class="ui-input">
          <option value="">All LGAs</option>
          <option v-for="name in lgaOptions" :key="name" :value="name">{{ name }}</option>
        </select>
      </label>
      <label class="flex min-w-[10rem] flex-1 flex-col gap-1">
        <span :class="capsLabel">Ward</span>
        <select v-model="ward" class="ui-input" :disabled="!wardOptions.length">
          <option value="">All wards</option>
          <option v-for="name in wardOptions" :key="name" :value="name">{{ name }}</option>
        </select>
      </label>
      <label class="flex min-w-[12rem] flex-[2] flex-col gap-1">
        <span :class="capsLabel">Search</span>
        <input v-model="search" type="search" class="ui-input" placeholder="Unit name, code or agent" />
      </label>
      <label class="flex h-10 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm text-on-surface">
        <input v-model="issuesOnly" type="checkbox" class="h-4 w-4 accent-error" />
        Issues only
      </label>
      <label class="flex h-10 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm text-on-surface">
        <input v-model="allVersions" type="checkbox" class="h-4 w-4" />
        Show earlier versions
      </label>
    </div>

    <!-- Loading -->
    <div v-if="loading && !rows.length" :class="card" class="space-y-3 p-6" role="status" aria-label="Loading inspections">
      <div v-for="n in 4" :key="n" class="h-12 animate-pulse rounded-lg bg-surface-container-high" />
    </div>

    <div v-else-if="loadError" :class="card" class="flex flex-col items-center gap-3 p-10 text-center">
      <span class="material-symbols-outlined text-[36px] text-outline">error</span>
      <p class="text-sm text-on-surface">{{ loadError }}</p>
      <button type="button" class="h-10 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white" @click="refresh">
        Try again
      </button>
    </div>

    <div v-else-if="!rows.length" :class="card" class="p-10 text-center text-sm text-outline">
      No inspections submitted yet. Agents record them from the mobile app before voting opens.
    </div>

    <div v-else-if="!visible.length" :class="card" class="flex flex-col items-center gap-3 p-10 text-center text-sm text-outline">
      No inspections match these filters.
      <button type="button" class="text-sm font-semibold text-primary hover:underline" @click="clearFilters">Clear filters</button>
    </div>

    <div v-else :class="card" class="overflow-hidden">
      <p class="border-b border-outline-variant/30 px-5 py-3 text-xs text-outline">
        {{ visible.length.toLocaleString() }} {{ allVersions ? "record(s)" : "unit(s)" }}
        <span v-if="!allVersions"> · latest version per unit</span>
      </p>
      <ul class="divide-y divide-outline-variant/20">
        <li v-for="row in visible" :key="row.id">
          <NuxtLink
            :to="inspectionPath(row.code)"
            class="flex flex-wrap items-start justify-between gap-4 border-l-4 px-5 py-4 transition hover:bg-surface-container-low"
            :class="
              criticalCount(row)
                ? 'border-error bg-error/[0.03]'
                : row.issues.length
                  ? 'border-amber-500 bg-amber-500/[0.03]'
                  : 'border-transparent'
            "
          >
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-on-surface">
                {{ row.polling_unit_name }}
                <span
                  v-if="row.version > 1"
                  class="ml-1 rounded-full bg-electric-pink/15 px-2 py-0.5 text-[10px] font-semibold text-electric-pink"
                >
                  Version {{ row.version }}
                </span>
                <span
                  v-if="criticalCount(row)"
                  class="ml-1 rounded-full bg-error/15 px-2 py-0.5 text-[10px] font-semibold text-error"
                >
                  {{ criticalCount(row) }} critical
                </span>
                <span
                  v-if="row.issues.length > criticalCount(row)"
                  class="ml-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300"
                >
                  {{ row.issues.length - criticalCount(row) }} warning{{ row.issues.length - criticalCount(row) === 1 ? "" : "s" }}
                </span>
                <span v-if="!row.issues.length" class="ml-1 rounded-full bg-action-green/15 px-2 py-0.5 text-[10px] font-semibold text-action-green">
                  All in order
                </span>
              </p>
              <p class="text-xs text-outline">{{ row.code }} · {{ row.ward }}, {{ row.lga }}</p>
              <ul v-if="row.issues.length" class="mt-1.5 space-y-0.5 text-xs">
                <li v-for="(issue, idx) in row.issues.slice(0, 3)" :key="idx" :class="severityClass(issue.severity)">
                  • {{ issue.message }}
                </li>
                <li v-if="row.issues.length > 3" class="text-outline">+ {{ row.issues.length - 3 }} more</li>
              </ul>
              <p v-else class="mt-1 text-xs text-outline">
                All {{ row.items.length }} materials received complete.
              </p>
            </div>
            <div class="flex shrink-0 flex-col items-end gap-1 text-right text-[11px] text-outline">
              <span>{{ row.agent_name || "Agent" }}</span>
              <span>Submitted {{ formatWhen(row.submitted_at) }}</span>
              <span v-if="row.presiding_officer_name">PO: {{ row.presiding_officer_name }}</span>
              <span>
                Arrival: <span class="font-semibold" :class="arrivalClass(row.arrival_status)">{{ ARRIVAL_LABELS[row.arrival_status] || row.arrival_status }}</span>
              </span>
              <span v-if="!allVersions && (versionsByCode.get(row.code) || 0) > 1">
                {{ versionsByCode.get(row.code) }} records for this unit
              </span>
              <span class="mt-1 inline-flex items-center gap-0.5 font-semibold text-primary">
                View breakdown <span class="material-symbols-outlined text-[14px]">chevron_right</span>
              </span>
            </div>
          </NuxtLink>
        </li>
      </ul>
    </div>
  </div>
</template>
