<script setup lang="ts">
import { inspectionPath } from "~/composables/useInspections";
import type { SituationAlert, SituationConfig } from "~/composables/useSituation";

type AlertStatus = SituationAlert["status"];
type InspectionAlert = SituationAlert;

definePageMeta({ layout: "admin" });

const route = useRoute();
const router = useRouter();
const { requireAdmin } = useAdminAuth();
const { loadAlerts, acknowledgeAlert, loadConfig } = useSituation();
const { activeTab, setTab } = useAdminShell();

const REFRESH_MS = 30_000;

const rows = ref<InspectionAlert[]>([]);
const loading = ref(true);
const loadError = ref("");
const lastLoaded = ref<Date | null>(null);
const notes = ref<Record<string, string>>({});
const acking = ref<string | null>(null);
const ackError = ref<Record<string, string>>({});

// Filters live in the query string so a view can be shared or reloaded.
const status = ref<AlertStatus | "all">((route.query.status as AlertStatus) || "open");
const severity = ref<"" | "critical" | "warning">((route.query.severity as "critical" | "warning") || "");
const state = ref(String(route.query.state || ""));
const lga = ref(String(route.query.lga || ""));
const ward = ref(String(route.query.ward || ""));
// One polling unit, or "" for all polling units.
const pu = ref(String(route.query.pu || ""));
const desk = ref(String(route.query.desk || ""));
// One election (on a multi-election day), "unit" for whole-unit alerts, or "" for all.
const contest = ref(String(route.query.contest || ""));
const source = ref<"" | "status" | "inspection" | "witness">((route.query.source as "status" | "inspection" | "witness") || "");
const config = ref<SituationConfig | null>(null);
const autoRefresh = ref(route.query.live !== "0");
const desktopAlerts = ref(false);

watch([status, severity, state, lga, ward, pu, desk, source, autoRefresh, contest], () => {
  const query: Record<string, string> = {};
  if (contest.value) query.contest = contest.value;
  if (status.value !== "open") query.status = status.value;
  if (severity.value) query.severity = severity.value;
  if (state.value) query.state = state.value;
  if (lga.value) query.lga = lga.value;
  if (ward.value) query.ward = ward.value;
  if (pu.value) query.pu = pu.value;
  if (desk.value) query.desk = desk.value;
  if (source.value) query.source = source.value;
  if (!autoRefresh.value) query.live = "0";
  void router.replace({ query });
});
watch([status, severity, desk, source], () => void refresh());

const inState = (r: InspectionAlert) => !state.value || r.state === state.value;
const inLga = (r: InspectionAlert) => inState(r) && (!lga.value || r.lga === lga.value);
const inWard = (r: InspectionAlert) => inLga(r) && (!ward.value || r.ward === ward.value);
const stateOptions = computed(() => [...new Set(rows.value.map((r) => r.state).filter(Boolean))].sort());
const lgaOptions = computed(() => [...new Set(rows.value.filter(inState).map((r) => r.lga).filter(Boolean))].sort());
const wardOptions = computed(() => [...new Set(rows.value.filter(inLga).map((r) => r.ward).filter(Boolean))].sort());
const puOptions = computed(() => {
  const seen = new Map<string, string>();
  for (const r of rows.value.filter(inWard)) seen.set(r.code, r.polling_unit_name);
  return [...seen].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
});
const contestOptions = computed(() => {
  const seen = new Map<string, string>();
  for (const r of rows.value) if (r.contest) seen.set(r.contest, r.contest_label || r.contest);
  return [...seen].map(([code, label]) => ({ code, label }));
});
const inContest = (r: InspectionAlert) => !contest.value || (contest.value === "unit" ? !r.contest : r.contest === contest.value);
const visible = computed(() => rows.value.filter((r) => inWard(r) && inContest(r) && (!pu.value || r.code === pu.value)));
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
const counts = computed(() => ({
  critical: visible.value.filter((r) => r.severity === "critical" && r.status === "open").length,
  warning: visible.value.filter((r) => r.severity === "warning" && r.status === "open").length,
  units: new Set(visible.value.filter((r) => r.status === "open").map((r) => r.code)).size,
}));

/** Ids already seen, so only alerts that are new since the last refresh ring. */
let seen: Set<string> | null = null;

