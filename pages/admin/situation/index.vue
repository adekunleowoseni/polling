<script setup lang="ts">
import {
  COLLATION_LABELS,
  OUTCOME_LABELS,
  eventValueText,
  pct,
  stateValue,
  timeText,
  WAT_ZONE,
  type AggregateRow,
  type UnitStatus,
  type UnitTimeline,
} from "~/composables/useSituation";
import type { Contest } from "~/composables/useFieldOps";

definePageMeta({ layout: "admin" });

const route = useRoute();
const router = useRouter();
const { requireAdmin } = useAdminAuth();
const { loadUnits, loadAggregates, loadTimeline, loadUnitPhotoUrl } = useSituation();
const { loadElectionDays } = useFieldOps();
// The unit whose timeline is open (declared first: the watchers below read them straight away).
const selected = ref<string | null>(String(route.query.unit || "") || null);
const timeline = ref<UnitTimeline | null>(null);
const timelineLoading = ref(false);
const photoUrls = ref<Record<string, string>>({});
async function showPhotos(ids: string[] | undefined) {
  for (const id of ids || []) {
    if (photoUrls.value[id]) continue;
    try {
      photoUrls.value = { ...photoUrls.value, [id]: await loadUnitPhotoUrl(id) };
    } catch {
      // A missing photo just doesn't show.
    }
  }
}
watch(
  () => timeline.value?.events,
  (events) => {
    for (const e of events || []) void showPhotos(e.photo_ids);
  },
);
// In the unit panel: which election's view to show ("" = the unit as a whole).
const drawerContest = ref("");
const drawerStatus = computed(() => {
  const s = timeline.value?.status;
  if (!s) return null;
  const view = drawerContest.value ? s.contests?.[drawerContest.value] : undefined;
  return view ? { ...s, ...view } : s;
});
const legal = computed(() => {
  const s = drawerStatus.value;
  if (!s) return null;
  const v = (k: string) => s.states?.[k]?.value;
  return {
    ec8a: v("ec8a_signature"),
    ec8b: v("collation_signature"),
    duplicate: v("ec8a_duplicate_received"),
    bvasFinal: v("bvas_accredited_final") as number | undefined,
    sheetVotes: s.result_sheet_votes,
    rejected: v("rejected_ballots") as Record<string, number | boolean> | undefined,
    objections: s.records?.objection?.length || 0,
    unrecorded: (s.records?.objection || []).filter((r) => r.value.noted_in_record === false).length,
    offences: s.records?.crime_reported?.length || 0,
    handovers: s.records?.legal_handover?.length || 0,
  };
});
const { activeTab, setTab } = useAdminShell();

const todayWat = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10);

const day = ref(String(route.query.day || todayWat()));
type Level = "state" | "lga" | "ward" | "unit";
const LEVELS: { id: Level; label: string }[] = [
  { id: "state", label: "State" },
  { id: "lga", label: "LGA" },
  { id: "ward", label: "Ward" },
  { id: "unit", label: "Polling unit" },
];
const level = ref<Level>((route.query.level as Level) || "lga");
const state = ref(String(route.query.state || ""));
const lga = ref(String(route.query.lga || ""));
const ward = ref(String(route.query.ward || ""));
// One polling unit, or "" for all polling units.
const pu = ref(String(route.query.pu || ""));
const search = ref(String(route.query.q || ""));
const only = ref<"" | "alerts" | "silent" | "bvas">((route.query.only as "" | "alerts" | "silent" | "bvas") || "");
const live = ref(route.query.live !== "0");
// Election shown in the table and totals ("" = the unit as a whole), and the day's elections.
const contest = ref(String(route.query.contest || ""));
const dayContests = ref<Contest[]>([]);
let electionDays: Awaited<ReturnType<typeof loadElectionDays>> | null = null;
async function loadDayContests() {
  try {
    electionDays ??= await loadElectionDays();
    const forDay = electionDays.filter((d) => d.date === day.value);
    const entry = forDay.find((d) => d.scope === "organization") ?? forDay[0];
    dayContests.value = entry?.contests ?? [];
  } catch {
    dayContests.value = [];
  }
  if (contest.value && !dayContests.value.some((c) => c.code === contest.value)) contest.value = "";
}

const units = ref<UnitStatus[]>([]);
const aggregates = ref<AggregateRow[]>([]);
const loading = ref(true);
const loadError = ref("");
const lastLoaded = ref<Date | null>(null);


