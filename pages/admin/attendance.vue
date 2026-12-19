<script setup lang="ts">
import { apiError, ATTENDANCE_LABELS, todayWat, watTime, type AttendanceRow, type AttendanceSummary } from "~/composables/useFieldOps";

definePageMeta({ layout: "admin" });

const route = useRoute();
const router = useRouter();
const { requireAdmin } = useAdminAuth();
const { loadAttendance } = useFieldOps();
const { activeTab, setTab } = useAdminShell();

const STATUSES = [
  { id: "late_or_absent", label: "Late or absent" },
  { id: "late", label: "Late" },
  { id: "absent", label: "Absent" },
  { id: "not_yet", label: "Not yet due" },
  { id: "on_time", label: "On time" },
  { id: "away", label: "Checked in away" },
  { id: "all", label: "All agents" },
] as const;

const day = ref(String(route.query.day || todayWat()));
const status = ref(String(route.query.status || "late_or_absent"));
const search = ref(String(route.query.q || ""));
const state = ref(String(route.query.state || ""));
const lga = ref(String(route.query.lga || ""));
const ward = ref(String(route.query.ward || ""));
const pu = ref(String(route.query.pu || ""));

const data = ref<AttendanceSummary | null>(null);
const all = ref<AttendanceRow[]>([]);
const loading = ref(true);
const loadError = ref("");

watch([day, status, search, state, lga, ward, pu], () => {
  const query: Record<string, string> = {};
  if (day.value !== todayWat()) query.day = day.value;
  if (status.value !== "late_or_absent") query.status = status.value;
  if (search.value.trim()) query.q = search.value.trim();
  if (state.value) query.state = state.value;
  if (lga.value) query.lga = lga.value;
  if (ward.value) query.ward = ward.value;
  if (pu.value) query.pu = pu.value;
  void router.replace({ query });
});
watch([day, status], () => void refresh());
let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(search, () => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => void refresh(), 300);
});

const inState = (r: AttendanceRow) => !state.value || r.state === state.value;
const inLga = (r: AttendanceRow) => inState(r) && (!lga.value || r.lga === lga.value);
const inWard = (r: AttendanceRow) => inLga(r) && (!ward.value || r.ward === ward.value);
const stateOptions = computed(() => [...new Set(all.value.map((r) => r.state).filter(Boolean))].sort());
const lgaOptions = computed(() => [...new Set(all.value.filter(inState).map((r) => r.lga).filter(Boolean))].sort());
const wardOptions = computed(() => [...new Set(all.value.filter(inLga).map((r) => r.ward).filter(Boolean))].sort());
const puOptions = computed(() => {
  const seen = new Map<string, string>();
  for (const r of all.value.filter(inWard)) seen.set(r.code, r.polling_unit_name);
  return [...seen].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
});
watch(state, () => {
  if (lga.value && !lgaOptions.value.includes(lga.value)) lga.value = "";
});
watch([state, lga], () => {
  if (ward.value && !wardOptions.value.includes(ward.value)) ward.value = "";
});
watch([state, lga, ward], () => {
  if (pu.value && !puOptions.value.some((u) => u.code === pu.value)) pu.value = "";
});

const rows = computed(() => (data.value?.rows || []).filter((r) => inWard(r) && (!pu.value || r.code === pu.value)));
const counts = computed(() => {
  const area = all.value.filter((r) => inWard(r) && (!pu.value || r.code === pu.value));
  const c = (s: string) => area.filter((r) => r.status === s).length;
  return { total: area.length, on_time: c("on_time"), late: c("late"), absent: c("absent"), not_yet: c("not_yet"), away: area.filter((r) => r.away).length };
});

async function refresh() {
  loadError.value = "";
  try {
    const [filtered, everyone] = await Promise.all([
      loadAttendance({ day: day.value, status: status.value, q: search.value.trim() }),
      loadAttendance({ day: day.value, status: "all" }),
    ]);
    data.value = filtered;
    all.value = everyone.rows;
  } catch (e) {
    loadError.value = apiError(e, "Could not load attendance.");
  } finally {
    loading.value = false;
  }
}

