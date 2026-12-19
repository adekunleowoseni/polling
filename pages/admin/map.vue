<script setup lang="ts">
import type { WebMapMarker } from "~/composables/useMapPollingUnits";
import { apiError, ATTENDANCE_LABELS, todayWat, watTime, type MapPin, type MapUnitDetail, type MapView } from "~/composables/useFieldOps";

definePageMeta({ layout: "admin" });

const route = useRoute();
const router = useRouter();
const { requireAdmin } = useAdminAuth();
const { loadMapView, loadMapUnit, setUnitLocation, resetUnitLocation } = useFieldOps();
const { activeTab, setTab } = useAdminShell();

const lga = ref(String(route.query.lga || ""));
const ward = ref(String(route.query.ward || ""));
const day = ref(String(route.query.day || todayWat()));
const view = ref<MapView | null>(null);
const loading = ref(true);
const loadError = ref("");

const selected = ref<string | null>(String(route.query.unit || "") || null);
const detail = ref<MapUnitDetail | null>(null);
const detailError = ref("");
const moving = ref(false);
const draft = ref<{ lat: number; lng: number } | null>(null);
const saving = ref(false);

watch([lga, ward, day, selected], () => {
  const query: Record<string, string> = {};
  if (lga.value) query.lga = lga.value;
  if (ward.value) query.ward = ward.value;
  if (day.value !== todayWat()) query.day = day.value;
  if (selected.value) query.unit = selected.value;
  void router.replace({ query });
});
watch([lga, ward, day], () => void refresh());
watch(selected, (code) => {
  moving.value = false;
  draft.value = null;
  if (code) void openUnit(code);
  else detail.value = null;
});

function pinColor(p: MapPin) {
  if (p.open_alerts) return "#BA1A1A";
  if (p.attendance === "late") return "#D97706";
  if (p.phase_label) return "#92D80A";
  if (p.attendance) return "#2E7D32";
  if (p.registered) return "#FF387F";
  return "#78767C";
}

const markers = computed<WebMapMarker[]>(() => {
  const v = view.value;
  if (!v) return [];
  if (v.level !== "ward") {
    return v.bubbles.map((b) => ({
      id: `area:${b.key}`,
      lat: b.lat,
      lng: b.lng,
      title: b.label,
      subtitle: `${b.registered}/${b.units} units · ${b.present} present · ${b.open_alerts} alerts`,
      kind: "bubble",
      label: String(b.units),
      color: b.open_alerts ? "#BA1A1A" : b.registered ? "#FF387F" : "#222230",
    }));
  }
  const pins: WebMapMarker[] = v.pins.map((p) => ({
    id: `unit:${p.code}`,
    lat: selected.value === p.code && draft.value ? draft.value.lat : p.lat,
    lng: selected.value === p.code && draft.value ? draft.value.lng : p.lng,
    title: p.name,
    subtitle: p.code,
    kind: "unit",
    color: selected.value === p.code ? "#222230" : pinColor(p),
  }));
  return pins;
});

const center = computed(() => ({ lat: view.value?.center_lat ?? 7.155, lng: view.value?.center_lng ?? 3.345 }));
const totals = computed(() => {
  const v = view.value;
  if (!v) return null;
  if (v.level === "ward") {
    return {
      units: v.pins.length,
      registered: v.pins.filter((p) => p.registered).length,
      present: v.pins.filter((p) => p.attendance).length,
      alerts: v.pins.reduce((n, p) => n + p.open_alerts, 0),
    };
  }
  return v.bubbles.reduce(
    (t, b) => ({ units: t.units + b.units, registered: t.registered + b.registered, present: t.present + b.present, alerts: t.alerts + b.open_alerts }),
    { units: 0, registered: 0, present: 0, alerts: 0 },
  );
});

async function refresh() {
  loading.value = true;
  loadError.value = "";
  try {
    view.value = await loadMapView({ lga: lga.value, ward: lga.value ? ward.value : "", day: day.value });
  } catch (e) {
    loadError.value = apiError(e, "Could not load the map.");
  } finally {
    loading.value = false;
  }
}

async function openUnit(code: string) {
  detailError.value = "";
  try {
    detail.value = await loadMapUnit(code);
  } catch (e) {
    detail.value = null;
    detailError.value = apiError(e, "Could not load this polling unit.");
  }
}

function onMarker(id: string) {
  if (moving.value) return;
  const [kind, key] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  if (kind === "area") {
    if (!lga.value) lga.value = key;
    else ward.value = key;
    selected.value = null;
  } else {
    selected.value = key;
  }
}

function onMapClick(point: { lat: number; lng: number }) {
  if (moving.value) draft.value = point;
}