watch([day, level, state, lga, ward, pu, search, only, live, selected, contest], () => {
  const query: Record<string, string> = {};
  if (contest.value) query.contest = contest.value;
  if (day.value !== todayWat()) query.day = day.value;
  if (level.value !== "lga") query.level = level.value;
  if (state.value) query.state = state.value;
  if (lga.value) query.lga = lga.value;
  if (ward.value) query.ward = ward.value;
  if (pu.value) query.pu = pu.value;
  if (search.value.trim()) query.q = search.value.trim();
  if (only.value) query.only = only.value;
  if (!live.value) query.live = "0";
  if (selected.value) query.unit = selected.value;
  void router.replace({ query });
});
watch(day, () => void loadDayContests());
watch([day, level, contest], () => void refresh());
// A narrower choice that no longer fits the wider one is cleared.
watch(state, () => {
  if (lga.value && !lgaOptions.value.includes(lga.value)) lga.value = "";
});
watch([state, lga], () => {
  if (ward.value && !wardOptions.value.includes(ward.value)) ward.value = "";
});
watch([state, lga, ward], () => {
  if (pu.value && !puOptions.value.some((u) => u.code === pu.value)) pu.value = "";
});
watch(selected, (code) => (code ? void openUnit(code) : (timeline.value = null)));

const inState = (u: UnitStatus) => !state.value || u.state === state.value;
const inLga = (u: UnitStatus) => inState(u) && (!lga.value || u.lga === lga.value);
const inWard = (u: UnitStatus) => inLga(u) && (!ward.value || u.ward === ward.value);
const stateOptions = computed(() => [...new Set(units.value.map((u) => u.state).filter(Boolean))].sort());
const lgaOptions = computed(() => [...new Set(units.value.filter(inState).map((u) => u.lga).filter(Boolean))].sort());
const wardOptions = computed(() => [...new Set(units.value.filter(inLga).map((u) => u.ward).filter(Boolean))].sort());
const puOptions = computed(() =>
  units.value.filter(inWard).map((u) => ({ code: u.code, name: u.polling_unit_name })).sort((a, b) => a.name.localeCompare(b.name)),
);

const scoped = computed(() => units.value.filter((u) => inWard(u) && (!pu.value || u.code === pu.value)));
const visible = computed(() => {
  const needle = search.value.trim().toLowerCase();
  return scoped.value.filter((u) => {
    if (only.value === "alerts" && !u.open_alerts) return false;
    if (only.value === "silent" && u.event_count) return false;
    if (only.value === "bvas" && stateValue(u, "bvas_working") !== false && stateValue(u, "bvas_present") !== false) return false;
    if (needle && !`${u.polling_unit_name} ${u.code} ${u.agent_name || ""}`.toLowerCase().includes(needle)) return false;
    return true;
  });
});

const totals = computed(() => {
  const rows = scoped.value;
  const reporting = rows.filter((u) => u.event_count);
  const count = (fn: (u: UnitStatus) => boolean) => rows.filter(fn).length;
  return {
    units: rows.length,
    reporting: reporting.length,
    bvasPresentYes: count((u) => stateValue(u, "bvas_present") === true),
    bvasPresentNo: count((u) => stateValue(u, "bvas_present") === false),
    bvasWorkingYes: count((u) => stateValue(u, "bvas_working") === true),
    bvasWorkingNo: count((u) => stateValue(u, "bvas_working") === false),
    started: count((u) => !!u.milestones?.voting_started),
    suspended: count((u) => u.suspended),
    announced: count((u) => !!u.milestones?.result_announced),
    irev: count((u) => !!u.system?.irev_upload_seen),
    alerts: rows.reduce((n, u) => n + u.open_alerts, 0),
  };
});

const aggVisible = computed(() =>
  aggregates.value.filter(
    (a) =>
      (!state.value || a.state === state.value) &&
      (!lga.value || !a.lga || a.lga === lga.value) &&
      (!ward.value || !a.ward || a.ward === ward.value) &&
      (!pu.value || !a.code || a.code === pu.value),
  ),
);

async function refresh() {
  loadError.value = "";
  try {
    const q = { day: day.value, contest: contest.value || undefined };
    const [u, a] = await Promise.all([loadUnits(q), loadAggregates({ level: level.value, ...q })]);
    units.value = u;
    aggregates.value = a;
    lastLoaded.value = new Date();
    if (selected.value) void openUnit(selected.value, true);
  } catch (e: unknown) {
    const code = (e as { statusCode?: number })?.statusCode;
    loadError.value = code === 401 || code === 403 ? "Your session can't read unit status. Sign in again." : "Could not load unit status.";
  } finally {
    loading.value = false;
  }
}

async function openUnit(code: string, quiet = false) {
  if (!quiet) timelineLoading.value = true;
  try {
    timeline.value = await loadTimeline(code, day.value);
    const codes = timeline.value.status.contest_codes || [];
    if (!quiet || (drawerContest.value && !codes.includes(drawerContest.value))) {
      drawerContest.value = codes.includes(contest.value) ? contest.value : (codes[0] ?? "");
    }
  } catch {
    if (!quiet) timeline.value = null;
  } finally {
    timelineLoading.value = false;
  }
}