const isElectionDay = computed(() => all.value.some((r) => r.is_election_day));

onMounted(() => {
  if (!requireAdmin(route.fullPath)) return;
  activeTab.value = "votes";
  void refresh();
});

useHead({ title: "Agent attendance" });
const card = "rounded-2xl bg-surface-container-lowest shadow-sm";
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
const statusClass: Record<string, string> = {
  on_time: "bg-action-green/15 text-action-green",
  late: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  absent: "bg-error/15 text-error",
  not_yet: "bg-surface-container-high text-outline",
};
</script>

<template>
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <nav class="flex flex-wrap items-center gap-1 text-xs text-outline" aria-label="Breadcrumb">
      <button type="button" class="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 font-semibold text-primary hover:bg-surface-container-low" @click="setTab('votes')">
        <span class="material-symbols-outlined text-[16px]">how_to_vote</span>Vote results
      </button>
      <span class="material-symbols-outlined text-[14px]">chevron_right</span>
      <span class="px-1.5 font-semibold text-on-surface">Agent attendance</span>
    </nav>

    <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p :class="capsLabel">Election day</p>
        <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">Agent attendance</h1>
        <p class="mt-1 max-w-2xl text-sm text-outline">
          Polling unit agents mark attendance from the app. The time is the server's (WAT) and the phone's GPS is recorded.
          Agents are late after the report-by time in your <NuxtLink to="/admin/situation/election-days" class="font-semibold text-primary hover:underline">election day schedule</NuxtLink>.
        </p>
      </div>
      <div class="flex items-center gap-2">
        <input v-model="day" type="date" class="ui-input h-10" aria-label="Day" />
        <button type="button" class="inline-flex h-10 items-center gap-2 rounded-xl bg-surface-container px-4 text-sm font-semibold" @click="refresh">
          <span class="material-symbols-outlined text-[18px]">refresh</span>Refresh
        </button>
      </div>
    </div>

    <p v-if="!loading && all.length && !isElectionDay" class="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
      {{ day }} isn't in the election day schedule, so lateness is measured against the default report-by time (07:30).
    </p>

    <div class="grid grid-cols-2 gap-3 md:grid-cols-6">
      <button v-for="tile in [
        { id: 'all', label: 'Agents', n: counts.total, cls: 'text-on-surface' },
        { id: 'on_time', label: 'On time', n: counts.on_time, cls: 'text-action-green' },
        { id: 'late', label: 'Late', n: counts.late, cls: counts.late ? 'text-amber-700 dark:text-amber-300' : 'text-on-surface' },
        { id: 'absent', label: 'Absent', n: counts.absent, cls: counts.absent ? 'text-error' : 'text-on-surface' },
        { id: 'not_yet', label: 'Not yet due', n: counts.not_yet, cls: 'text-on-surface' },
        { id: 'away', label: 'Checked in away', n: counts.away, cls: counts.away ? 'text-error' : 'text-on-surface' },
      ]" :key="tile.id" type="button" :class="[card, status === tile.id ? 'ring-2 ring-primary' : '']" class="p-4 text-left" :aria-pressed="status === tile.id" @click="status = tile.id">
        <p :class="capsLabel">{{ tile.label }}</p>
        <p class="mt-1 font-headline-md text-2xl font-bold" :class="tile.cls">{{ tile.n }}</p>
      </button>
    </div>

    <div :class="card" class="flex flex-wrap items-end gap-3 p-4">
      <label class="flex min-w-[9rem] flex-1 flex-col gap-1"><span :class="capsLabel">State</span>
        <select v-model="state" class="ui-input"><option value="">All states</option><option v-for="n in stateOptions" :key="n" :value="n">{{ n }}</option></select></label>
      <label class="flex min-w-[9rem] flex-1 flex-col gap-1"><span :class="capsLabel">LGA</span>
        <select v-model="lga" class="ui-input"><option value="">All LGAs</option><option v-for="n in lgaOptions" :key="n" :value="n">{{ n }}</option></select></label>
      <label class="flex min-w-[9rem] flex-1 flex-col gap-1"><span :class="capsLabel">Ward</span>
        <select v-model="ward" class="ui-input" :disabled="!wardOptions.length"><option value="">All wards</option><option v-for="n in wardOptions" :key="n" :value="n">{{ n }}</option></select></label>
      <label class="flex min-w-[11rem] flex-[1.5] flex-col gap-1"><span :class="capsLabel">Polling unit</span>
        <select v-model="pu" class="ui-input" :disabled="!puOptions.length"><option value="">All polling units ({{ puOptions.length }})</option><option v-for="u in puOptions" :key="u.code" :value="u.code">{{ u.name }} ({{ u.code }})</option></select></label>
      <label class="flex min-w-[11rem] flex-[1.5] flex-col gap-1"><span :class="capsLabel">Search</span>
        <input v-model="search" type="search" class="ui-input" placeholder="Agent name, phone or unit" /></label>
      <label class="flex min-w-[10rem] flex-col gap-1"><span :class="capsLabel">Show</span>
        <select v-model="status" class="ui-input"><option v-for="s in STATUSES" :key="s.id" :value="s.id">{{ s.label }}</option></select></label>
    </div>

    <div v-if="loading" :class="card" class="space-y-3 p-6" role="status" aria-label="Loading"><div v-for="n in 5" :key="n" class="h-10 animate-pulse rounded-lg bg-surface-container-high" /></div>
    <div v-else-if="loadError" :class="card" class="p-8 text-center text-sm text-error">{{ loadError }}</div>
    <div v-else-if="!rows.length" :class="card" class="p-10 text-center text-sm text-outline">No agents match.</div>
    <div v-else :class="card" class="overflow-x-auto">
      <table class="w-full min-w-[56rem] text-left text-sm">
        <thead class="bg-surface-container-low text-[11px] uppercase tracking-wide text-outline">
          <tr>
            <th class="px-4 py-2">Agent</th>
            <th class="px-3 py-2">Polling unit</th>
            <th class="px-3 py-2">Status</th>
            <th class="px-3 py-2">Checked in (WAT)</th>
            <th class="px-3 py-2">Due by</th>
            <th class="px-3 py-2">Distance</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-outline-variant/20">
          <tr v-for="r in rows" :key="r.agent_id">
            <td class="px-4 py-2">
              <p class="font-semibold text-on-surface">{{ r.agent_name }}</p>
              <a v-if="r.phone" :href="`tel:${r.phone}`" class="text-xs text-primary hover:underline">{{ r.phone }}</a>
            </td>
            <td class="px-3 py-2">
              <NuxtLink :to="`/admin/situation?unit=${encodeURIComponent(r.code)}&day=${day}`" class="font-medium text-primary hover:underline">{{ r.polling_unit_name }}</NuxtLink>
              <p class="text-xs text-outline">{{ r.code }} · {{ r.ward }}, {{ r.lga }}</p>
            </td>
            <td class="px-3 py-2">
              <span class="rounded-full px-2 py-0.5 text-xs font-semibold" :class="statusClass[r.status]">{{ ATTENDANCE_LABELS[r.status] }}</span>
              <span v-if="r.minutes_late" class="ml-1 text-xs text-outline">{{ r.minutes_late }} min late</span>
            </td>
            <td class="px-3 py-2 font-mono text-xs">{{ watTime(r.checked_in_at) }}</td>
            <td class="px-3 py-2 font-mono text-xs text-outline">{{ r.report_by }}</td>
            <td class="px-3 py-2 text-xs" :class="r.away ? 'font-semibold text-error' : 'text-outline'">
              {{ r.distance_m == null ? "—" : r.distance_m >= 1000 ? `${(r.distance_m / 1000).toFixed(1)} km` : `${Math.round(r.distance_m)} m` }}
              <span v-if="r.away"> · away from unit</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