async function saveLocation() {
  if (!selected.value || !draft.value) return;
  saving.value = true;
  try {
    detail.value = await setUnitLocation(selected.value, draft.value.lat, draft.value.lng);
    moving.value = false;
    draft.value = null;
    await refresh();
  } catch (e) {
    detailError.value = apiError(e, "Could not save the location.");
  } finally {
    saving.value = false;
  }
}

async function resetLocation() {
  if (!selected.value) return;
  saving.value = true;
  try {
    detail.value = await resetUnitLocation(selected.value);
    await refresh();
  } catch (e) {
    detailError.value = apiError(e, "Could not reset the location.");
  } finally {
    saving.value = false;
  }
}

function goState() {
  lga.value = "";
  ward.value = "";
  selected.value = null;
}
function goLga() {
  ward.value = "";
  selected.value = null;
}

const SOURCE_LABELS: Record<string, string> = {
  catalog: "Approximate (computed from the ward)",
  admin: "Confirmed by an admin",
  attendance: "From the agent's check-in GPS",
};
function stateText(v: unknown) {
  return v === true ? "Yes" : v === false ? "No" : v == null ? "—" : String(v);
}

onMounted(() => {
  if (!requireAdmin(route.fullPath)) return;
  activeTab.value = "overview";
  void refresh();
  if (selected.value) void openUnit(selected.value);
});

useHead({ title: "Field turf map" });
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
</script>