/** State → its LGAs → their wards → their polling units → that unit's timeline. */
function drillInto(row: AggregateRow) {
  if (level.value === "state") {
    state.value = row.state;
    level.value = "lga";
  } else if (level.value === "lga") {
    state.value = row.state;
    lga.value = row.lga || "";
    level.value = "ward";
  } else if (level.value === "ward") {
    state.value = row.state;
    lga.value = row.lga || "";
    ward.value = row.ward || "";
    level.value = "unit";
  } else if (row.code) {
    selected.value = row.code;
  }
}

function clearArea() {
  state.value = "";
  lga.value = "";
  ward.value = "";
  pu.value = "";
}

function yesNo(v: unknown) {
  return v === true ? "Yes" : v === false ? "No" : "—";
}

function deviceSkew(e: { received_at: string; device_time: string | null }) {
  if (!e.device_time) return "";
  const mins = Math.round((Date.parse(e.received_at) - Date.parse(e.device_time)) / 60000);
  return Math.abs(mins) >= 5 ? `phone clock ${mins > 0 ? `${mins} min behind` : `${-mins} min ahead`}` : "";
}

let timer: ReturnType<typeof setInterval> | null = null;
watch(
  live,
  (on) => {
    if (timer) clearInterval(timer);
    timer = on && import.meta.client ? setInterval(() => void refresh(), 30_000) : null;
  },
  { immediate: true },
);
onBeforeUnmount(() => timer && clearInterval(timer));

onMounted(() => {
  if (!requireAdmin(route.fullPath)) return;
  activeTab.value = "votes";
  void loadDayContests();
  void refresh();
  if (selected.value) void openUnit(selected.value);
});

useHead({ title: "Election day · Unit status" });

const card = "rounded-2xl bg-surface-container-lowest shadow-sm";
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
const yesClass = (v: unknown, bad = false) => (v === true ? (bad ? "text-error" : "text-action-green") : v === false ? (bad ? "text-action-green" : "text-error font-semibold") : "text-outline");
</script>