function ring(fresh: InspectionAlert[]) {
  if (!desktopAlerts.value || !fresh.length || typeof Notification === "undefined") return;
  if (Notification.permission === "granted") {
    const first = fresh[0];
    new Notification(fresh.length === 1 ? `Critical · ${first.polling_unit_name}` : `${fresh.length} new critical alerts`, {
      body: fresh.length === 1 ? first.message : fresh.map((a) => `${a.polling_unit_name}: ${a.message}`).slice(0, 3).join("\n"),
      tag: "situation-alerts",
    });
  }
  try {
    // A short double beep, so a busy situation room hears it.
    const ctx = new AudioContext();
    [0, 0.25].forEach((at) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.15, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.2);
    });
  } catch {
    // Audio is a nicety.
  }
}

async function refresh() {
  loadError.value = "";
  try {
    const data = await loadAlerts({ status: status.value, severity: severity.value, desk: desk.value, source: source.value });
    if (seen && status.value !== "acknowledged") {
      ring(data.filter((a) => a.severity === "critical" && a.status === "open" && !seen!.has(a.id)));
    }
    seen = new Set([...(seen ?? []), ...data.map((a) => a.id)]);
    rows.value = data;
    lastLoaded.value = new Date();
  } catch (e: unknown) {
    const code = (e as { statusCode?: number })?.statusCode;
    loadError.value = code === 401 || code === 403 ? "Your session can't read alerts. Sign in again." : "Could not load alerts.";
  } finally {
    loading.value = false;
  }
}

async function toggleDesktopAlerts() {
  if (desktopAlerts.value) {
    desktopAlerts.value = false;
    return;
  }
  if (typeof Notification !== "undefined" && Notification.permission === "default") {
    await Notification.requestPermission();
  }
  desktopAlerts.value = true;
}

async function acknowledge(alert: InspectionAlert) {
  acking.value = alert.id;
  ackError.value = { ...ackError.value, [alert.id]: "" };
  try {
    const updated = await acknowledgeAlert(alert.id, notes.value[alert.id] || "");
    rows.value = status.value === "open" ? rows.value.filter((r) => r.id !== alert.id) : rows.value.map((r) => (r.id === alert.id ? updated : r));
  } catch (e: unknown) {
    const code = (e as { statusCode?: number })?.statusCode;
    ackError.value = {
      ...ackError.value,
      [alert.id]: code === 404 ? "Already handled by someone else. Refreshing." : "Could not acknowledge. Try again.",
    };
    if (code === 404) void refresh();
  } finally {
    acking.value = null;
  }
}

function formatWhen(iso: string | null) {
  if (!iso) return "—";
  try {
    return `${new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" })} WAT`;
  } catch {
    return iso;
  }
}

function notifiedText(a: InspectionAlert) {
  if (!a.notified_at) return "Notifying coordinators…";
  if (!a.notified_recipients) return "No coordinator assigned to this ward or LGA";
  const parts = [`${a.notified_push ?? 0} push`];
  if (a.severity === "critical") parts.push(`${a.notified_sms ?? 0} SMS`);
  return `Coordinators notified: ${parts.join(", ")}`;
}

let timer: ReturnType<typeof setInterval> | null = null;
watch(
  autoRefresh,
  (on) => {
    if (timer) clearInterval(timer);
    timer = on && import.meta.client ? setInterval(() => void refresh(), REFRESH_MS) : null;
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
});

onMounted(() => {
  if (!requireAdmin(route.fullPath)) return;
  activeTab.value = "votes";
  void loadConfig()
    .then((c) => {
      config.value = c;
      // A desk officer lands on their own desk unless the link says otherwise.
      if (!route.query.desk && c.my_desk) desk.value = c.my_desk;
      else void refresh();
    })
    .catch(() => void refresh());
});