<template>
  <div class="flex h-[calc(100vh-4rem)] flex-col">
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant/30 bg-surface-container-lowest px-4 py-3 sm:px-6">
      <div class="min-w-0">
        <nav class="flex flex-wrap items-center gap-1 text-xs text-outline" aria-label="Breadcrumb">
          <button type="button" class="rounded px-1 font-semibold text-primary hover:underline" @click="setTab('overview')">Overview</button>
          <span class="material-symbols-outlined text-[14px]">chevron_right</span>
          <button type="button" class="rounded px-1 font-semibold" :class="lga ? 'text-primary hover:underline' : 'text-on-surface'" @click="goState">Ogun State</button>
          <template v-if="lga">
            <span class="material-symbols-outlined text-[14px]">chevron_right</span>
            <button type="button" class="rounded px-1 font-semibold" :class="ward ? 'text-primary hover:underline' : 'text-on-surface'" @click="goLga">{{ lga }}</button>
          </template>
          <template v-if="ward">
            <span class="material-symbols-outlined text-[14px]">chevron_right</span>
            <span class="px-1 font-semibold text-on-surface">{{ ward }}</span>
          </template>
        </nav>
        <h1 class="font-headline-md text-lg font-bold text-primary">Field turf &amp; live deployment</h1>
      </div>
      <div class="flex flex-wrap items-center gap-3 text-xs">
        <template v-if="totals">
          <span><span class="font-bold text-on-surface">{{ totals.registered }}</span>/{{ totals.units }} units set up</span>
          <span><span class="font-bold text-on-surface">{{ totals.present }}</span> agents present</span>
          <span :class="totals.alerts ? 'font-bold text-error' : ''">{{ totals.alerts }} open alerts</span>
        </template>
        <input v-model="day" type="date" class="ui-input h-9 w-auto" aria-label="Day" />
        <button type="button" class="inline-flex h-9 items-center gap-1 rounded-lg bg-surface-container px-3 font-semibold" @click="refresh">
          <span class="material-symbols-outlined text-[16px]">refresh</span>Refresh
        </button>
      </div>
    </div>

    <div class="relative flex min-h-0 flex-1">
      <div class="relative min-w-0 flex-1">
        <GoogleMapPanel
          class="absolute inset-0"
          :center="center"
          :zoom="lga ? (ward ? 14 : 11) : 9"
          :markers="markers"
          :loading="loading"
          :fit-to-markers="!moving"
          @marker-click="onMarker"
          @map-click="onMapClick"
        />
        <div class="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap gap-x-3 gap-y-1 rounded-xl bg-deep-navy/85 px-3 py-2 text-[11px] text-pure-white">
          <template v-if="view?.level === 'ward'">
            <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-[#BA1A1A]" />Alerts</span>
            <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-action-green" />Reporting</span>
            <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-[#D97706]" />Agent late</span>
            <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-[#2E7D32]" />Agent present</span>
            <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-electric-pink" />Set up</span>
            <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-outline" />Catalog only</span>
          </template>
          <span v-else>Numbers are polling units. Click a circle to zoom into its {{ lga ? "ward" : "LGA" }}.</span>
        </div>
        <p v-if="moving" class="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full bg-deep-navy px-4 py-2 text-xs font-semibold text-pure-white shadow-lg">
          Click the map where the polling unit really is
        </p>
        <p v-if="loadError" class="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-lg bg-error px-3 py-2 text-xs text-pure-white">{{ loadError }}</p>
      </div>

      <aside v-if="selected" class="z-20 flex w-full max-w-sm flex-col overflow-y-auto border-l border-outline-variant/30 bg-surface-container-lowest" aria-label="Polling unit details">
        <div class="flex items-start justify-between gap-2 border-b border-outline-variant/30 p-4">
          <div class="min-w-0">
            <p :class="capsLabel">Polling unit</p>
            <h2 class="font-headline-md text-base font-bold text-primary">{{ detail?.name || selected }}</h2>
            <p v-if="detail" class="text-xs text-outline">{{ detail.code }} · {{ detail.ward }}, {{ detail.lga }}</p>
          </div>
          <button type="button" class="rounded-lg p-1 text-outline hover:bg-surface-container" aria-label="Close" @click="selected = null">
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>
        <p v-if="detailError" class="m-4 rounded-lg bg-error/10 p-3 text-xs text-error">{{ detailError }}</p>
        <div v-if="detail" class="flex flex-col gap-4 p-4 text-sm">
          <div v-if="!detail.in_scope" class="rounded-lg bg-surface-container-low p-3 text-xs text-outline">
            Not one of your organization's polling units, so only its catalog details are shown.
          </div>
          <template v-else>
            <div class="grid grid-cols-2 gap-2 text-xs">
              <div class="rounded-lg bg-surface-container-low p-2.5"><p :class="capsLabel">Agent</p><p class="mt-0.5 font-semibold">{{ detail.agent_name || "—" }}</p><p v-if="detail.agent_phone" class="text-outline">{{ detail.agent_phone }}</p></div>
              <div class="rounded-lg bg-surface-container-low p-2.5"><p :class="capsLabel">Attendance</p>
                <p class="mt-0.5 font-semibold" :class="detail.attendance?.status === 'late' ? 'text-amber-700 dark:text-amber-300' : detail.attendance ? 'text-action-green' : 'text-outline'">
                  {{ detail.attendance ? `${ATTENDANCE_LABELS[detail.attendance.status]} · ${watTime(detail.attendance.received_at)}` : "Not checked in" }}
                </p>
                <p v-if="detail.attendance?.distance_m != null" class="text-outline">{{ Math.round(detail.attendance.distance_m) }} m from the unit</p>
              </div>
              <div class="rounded-lg bg-surface-container-low p-2.5"><p :class="capsLabel">Now</p><p class="mt-0.5 font-semibold">{{ detail.phase_label || "No report yet" }}</p><p class="text-outline">Last report {{ watTime(detail.last_event_at) }}</p></div>
              <div class="rounded-lg bg-surface-container-low p-2.5"><p :class="capsLabel">BVAS present / working</p><p class="mt-0.5 font-semibold">{{ stateText(detail.states.bvas_present) }} / {{ stateText(detail.states.bvas_working) }}</p></div>
            </div>
            <div v-if="detail.alerts.length">
              <p :class="capsLabel">Open alerts</p>
              <ul class="mt-1 space-y-1 text-xs">
                <li v-for="(a, i) in detail.alerts" :key="i" class="rounded-lg border-l-4 px-2 py-1.5" :class="a.severity === 'critical' ? 'border-error bg-error/5' : 'border-amber-500 bg-amber-500/5'">{{ a.message }}</li>
              </ul>
            </div>
            <NuxtLink :to="`/admin/situation?unit=${encodeURIComponent(detail.code)}`" class="text-xs font-semibold text-primary hover:underline">Open the full timeline →</NuxtLink>
          </template>

          <div class="rounded-lg border border-outline-variant/40 p-3">
            <p :class="capsLabel">Location</p>
            <p class="mt-0.5 text-xs">{{ SOURCE_LABELS[detail.location_source] || detail.location_source }}<template v-if="detail.location_updated_by"> · {{ detail.location_updated_by }}</template></p>
            <p class="font-mono text-[11px] text-outline">{{ (draft?.lat ?? detail.lat).toFixed(6) }}, {{ (draft?.lng ?? detail.lng).toFixed(6) }}</p>
            <div v-if="detail.can_edit_location" class="mt-2 flex flex-wrap gap-2">
              <template v-if="!moving">
                <button type="button" class="h-9 rounded-lg bg-deep-navy px-3 text-xs font-semibold text-pure-white" @click="moving = true">Move pin</button>
                <button v-if="detail.location_source !== 'catalog'" type="button" class="h-9 rounded-lg bg-surface-container px-3 text-xs font-semibold" :disabled="saving" @click="resetLocation">Reset to computed</button>
              </template>
              <template v-else>
                <button type="button" class="h-9 rounded-lg bg-electric-pink px-3 text-xs font-semibold text-pure-white disabled:opacity-50" :disabled="!draft || saving" @click="saveLocation">{{ saving ? "Saving…" : "Save location" }}</button>
                <button type="button" class="h-9 rounded-lg bg-surface-container px-3 text-xs font-semibold" @click="moving = false; draft = null">Cancel</button>
              </template>
            </div>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