<template>
  <div class="mx-auto flex w-full max-w-[90rem] flex-col gap-5 p-4 sm:p-6 md:p-8">
    <nav class="flex flex-wrap items-center gap-1 text-xs text-outline" aria-label="Breadcrumb">
      <button type="button" class="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 font-semibold text-primary hover:bg-surface-container-low" @click="setTab('votes')">
        <span class="material-symbols-outlined text-[16px]">how_to_vote</span>
        Vote results
      </button>
      <span class="material-symbols-outlined text-[14px]">chevron_right</span>
      <span class="px-1.5 font-semibold text-on-surface">Election day · Unit status</span>
    </nav>

    <div class="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
      <div>
        <p :class="capsLabel">Situation room</p>
        <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">Unit status</h1>
        <p class="mt-1 max-w-2xl text-sm text-outline">
          Every polling unit's day as our agents report it, one tap at a time. Times are the server's (shown in WAT), never the phone's,
          and the full history is kept, including reports an agent withdrew.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <NuxtLink to="/admin/situation/alerts" class="inline-flex h-10 items-center gap-2 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white hover:opacity-90">
          <span class="material-symbols-outlined text-[18px]">notification_important</span>
          Desk alerts
          <span v-if="totals.alerts" class="rounded-full bg-error px-1.5 text-[11px]">{{ totals.alerts }}</span>
        </NuxtLink>
        <NuxtLink to="/admin/situation/rules" class="inline-flex h-10 items-center gap-2 rounded-xl bg-surface-container px-4 text-sm font-semibold text-on-surface hover:bg-surface-container-high">
          <span class="material-symbols-outlined text-[18px]">rule</span>
          Rule set
        </NuxtLink>
        <label class="flex items-center gap-2 text-sm">
          <span class="sr-only">Day</span>
          <input v-model="day" type="date" class="ui-input h-10" />
        </label>
        <button type="button" class="inline-flex h-10 items-center gap-2 rounded-xl bg-surface-container px-4 text-sm font-semibold text-on-surface hover:bg-surface-container-high" @click="refresh">
          <span class="material-symbols-outlined text-[18px]">refresh</span>
          Refresh
        </button>
      </div>
    </div>

    <!-- Elections held that day -->
    <div v-if="dayContests.length" :class="card" class="flex flex-wrap items-center gap-2 p-3" role="tablist" aria-label="Election">
      <span :class="capsLabel" class="mr-1">Election</span>
      <button
        type="button"
        role="tab"
        :aria-selected="!contest"
        class="rounded-full px-3 py-1.5 text-xs font-semibold"
        :class="!contest ? 'bg-deep-navy text-pure-white' : 'bg-surface-container text-on-surface hover:bg-surface-container-high'"
        @click="contest = ''"
      >
        Whole unit
      </button>
      <button
        v-for="c in dayContests"
        :key="c.code"
        type="button"
        role="tab"
        :aria-selected="contest === c.code"
        class="rounded-full px-3 py-1.5 text-xs font-semibold"
        :class="contest === c.code ? 'bg-deep-navy text-pure-white' : 'bg-surface-container text-on-surface hover:bg-surface-container-high'"
        @click="contest = c.code"
      >
        {{ c.label }}
      </button>
      <span class="text-xs text-outline">
        {{ contest ? "Counting, result, EC8A, IReV and collation for this election; arrival, BVAS and voting are shared." : "Arrival, BVAS, staffing and voting. Pick an election for its count and result." }}
      </span>
    </div>

    <!-- Filters -->
    <div :class="card" class="flex flex-wrap items-end gap-3 p-4">
      <label class="flex min-w-[10rem] flex-1 flex-col gap-1">
        <span :class="capsLabel">State</span>
        <select v-model="state" class="ui-input">
          <option value="">All states</option>
          <option v-for="name in stateOptions" :key="name" :value="name">{{ name }}</option>
        </select>
      </label>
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
      <label class="flex min-w-[12rem] flex-[1.5] flex-col gap-1">
        <span :class="capsLabel">Polling unit</span>
        <select v-model="pu" class="ui-input" :disabled="!puOptions.length">
          <option value="">All polling units ({{ puOptions.length }})</option>
          <option v-for="u in puOptions" :key="u.code" :value="u.code">{{ u.name }} ({{ u.code }})</option>
        </select>
      </label>
      <label class="flex min-w-[12rem] flex-[2] flex-col gap-1">
        <span :class="capsLabel">Search</span>
        <input v-model="search" type="search" class="ui-input" placeholder="Unit name, code or agent" />
      </label>
      <label class="flex min-w-[10rem] flex-col gap-1">
        <span :class="capsLabel">Show</span>
        <select v-model="only" class="ui-input">
          <option value="">All units</option>
          <option value="alerts">With open alerts</option>
          <option value="silent">Not reporting</option>
          <option value="bvas">BVAS missing or failed</option>
        </select>
      </label>
      <label class="flex h-10 cursor-pointer items-center gap-2 px-2 text-sm text-on-surface">
        <input v-model="live" type="checkbox" class="h-4 w-4" />
        Update every 30 s
      </label>
      <button v-if="state || lga || ward || pu" type="button" class="h-10 rounded-lg px-2 text-sm font-semibold text-primary hover:underline" @click="clearArea">
        Clear area
      </button>
      <p class="h-10 text-xs leading-10 text-outline" aria-live="polite"><template v-if="lastLoaded">Updated {{ lastLoaded.toLocaleTimeString() }}</template></p>
    </div>

    <!-- Headline -->
    <div class="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
      <div :class="card" class="p-4">
        <p :class="capsLabel">Reporting</p>
        <p class="mt-1 font-headline-md text-2xl font-bold text-on-surface">{{ totals.reporting }}<span class="text-base text-outline">/{{ totals.units }}</span></p>
      </div>
      <div :class="card" class="p-4">
        <p :class="capsLabel">BVAS present</p>
        <p class="mt-1 font-headline-md text-2xl font-bold text-on-surface">{{ totals.bvasPresentYes }}</p>
        <p class="text-xs" :class="totals.bvasPresentNo ? 'text-error' : 'text-outline'">{{ totals.bvasPresentNo }} without</p>
      </div>
      <button type="button" :class="[card, only === 'bvas' ? 'ring-2 ring-error' : '']" class="p-4 text-left hover:bg-error/5" :aria-pressed="only === 'bvas'" @click="only = only === 'bvas' ? '' : 'bvas'">
        <p :class="capsLabel">BVAS working</p>
        <p class="mt-1 font-headline-md text-2xl font-bold text-on-surface">{{ pct(totals.bvasWorkingYes, totals.bvasWorkingYes + totals.bvasWorkingNo) }}</p>
        <p class="text-xs" :class="totals.bvasWorkingNo ? 'text-error' : 'text-outline'">{{ totals.bvasWorkingNo }} failed · {{ totals.bvasWorkingYes }} working</p>
      </button>
      <div :class="card" class="p-4">
        <p :class="capsLabel">Voting started</p>
        <p class="mt-1 font-headline-md text-2xl font-bold text-on-surface">{{ totals.started }}</p>
      </div>
      <div :class="card" class="p-4">
        <p :class="capsLabel">Suspended now</p>
        <p class="mt-1 font-headline-md text-2xl font-bold" :class="totals.suspended ? 'text-error' : 'text-on-surface'">{{ totals.suspended }}</p>
      </div>
      <div :class="card" class="p-4">
        <p :class="capsLabel">Results announced</p>
        <p class="mt-1 font-headline-md text-2xl font-bold text-on-surface">{{ totals.announced }}</p>
      </div>
      <div :class="card" class="p-4">
        <p :class="capsLabel">On IReV</p>
        <p class="mt-1 font-headline-md text-2xl font-bold text-on-surface">{{ totals.irev }}</p>
        <p class="text-xs text-outline">{{ pct(totals.irev, totals.announced) }} of announced</p>
      </div>
      <button type="button" :class="[card, only === 'alerts' ? 'ring-2 ring-error' : '']" class="p-4 text-left hover:bg-error/5" :aria-pressed="only === 'alerts'" @click="only = only === 'alerts' ? '' : 'alerts'">
        <p :class="capsLabel">Open alerts</p>
        <p class="mt-1 font-headline-md text-2xl font-bold" :class="totals.alerts ? 'text-error' : 'text-on-surface'">{{ totals.alerts }}</p>
      </button>
    </div>

    <!-- Totals by area -->
    <div :class="card" class="overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant/30 px-5 py-3">
        <div>
          <h2 class="font-headline-md text-base font-bold text-primary">BVAS and progress by area</h2>
          <p class="text-xs text-outline">Click a row to drill down to the next level; a polling unit opens its timeline. Percentages are of units that reported that field.</p>
        </div>
        <div class="flex rounded-xl bg-surface-container p-1 text-sm font-semibold" role="tablist">
          <button v-for="l in LEVELS" :key="l.id" type="button" role="tab" :aria-selected="level === l.id" class="rounded-lg px-3 py-1" :class="level === l.id ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-outline'" @click="level = l.id">
            {{ l.label }}
          </button>
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full min-w-[60rem] text-left text-xs">
          <thead class="bg-surface-container-low text-[11px] uppercase tracking-wide text-outline">
            <tr>
              <th class="px-4 py-2">Area</th>
              <th class="px-3 py-2">Reporting</th>
              <th class="px-3 py-2">BVAS present</th>
              <th class="px-3 py-2">BVAS working</th>
              <th class="px-3 py-2">Started</th>
              <th class="px-3 py-2">Suspended</th>
              <th class="px-3 py-2">Closed</th>
              <th class="px-3 py-2">Result</th>
              <th class="px-3 py-2">IReV</th>
              <th class="px-3 py-2">Under-staffed</th>
              <th class="px-3 py-2">No security</th>
              <th class="px-3 py-2">Adverse outcome</th>
              <th v-if="level === 'ward' || level === 'unit'" class="px-3 py-2">Collation centre</th>
              <th class="px-3 py-2">Alerts</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-outline-variant/20">
            <tr v-for="a in aggVisible" :key="a.key" class="cursor-pointer hover:bg-surface-container-low" @click="drillInto(a)">
              <td class="min-w-[12rem] px-4 py-2 font-semibold text-on-surface">
                <template v-if="level === 'unit'">
                  {{ a.polling_unit_name }}
                  <span class="block text-[10px] font-normal text-outline">{{ a.code }} · {{ a.ward }}, {{ a.lga }}</span>
                </template>
                <template v-else>{{ level === "state" ? a.state : level === "lga" ? a.lga : `${a.ward} (${a.lga})` }}</template>
              </td>
              <td class="px-3 py-2">{{ a.reporting }}/{{ a.units }}</td>
              <td class="px-3 py-2">
                {{ pct(a.bvas_present_yes, a.bvas_present_yes + a.bvas_present_no) }}
                <span v-if="a.bvas_present_no" class="text-error">· {{ a.bvas_present_no }} without</span>
              </td>
              <td class="px-3 py-2">
                <span :class="a.bvas_working_no ? 'font-semibold text-error' : ''">{{ pct(a.bvas_working_yes, a.bvas_working_yes + a.bvas_working_no) }}</span>
                <span v-if="a.bvas_working_no" class="text-error">· {{ a.bvas_working_no }} failed</span>
                <span v-if="a.bvas_last_report_at" class="block text-[10px] text-outline">latest {{ timeText(a.bvas_last_report_at) }}</span>
              </td>
              <td class="px-3 py-2">{{ a.voting_started }}</td>
              <td class="px-3 py-2" :class="a.suspended ? 'font-semibold text-error' : ''">{{ a.suspended }}</td>
              <td class="px-3 py-2">{{ a.voting_closed }}</td>
              <td class="px-3 py-2">{{ a.result_announced }}</td>
              <td class="px-3 py-2">{{ a.irev_seen }}</td>
              <td class="px-3 py-2" :class="a.understaffed ? 'text-amber-700 dark:text-amber-300' : ''">{{ a.understaffed }}</td>
              <td class="px-3 py-2" :class="a.no_security ? 'text-amber-700 dark:text-amber-300' : ''">{{ a.no_security }}</td>
              <td class="px-3 py-2">
                <span v-for="(n, k) in a.outcomes" :key="k" v-show="k !== 'declared'" class="mr-1 text-error">{{ OUTCOME_LABELS[k] || k }} {{ n }}</span>
                <span v-if="!Object.keys(a.outcomes).filter((k) => k !== 'declared').length" class="text-outline">—</span>
              </td>
              <td v-if="level === 'ward' || level === 'unit'" class="px-3 py-2">
                <span v-if="a.collation_status" :class="['inconclusive', 'suspended', 'cancelled', 'disrupted'].includes(a.collation_status) ? 'font-semibold text-error' : ''">
                  {{ COLLATION_LABELS[a.collation_status] }} <span class="text-outline">{{ timeText(a.collation_status_at) }}</span>
                </span>
                <span v-else class="text-outline">—</span>
                <span class="block text-[10px] text-outline">{{ a.arrived_collation }}/{{ a.left_for_collation }} agents arrived</span>
              </td>
              <td class="px-3 py-2" :class="a.open_alerts ? 'font-semibold text-error' : 'text-outline'">{{ a.open_alerts }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div v-if="loading && !units.length" :class="card" class="space-y-3 p-6" role="status" aria-label="Loading">
      <div v-for="n in 5" :key="n" class="h-10 animate-pulse rounded-lg bg-surface-container-high" />
    </div>
    <div v-else-if="loadError" :class="card" class="flex flex-col items-center gap-3 p-10 text-center">
      <p class="text-sm text-on-surface">{{ loadError }}</p>
      <button type="button" class="h-10 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white" @click="refresh">Try again</button>
    </div>
    <div v-else-if="!visible.length" :class="card" class="p-10 text-center text-sm text-outline">No units match these filters.</div>

    <!-- A row per unit -->
    <div v-else :class="card" class="overflow-x-auto">
      <table class="w-full min-w-[64rem] text-left text-xs">
        <thead class="bg-surface-container-low text-[11px] uppercase tracking-wide text-outline">
          <tr>
            <th class="px-4 py-2">Polling unit</th>
            <th class="px-3 py-2">Now</th>
            <th class="px-3 py-2">BVAS present</th>
            <th class="px-3 py-2">BVAS working</th>
            <th class="px-3 py-2">Officials</th>
            <th class="px-3 py-2">Security</th>
            <th class="px-3 py-2">Outcome</th>
            <th class="px-3 py-2">Collation</th>
            <th class="px-3 py-2">Last report</th>
            <th class="px-3 py-2">Alerts</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-outline-variant/20">
          <tr
            v-for="u in visible"
            :key="u.code"
            class="cursor-pointer hover:bg-surface-container-low"
            :class="[selected === u.code ? 'bg-primary/5' : '', u.open_alerts ? 'border-l-4 border-error' : 'border-l-4 border-transparent']"
            tabindex="0"
            @click="selected = u.code"
            @keydown.enter="selected = u.code"
          >
            <td class="px-4 py-2">
              <p class="font-semibold text-on-surface">{{ u.polling_unit_name }}</p>
              <p class="text-[11px] text-outline">{{ u.code }} · {{ u.ward }}, {{ u.lga }}</p>
            </td>
            <td class="px-3 py-2">
              <span v-if="u.suspended" class="font-semibold text-error">Voting suspended</span>
              <span v-else-if="u.phase_label">{{ u.phase_label }}</span>
              <span v-else class="text-outline">No report yet</span>
            </td>
            <td class="px-3 py-2" :class="yesClass(stateValue(u, 'bvas_present'))">{{ yesNo(stateValue(u, "bvas_present")) }}</td>
            <td class="px-3 py-2" :class="yesClass(stateValue(u, 'bvas_working'))">
              {{ yesNo(stateValue(u, "bvas_working")) }}
              <span v-if="u.states?.bvas_working" class="block text-[10px] text-outline">{{ timeText(u.states.bvas_working.at) }}</span>
            </td>
            <td class="px-3 py-2" :class="typeof stateValue(u, 'officials_present') === 'number' && (stateValue(u, 'officials_present') as number) < 4 ? 'font-semibold text-amber-700 dark:text-amber-300' : ''">
              {{ stateValue(u, "officials_present") ?? "—" }}
            </td>
            <td class="px-3 py-2" :class="yesClass(stateValue(u, 'security_present'))">{{ yesNo(stateValue(u, "security_present")) }}</td>
            <td class="px-3 py-2" :class="stateValue(u, 'unit_outcome') && stateValue(u, 'unit_outcome') !== 'declared' ? 'font-semibold text-error' : ''">
              {{ OUTCOME_LABELS[String(stateValue(u, "unit_outcome"))] || "—" }}
            </td>
            <td class="px-3 py-2">
              <template v-if="u.milestones?.arrived_collation">Arrived {{ timeText(u.milestones.arrived_collation.first_at) }}</template>
              <template v-else-if="u.milestones?.left_for_collation">En route since {{ timeText(u.milestones.left_for_collation.first_at) }}</template>
              <span v-else class="text-outline">—</span>
              <span v-if="stateValue(u, 'collation_status')" class="block text-[10px]">{{ COLLATION_LABELS[String(stateValue(u, "collation_status"))] }}</span>
            </td>
            <td class="px-3 py-2 text-outline">{{ timeText(u.last_event_at) }}</td>
            <td class="px-3 py-2" :class="u.open_alerts ? 'font-semibold text-error' : 'text-outline'">{{ u.open_alerts }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Detail panel -->
    <div v-if="selected" class="fixed inset-0 z-40 flex justify-end bg-black/30" @click.self="selected = null">
      <aside class="flex h-full w-full max-w-xl flex-col overflow-y-auto bg-surface-container-lowest shadow-xl" role="dialog" aria-modal="true" :aria-label="`Timeline for ${timeline?.status.polling_unit_name || selected}`">
        <div class="sticky top-0 flex items-start justify-between gap-3 border-b border-outline-variant/30 bg-surface-container-lowest px-5 py-4">
          <div>
            <p :class="capsLabel">{{ day }} · timeline</p>
            <h2 class="font-headline-md text-lg font-bold text-primary">{{ timeline?.status.polling_unit_name || selected }}</h2>
            <p v-if="timeline" class="text-xs text-outline">{{ timeline.status.code }} · {{ timeline.status.ward }}, {{ timeline.status.lga }} · {{ timeline.status.agent_name || "No agent report" }}</p>
          </div>
          <button type="button" class="rounded-lg p-1 text-outline hover:bg-surface-container" aria-label="Close" @click="selected = null">
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>
        <div v-if="timelineLoading" class="space-y-3 p-5"><div v-for="n in 6" :key="n" class="h-8 animate-pulse rounded bg-surface-container-high" /></div>
        <div v-else-if="timeline && drawerStatus" class="flex flex-col gap-5 p-5">
          <div v-if="timeline.contests?.length" class="flex flex-wrap gap-1.5" role="tablist" aria-label="Election">
            <button
              v-for="c in [{ code: '', short: 'Whole unit' }, ...timeline.contests]"
              :key="c.code"
              type="button"
              role="tab"
              :aria-selected="drawerContest === c.code"
              class="rounded-full px-3 py-1 text-xs font-semibold"
              :class="drawerContest === c.code ? 'bg-deep-navy text-pure-white' : 'bg-surface-container text-on-surface'"
              @click="drawerContest = c.code"
            >
              {{ c.short }}
            </button>
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs">
            <div class="rounded-xl bg-surface-container-low p-3"><p :class="capsLabel">Now</p><p class="mt-1 font-semibold">{{ timeline.status.suspended ? "Voting suspended" : drawerStatus.phase_label || "No report yet" }}</p></div>
            <div class="rounded-xl bg-surface-container-low p-3"><p :class="capsLabel">BVAS present / working</p><p class="mt-1 font-semibold">{{ yesNo(stateValue(timeline.status, "bvas_present")) }} / {{ yesNo(stateValue(timeline.status, "bvas_working")) }}</p></div>
            <div class="rounded-xl bg-surface-container-low p-3"><p :class="capsLabel">Officials / security</p><p class="mt-1 font-semibold">{{ stateValue(timeline.status, "officials_present") ?? "—" }} / {{ yesNo(stateValue(timeline.status, "security_present")) }}</p></div>
            <div class="rounded-xl bg-surface-container-low p-3"><p :class="capsLabel">IReV</p><p class="mt-1 font-semibold">{{ drawerStatus.system?.irev_upload_seen ? `Seen ${timeText(drawerStatus.system.irev_upload_seen.first_at)}` : !timeline.status.irev_mapped ? "Unit not mapped" : timeline.contests?.length && !drawerContest ? "Per election" : "Not seen yet" }}</p></div>
          </div>

          <div v-if="legal" class="grid grid-cols-2 gap-2 text-xs">
            <div class="rounded-xl bg-surface-container-low p-3">
              <p :class="capsLabel">EC8A / collation sheet</p>
              <p class="mt-1 font-semibold" :class="String(legal.ec8a).startsWith('declined') || String(legal.ec8b).startsWith('declined') ? 'text-error' : ''">
                {{ eventValueText("ec8a_signature", legal.ec8a) || "—" }} / {{ eventValueText("collation_signature", legal.ec8b) || "—" }}
              </p>
            </div>
            <div class="rounded-xl bg-surface-container-low p-3">
              <p :class="capsLabel">Duplicate EC8A</p>
              <p class="mt-1 font-semibold" :class="legal.duplicate === false ? 'text-error' : ''">{{ yesNo(legal.duplicate) }}</p>
            </div>
            <div class="rounded-xl bg-surface-container-low p-3">
              <p :class="capsLabel">BVAS at close / EC8A votes</p>
              <p class="mt-1 font-semibold" :class="legal.bvasFinal != null && legal.sheetVotes != null && legal.sheetVotes > legal.bvasFinal ? 'text-error' : ''">
                {{ legal.bvasFinal ?? "—" }} / {{ legal.sheetVotes ?? "—" }}
              </p>
            </div>
            <div class="rounded-xl bg-surface-container-low p-3">
              <p :class="capsLabel">Rejected ballots</p>
              <p class="mt-1 font-semibold">{{ legal.rejected ? eventValueText("rejected_ballots", legal.rejected) : "—" }}</p>
            </div>
            <div class="col-span-2 rounded-xl bg-surface-container-low p-3">
              <p :class="capsLabel">Objections · offences · hand-overs</p>
              <p class="mt-1 font-semibold">
                {{ legal.objections }} objection{{ legal.objections === 1 ? "" : "s" }}<span v-if="legal.unrecorded" class="text-error"> ({{ legal.unrecorded }} not recorded)</span>
                · {{ legal.offences }} offence{{ legal.offences === 1 ? "" : "s" }} reported · {{ legal.handovers }} hand-over{{ legal.handovers === 1 ? "" : "s" }} to legal
              </p>
            </div>
          </div>

          <div v-if="timeline.alerts.length">
            <h3 class="mb-2 text-sm font-bold text-on-surface">Alerts</h3>
            <ul class="space-y-1.5 text-xs">
              <li v-for="a in timeline.alerts" :key="a.id" class="rounded-lg border-l-4 px-3 py-2" :class="a.severity === 'critical' ? 'border-error bg-error/5' : 'border-amber-500 bg-amber-500/5'">
                <span v-if="a.contest_label" class="mr-1 rounded bg-deep-navy px-1.5 py-0.5 text-[10px] font-bold text-pure-white">{{ a.contest_label }}</span>
                <span class="font-semibold">{{ a.rule_name }}</span> · {{ a.desk_label }} · {{ timeText(a.created_at) }}
                <span class="ml-1 text-outline">({{ a.status }})</span>
                <p>{{ a.message }}</p>
              </li>
            </ul>
          </div>

          <div>
            <h3 class="mb-2 text-sm font-bold text-on-surface">Full record ({{ timeline.events.length }})</h3>
            <p v-if="!timeline.events.length" class="text-xs text-outline">Nothing reported on this day.</p>
            <ol class="relative space-y-3 border-l border-outline-variant/50 pl-4">
              <li v-for="e in timeline.events" :key="e.id" class="text-xs">
                <span class="absolute -left-[5px] mt-1 h-2.5 w-2.5 rounded-full" :class="e.actor === 'system' ? 'bg-primary' : e.retracted ? 'bg-outline' : 'bg-electric-pink'" />
                <p :class="e.retracted ? 'text-outline line-through' : 'text-on-surface'">
                  <span class="font-mono">{{ new Date(e.received_at).toLocaleTimeString(undefined, { timeZone: WAT_ZONE }) }}</span>
                  · <span v-if="e.contest_label" class="rounded bg-deep-navy px-1 py-px text-[10px] font-bold text-pure-white">{{ e.contest_label }}</span>
                  <span class="font-semibold">{{ e.label }}</span><template v-if="eventValueText(e.type, e.value)">: {{ eventValueText(e.type, e.value) }}</template>
                </p>
                <p class="text-[11px] text-outline">
                  {{ e.actor === "system" ? "Recorded by the system" : e.agent_name || "Agent" }}
                  <template v-if="e.retracted"> · withdrawn by the agent</template>
                  <template v-if="deviceSkew(e)"> · {{ deviceSkew(e) }}</template>
                  <template v-if="e.note"> · “{{ e.note }}”</template>
                </p>
                <div v-if="e.photo_ids?.length" class="mt-1 flex flex-wrap gap-1.5">
                  <a v-for="pid in e.photo_ids" :key="pid" :href="photoUrls[pid]" target="_blank" rel="noopener" class="block">
                    <img v-if="photoUrls[pid]" :src="photoUrls[pid]" alt="Photo attached to this report" class="h-16 w-16 rounded-lg object-cover" />
                    <span v-else class="flex h-16 w-16 items-center justify-center rounded-lg bg-surface-container-high text-[10px] text-outline">Photo</span>
                  </a>
                </div>
              </li>
            </ol>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