useHead(() => ({ title: counts.value.critical ? `(${counts.value.critical}) Desk alerts` : "Desk alerts" }));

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
      <NuxtLink to="/admin/situation" class="rounded-lg px-1.5 py-1 font-semibold text-primary hover:bg-surface-container-low">
        Election day · Unit status
      </NuxtLink>
      <span class="material-symbols-outlined text-[14px]">chevron_right</span>
      <span class="px-1.5 font-semibold text-on-surface">Desk alerts</span>
    </nav>

    <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p :class="capsLabel">Situation room</p>
        <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">Desk alerts</h1>
        <p class="mt-1 max-w-2xl text-sm text-outline">
          Raised automatically by the <NuxtLink to="/admin/situation/rules" class="font-semibold text-primary hover:underline">rule set</NuxtLink>
          from agents' unit status reports and pre-voting inspections, and routed to the desk that owns the rule:
          security rules to the security desk, BVAS and conduct rules to the legal desk. Status alerts resolve
          themselves when the condition clears. Coordinators get a push for each new alert and an SMS for critical ones.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold"
          :class="desktopAlerts ? 'bg-deep-navy text-pure-white' : 'bg-surface-container text-on-surface hover:bg-surface-container-high'"
          :aria-pressed="desktopAlerts"
          title="Desktop notification and a beep for each new critical alert while this page is open"
          @click="toggleDesktopAlerts"
        >
          <span class="material-symbols-outlined text-[18px]">{{ desktopAlerts ? "notifications_active" : "notifications_off" }}</span>
          {{ desktopAlerts ? "Sound on" : "Sound off" }}
        </button>
        <button
          type="button"
          class="inline-flex h-10 items-center gap-2 rounded-xl bg-surface-container px-4 text-sm font-semibold text-on-surface hover:bg-surface-container-high"
          @click="refresh"
        >
          <span class="material-symbols-outlined text-[18px]">refresh</span>
          Refresh
        </button>
      </div>
    </div>

    <div class="flex flex-wrap gap-2" role="tablist" aria-label="Desk">
      <button
        v-for="[id, label] in [['', 'All desks'], ...Object.entries(config?.desks || { security: 'Security desk', legal: 'Legal desk', operations: 'Field operations desk' })]"
        :key="id"
        type="button"
        role="tab"
        :aria-selected="desk === id"
        class="h-10 rounded-xl px-4 text-sm font-semibold"
        :class="desk === id ? 'bg-deep-navy text-pure-white' : 'bg-surface-container text-on-surface hover:bg-surface-container-high'"
        @click="desk = id"
      >
        {{ label }}<template v-if="config?.my_desk === id && id"> (mine)</template>
      </button>
    </div>

    <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <button
        type="button"
        :class="[card, severity === 'critical' ? 'ring-2 ring-error' : '']"
        class="p-4 text-left transition hover:bg-error/5"
        :aria-pressed="severity === 'critical'"
        @click="severity = severity === 'critical' ? '' : 'critical'"
      >
        <p :class="capsLabel">Open critical</p>
        <p class="mt-1 font-headline-md text-2xl font-bold" :class="counts.critical ? 'text-error' : 'text-on-surface'">
          {{ counts.critical.toLocaleString() }}
        </p>
      </button>
      <button
        type="button"
        :class="[card, severity === 'warning' ? 'ring-2 ring-amber-500' : '']"
        class="p-4 text-left transition hover:bg-amber-500/5"
        :aria-pressed="severity === 'warning'"
        @click="severity = severity === 'warning' ? '' : 'warning'"
      >
        <p :class="capsLabel">Open warnings</p>
        <p class="mt-1 font-headline-md text-2xl font-bold" :class="counts.warning ? 'text-amber-700 dark:text-amber-300' : 'text-on-surface'">
          {{ counts.warning.toLocaleString() }}
        </p>
      </button>
      <div :class="card" class="p-4">
        <p :class="capsLabel">Units affected</p>
        <p class="mt-1 font-headline-md text-2xl font-bold text-on-surface">{{ counts.units.toLocaleString() }}</p>
      </div>
    </div>

    <div :class="card" class="flex flex-wrap items-end gap-3 p-4">
      <label class="flex min-w-[10rem] flex-1 flex-col gap-1">
        <span :class="capsLabel">Status</span>
        <select v-model="status" class="ui-input">
          <option value="open">Open</option>
          <option value="acknowledged">Acknowledged</option>
          <option value="resolved">Resolved (condition cleared)</option>
          <option value="superseded">Replaced by a correction</option>
          <option value="all">All</option>
        </select>
      </label>
      <label class="flex min-w-[10rem] flex-1 flex-col gap-1">
        <span :class="capsLabel">Severity</span>
        <select v-model="severity" class="ui-input">
          <option value="">Critical and warnings</option>
          <option value="critical">Critical only</option>
          <option value="warning">Warnings only</option>
        </select>
      </label>
      <label v-if="contestOptions.length || contest" class="flex min-w-[10rem] flex-1 flex-col gap-1">
        <span :class="capsLabel">Election</span>
        <select v-model="contest" class="ui-input">
          <option value="">All elections</option>
          <option value="unit">Whole unit (not one election)</option>
          <option v-for="c in contestOptions" :key="c.code" :value="c.code">{{ c.label }}</option>
        </select>
      </label>
      <label class="flex min-w-[10rem] flex-1 flex-col gap-1">
        <span :class="capsLabel">Source</span>
        <select v-model="source" class="ui-input">
          <option value="">Unit status and inspections</option>
          <option value="status">Unit status</option>
          <option value="inspection">Pre-voting inspection</option>
          <option value="witness">Witness statements</option>
        </select>
      </label>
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
      <label class="flex h-10 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm text-on-surface">
        <input v-model="autoRefresh" type="checkbox" class="h-4 w-4" />
        Update every 30 s
      </label>
      <p class="h-10 self-end text-xs leading-10 text-outline" aria-live="polite">
        <template v-if="lastLoaded">Updated {{ lastLoaded.toLocaleTimeString() }}</template>
      </p>
    </div>

    <div v-if="loading && !rows.length" :class="card" class="space-y-3 p-6" role="status" aria-label="Loading alerts">
      <div v-for="n in 4" :key="n" class="h-12 animate-pulse rounded-lg bg-surface-container-high" />
    </div>

    <div v-else-if="loadError" :class="card" class="flex flex-col items-center gap-3 p-10 text-center">
      <span class="material-symbols-outlined text-[36px] text-outline">error</span>
      <p class="text-sm text-on-surface">{{ loadError }}</p>
      <button type="button" class="h-10 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white" @click="refresh">
        Try again
      </button>
    </div>

    <div v-else-if="!visible.length" :class="card" class="p-10 text-center text-sm text-outline">
      {{ status === "open" ? "No open alerts. Inspections so far found nothing that needs action." : "No alerts match these filters." }}
    </div>

    <ul v-else :class="card" class="divide-y divide-outline-variant/20 overflow-hidden">
      <li
        v-for="a in visible"
        :key="a.id"
        class="flex flex-wrap items-start justify-between gap-4 border-l-4 px-5 py-4"
        :class="a.severity === 'critical' ? 'border-error bg-error/[0.03]' : 'border-amber-500 bg-amber-500/[0.03]'"
      >
        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
            <span
              class="rounded-full px-2 py-0.5"
              :class="a.severity === 'critical' ? 'bg-error text-pure-white' : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'"
            >
              {{ a.severity === "critical" ? "Critical" : "Warning" }}
            </span>
            <span v-if="a.contest_label" class="rounded-full bg-deep-navy px-2 py-0.5 text-pure-white">{{ a.contest_label }}</span>
            <span class="text-on-surface">{{ a.rule_name }}</span>
            <span class="text-outline">· {{ a.rule_id }} · {{ a.desk_label }}</span>
            <span v-if="a.status !== 'open'" class="rounded-full bg-surface-container-high px-2 py-0.5 text-outline">
              {{ a.status === "acknowledged" ? "Acknowledged" : a.status === "resolved" ? "Resolved" : "Replaced by a correction" }}
            </span>
          </p>
          <p class="mt-1 text-sm font-medium text-on-surface">{{ a.message }}</p>
          <p class="mt-0.5 text-xs text-outline">
            <NuxtLink :to="a.source === 'inspection' ? inspectionPath(a.code) : `/admin/situation?unit=${encodeURIComponent(a.code)}${a.day ? `&day=${a.day}` : ''}`" class="font-semibold text-primary hover:underline">{{ a.polling_unit_name }}</NuxtLink>
            · {{ a.code }} · {{ a.ward }}, {{ a.lga }}<template v-if="a.agent_name"> · {{ a.agent_name }}</template>
          </p>
          <p class="mt-0.5 text-[11px] text-outline">{{ formatWhen(a.created_at) }} · {{ notifiedText(a) }}</p>
          <p v-if="a.status === 'acknowledged'" class="mt-1 text-xs text-on-surface">
            Acknowledged by {{ a.acknowledged_by }} {{ formatWhen(a.acknowledged_at) }}<template v-if="a.acknowledge_note">: “{{ a.acknowledge_note }}”</template>
          </p>
        </div>
        <form v-if="a.status === 'open'" class="flex w-full flex-col gap-1.5 sm:w-72" @submit.prevent="acknowledge(a)">
          <label class="sr-only" :for="`note-${a.id}`">Action taken</label>
          <input
            :id="`note-${a.id}`"
            v-model="notes[a.id]"
            type="text"
            maxlength="500"
            class="ui-input"
            placeholder="Action taken (optional)"
          />
          <button
            type="submit"
            class="h-9 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white disabled:opacity-60"
            :disabled="acking === a.id"
          >
            {{ acking === a.id ? "Saving…" : "Acknowledge" }}
          </button>
          <p v-if="ackError[a.id]" class="text-xs text-error" role="alert">{{ ackError[a.id] }}</p>
        </form>
      </li>
    </ul>
  </div>
</template>
