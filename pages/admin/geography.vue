<script setup lang="ts">
import { apiError, DISTRICT_LABELS, type DistrictKind, type GeoDistrict, type GeoLga, type WardUnits } from "~/composables/useFieldOps";

definePageMeta({ layout: "admin" });

const route = useRoute();
const { requireAdmin, isSuperAdmin, isOrgManager } = useAdminAuth();
const canManage = computed(() => isSuperAdmin.value || isOrgManager.value);
const ops = useFieldOps();
const { activeTab, setTab } = useAdminShell();

const lgas = ref<GeoLga[]>([]);
const loading = ref(true);
const error = ref("");
const message = ref("");
const busy = ref(false);
const open = ref<string | null>(null);
const newLga = ref("");
const newWard = ref<Record<string, string>>({});
const search = ref("");
// Polling units of the ward that is open ("lga|ward").
const openWard = ref<string | null>(null);
const wardUnits = ref<WardUnits | null>(null);
const unitsLoading = ref(false);
const newUnit = reactive({ code: "", name: "" });
const showRemoved = ref(false);
// Election districts of the LGA being edited.
const districts = reactive({ lga: "", senatorial: "", federal: "", seats: "" });
function editDistricts(l: GeoLga) {
  if (!districtList.value) void loadDistricts();
  districts.lga = l.name;
  districts.senatorial = l.senatorial_district || "";
  districts.federal = l.federal_constituency || "";
  districts.seats = l.state_constituency_options.join(", ");
}
function saveDistricts() {
  const seats = districts.seats.split(",").map((s) => s.trim()).filter(Boolean);
  void run(
    () => ops.setDistricts(districts.lga, { senatorial_district: districts.senatorial.trim(), federal_constituency: districts.federal.trim(), state_constituencies: seats }),
    `Election districts saved for ${districts.lga}.`,
  ).then(() => {
    if (!error.value) districts.lga = "";
  });
}
// Election districts: each senatorial district / constituency with its LGAs, renamable everywhere.
const districtList = ref<Record<DistrictKind, GeoDistrict[]> | null>(null);
const districtKind = ref<DistrictKind>("senatorial_district");
const showDistricts = ref(false);
async function loadDistricts() {
  try {
    districtList.value = await ops.loadDistricts();
  } catch (e) {
    error.value = apiError(e, "Could not load the election districts.");
  }
}
async function renameDistrict(name: string) {
  const label = DISTRICT_LABELS[districtKind.value].replace(/s$/, "").toLowerCase();
  const next = prompt(`New name for the ${label} "${name}"`, name)?.trim();
  if (!next || next === name) return;
  error.value = "";
  busy.value = true;
  try {
    districtList.value = await ops.renameDistrict(districtKind.value, name, next);
    lgas.value = await ops.loadGeo();
    message.value = `Renamed to ${next}. LGAs, wards and results already sent follow the new name.`;
  } catch (e) {
    error.value = apiError(e, "Could not rename.");
  } finally {
    busy.value = false;
  }
}
function openLga(name: string) {
  open.value = name;
  search.value = "";
  const l = lgas.value.find((x) => x.name === name);
  if (l) editDistricts(l);
}
watch(lgas, () => {
  if (showDistricts.value) void loadDistricts();
});

function setSeat(l: GeoLga, ward: string, seat: string) {
  void run(() => ops.setWardSeat(l.name, ward, seat || null), seat ? `${ward} votes in ${seat}.` : `${ward} has no seat set.`);
}
const unassignedTotal = computed(() => lgas.value.reduce((n, l) => n + (l.state_constituency_options.length > 1 ? l.unassigned_wards : 0), 0));

async function toggleWard(l: GeoLga, ward: string) {
  const key = `${l.name}|${ward}`;
  if (openWard.value === key) {
    openWard.value = null;
    wardUnits.value = null;
    return;
  }
  openWard.value = key;
  wardUnits.value = null;
  newUnit.code = "";
  newUnit.name = "";
  showRemoved.value = false;
  unitsLoading.value = true;
  try {
    wardUnits.value = await ops.wardUnits(l.name, ward);
  } catch (e) {
    error.value = apiError(e, "Could not load the polling units.");
  } finally {
    unitsLoading.value = false;
  }
}

async function runUnits(action: () => Promise<WardUnits>, done: string) {
  error.value = "";
  message.value = "";
  busy.value = true;
  try {
    wardUnits.value = await action();
    message.value = done;
    lgas.value = await ops.loadGeo(); // unit counts per ward
  } catch (e) {
    error.value = apiError(e, "Could not save the change.");
  } finally {
    busy.value = false;
  }
}

function addUnit() {
  const w = wardUnits.value;
  if (!w || !newUnit.code.trim() || !newUnit.name.trim()) return;
  const code = newUnit.code.trim();
  void runUnits(() => ops.addUnit(w.lga, w.ward, code, newUnit.name.trim()), `${code} added.`).then(() => {
    if (!error.value) {
      newUnit.code = "";
      newUnit.name = "";
    }
  });
}

function renameUnit(code: string, current: string) {
  const w = wardUnits.value;
  if (!w) return;
  const name = prompt(`New name for ${code}`, current)?.trim();
  if (!name || name === current) return;
  void runUnits(() => ops.renameUnit(w.lga, w.ward, code, name), `${code} renamed.`);
}

function removeUnit(code: string, name: string) {
  const w = wardUnits.value;
  if (!w || !confirm(`Remove ${code} — ${name} from ${w.ward}? It can be restored later.`)) return;
  void runUnits(() => ops.removeUnit(w.lga, w.ward, code), `${code} removed.`);
}

function restoreUnit(code: string) {
  const w = wardUnits.value;
  if (w) void runUnits(() => ops.restoreUnit(w.lga, w.ward, code), `${code} restored.`);
}

const visible = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return lgas.value;
  return lgas.value.filter((l) => l.name.toLowerCase().includes(q) || l.wards.some((w) => w.name.toLowerCase().includes(q)));
});

async function run(action: () => Promise<GeoLga[]>, done: string) {
  error.value = "";
  message.value = "";
  busy.value = true;
  try {
    lgas.value = await action();
    message.value = done;
  } catch (e) {
    error.value = apiError(e, "Could not save the change.");
  } finally {
    busy.value = false;
  }
}

function renameLga(l: GeoLga) {
  const name = prompt(`New name for ${l.name}`, l.name)?.trim();
  if (!name || name === l.name) return;
  if (!confirm(`Rename "${l.name}" to "${name}"? Every unit, agent, voter and report in it is updated; "${l.name}" keeps working in imports.`)) return;
  void run(() => ops.updateLga(l.name, { name }), `Renamed to ${name}.`).then(() => {
    if (open.value === l.name) open.value = name;
  });
}

function renameWard(l: GeoLga, ward: string) {
  const name = prompt(`New name for ${ward} (${l.name})`, ward)?.trim();
  if (!name || name === ward) return;
  if (!confirm(`Rename ward "${ward}" to "${name}"? Records in it are updated; the old name keeps working in imports.`)) return;
  void run(() => ops.renameWard(l.name, ward, name), `Renamed to ${name}.`);
}

function move(l: GeoLga, delta: number) {
  const index = lgas.value.findIndex((x) => x.name === l.name);
  const other = lgas.value[index + delta];
  if (!other) return;
  void run(async () => {
    await ops.updateLga(l.name, { sort_order: other.sort_order });
    return ops.updateLga(other.name, { sort_order: l.sort_order });
  }, "Order saved.");
}

function removeLga(l: GeoLga) {
  if (confirm(`Remove ${l.name}?`)) void run(() => ops.deleteLga(l.name), `${l.name} removed.`);
}

function removeWard(l: GeoLga, ward: string) {
  if (confirm(`Remove ward ${ward} from ${l.name}?`)) void run(() => ops.deleteWard(l.name, ward), `${ward} removed.`);
}

function inUse(n: { registered_units: number; agents: number; voters: number }) {
  return n.registered_units + n.agents + n.voters > 0;
}

onMounted(async () => {
  if (!requireAdmin(route.fullPath)) return;
  activeTab.value = "overview";
  try {
    lgas.value = await ops.loadGeo();
  } catch (e) {
    error.value = apiError(e, "Could not load LGAs and wards.");
  } finally {
    loading.value = false;
  }
});

useHead({ title: "LGAs, wards and polling units" });
const card = "rounded-2xl bg-surface-container-lowest shadow-sm";
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
const iconBtn = "rounded-lg p-1 text-outline hover:bg-surface-container disabled:opacity-40";
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <nav class="flex flex-wrap items-center gap-1 text-xs text-outline" aria-label="Breadcrumb">
      <button type="button" class="rounded-lg px-1.5 py-1 font-semibold text-primary hover:bg-surface-container-low" @click="setTab('overview')">Overview</button>
      <span class="material-symbols-outlined text-[14px]">chevron_right</span>
      <span class="px-1.5 font-semibold text-on-surface">LGAs, wards and polling units</span>
    </nav>

    <div>
      <p :class="capsLabel">Geography · Ogun State</p>
      <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">LGAs, wards and polling units</h1>
      <p class="mt-1 max-w-3xl text-sm text-outline">
        Shared by every organization. You can add LGAs, wards and polling units. Renaming or removing something used by
        another organization's agents needs the platform super admin. Renames carry into every stored record and the old
        name keeps working in imports. Nothing can be removed while units, agents or voters still use it.
      </p>
    </div>

    <p v-if="!canManage" class="rounded-xl bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">Only super admins and organization admins manage LGAs, wards and polling units.</p>

    <template v-else>
      <div :class="card" class="flex flex-wrap items-end gap-3 p-4">
        <form class="flex flex-1 flex-wrap items-end gap-2" @submit.prevent="newLga.trim() && run(() => ops.addLga(newLga.trim()), `${newLga.trim()} added.`).then(() => (newLga = ''))">
          <label class="flex min-w-[14rem] flex-1 flex-col gap-1"><span :class="capsLabel">New LGA</span><input v-model="newLga" type="text" maxlength="80" class="ui-input h-10" placeholder="LGA name" /></label>
          <button type="submit" class="h-10 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white disabled:opacity-50" :disabled="busy || !newLga.trim()">Add LGA</button>
        </form>
        <label class="flex min-w-[12rem] flex-col gap-1"><span :class="capsLabel">Find</span><input v-model="search" type="search" class="ui-input h-10" placeholder="LGA or ward" /></label>
      </div>
      <div :class="card" class="p-4">
        <button type="button" class="flex w-full items-center justify-between text-left" :aria-expanded="showDistricts" @click="showDistricts = !showDistricts; showDistricts && !districtList && loadDistricts()">
          <span>
            <span class="font-semibold text-on-surface">Election districts</span>
            <span class="ml-2 text-xs text-outline">Senatorial districts, federal constituencies and House of Assembly seats</span>
          </span>
          <span class="material-symbols-outlined text-outline">{{ showDistricts ? "expand_less" : "expand_more" }}</span>
        </button>
        <div v-if="showDistricts" class="mt-3">
          <div class="flex flex-wrap gap-2" role="tablist">
            <button
              v-for="(label, k) in DISTRICT_LABELS"
              :key="k"
              type="button"
              role="tab"
              :aria-selected="districtKind === k"
              class="rounded-full px-3 py-1.5 text-xs font-semibold"
              :class="districtKind === k ? 'bg-deep-navy text-pure-white' : 'bg-surface-container text-on-surface'"
              @click="districtKind = k"
            >
              {{ label }} ({{ districtList?.[k]?.length ?? "…" }})
            </button>
          </div>
          <p class="mt-2 text-xs text-outline">
            Rename a district here (LGAs, wards and results already sent follow). To move an LGA to another district or create a new one,
            click the LGA and type the district's name under <em>Edit districts</em>.
          </p>
          <ul v-if="districtList" class="mt-3 divide-y divide-outline-variant/20 text-sm">
            <li v-for="d in districtList[districtKind]" :key="d.name" class="flex flex-wrap items-center gap-2 py-2">
              <span class="min-w-[12rem] font-semibold">{{ d.name }}</span>
              <span class="flex flex-1 flex-wrap gap-1">
                <button v-for="lga in d.lgas" :key="lga" type="button" class="rounded-full bg-surface-container px-2 py-0.5 text-xs hover:underline" @click="openLga(lga)">{{ lga }}</button>
                <button v-for="w in d.wards" :key="`${w.lga}|${w.ward}`" type="button" class="rounded-full border border-outline-variant px-2 py-0.5 text-xs hover:underline" @click="openLga(w.lga)">{{ w.ward }} ({{ w.lga }})</button>
                <span v-if="!d.lgas.length && !d.wards.length" class="text-xs text-outline">No LGA or ward yet</span>
              </span>
              <button type="button" :class="iconBtn" :disabled="busy" :aria-label="`Rename ${d.name}`" @click="renameDistrict(d.name)"><span class="material-symbols-outlined text-[16px]">edit</span></button>
            </li>
          </ul>
        </div>
      </div>
      <datalist id="senatorial-names"><option v-for="d in districtList?.senatorial_district || []" :key="d.name" :value="d.name" /></datalist>
      <datalist id="federal-names"><option v-for="d in districtList?.federal_constituency || []" :key="d.name" :value="d.name" /></datalist>
      <p v-if="unassignedTotal" class="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
        {{ unassignedTotal }} ward(s) in LGAs with two House of Assembly seats don't have their seat yet. Their House of Assembly
        results show as "Not assigned" until you pick the seat (open the LGA).
      </p>
      <p v-if="message" class="text-sm text-action-green" role="status">{{ message }}</p>
      <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>

      <div v-if="loading" :class="card" class="h-40 animate-pulse" />
      <ul v-else :class="card" class="divide-y divide-outline-variant/20 overflow-hidden">
        <li v-for="(l, i) in visible" :key="l.name">
          <div class="flex flex-wrap items-center gap-3 px-4 py-3">
            <button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left" :aria-expanded="open === l.name" @click="open = open === l.name ? null : l.name">
              <span class="material-symbols-outlined text-[18px] text-outline">{{ open === l.name ? "expand_more" : "chevron_right" }}</span>
              <span class="font-semibold text-on-surface">{{ l.name }}</span>
              <span class="text-xs text-outline">{{ l.wards.length }} wards · {{ l.polling_units }} units · {{ l.registered_units }} set up · {{ l.agents }} agents · {{ l.voters.toLocaleString() }} voters</span>
              <span v-if="l.former_names.length" class="text-[11px] text-outline">(formerly {{ l.former_names.join(", ") }})</span>
              <span v-if="l.state_constituency_options.length > 1 && l.unassigned_wards" class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                {{ l.unassigned_wards }} ward(s) need an Assembly seat
              </span>
            </button>
            <div class="flex items-center gap-1">
              <button type="button" :class="iconBtn" :disabled="busy || i === 0 || !!search" aria-label="Move up" @click="move(l, -1)"><span class="material-symbols-outlined text-[18px]">arrow_upward</span></button>
              <button type="button" :class="iconBtn" :disabled="busy || i === visible.length - 1 || !!search" aria-label="Move down" @click="move(l, 1)"><span class="material-symbols-outlined text-[18px]">arrow_downward</span></button>
              <button type="button" :class="iconBtn" :disabled="busy" :aria-label="`Rename ${l.name}`" @click="renameLga(l)"><span class="material-symbols-outlined text-[18px]">edit</span></button>
              <button type="button" :class="iconBtn" :disabled="busy || inUse(l)" :title="inUse(l) ? 'In use: move its units, agents and voters first' : ''" :aria-label="`Remove ${l.name}`" @click="removeLga(l)"><span class="material-symbols-outlined text-[18px]">delete</span></button>
            </div>
          </div>
          <div v-if="open === l.name" class="bg-surface-container-low/50 px-4 pb-4">
            <div class="mb-3 rounded-xl bg-surface-container-lowest p-3 text-sm">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p :class="capsLabel">Election districts</p>
                  <p class="mt-1">
                    Senate: <strong>{{ l.senatorial_district || "not set" }}</strong> · House of Reps: <strong>{{ l.federal_constituency || "not set" }}</strong> ·
                    House of Assembly: <strong>{{ l.state_constituency_options.join(" / ") || "not set" }}</strong>
                  </p>
                  <p v-if="l.state_constituency_options.length > 1" class="mt-1 text-[11px] text-outline">This LGA has {{ l.state_constituency_options.length }} Assembly seats: pick each ward's seat below.</p>
                </div>
                <button v-if="districts.lga !== l.name" type="button" class="rounded-lg bg-surface-container px-3 py-1.5 text-xs font-semibold text-primary" :disabled="busy" @click="editDistricts(l)">Edit districts</button>
              </div>
              <form v-if="districts.lga === l.name" class="mt-3 grid gap-2 sm:grid-cols-3" @submit.prevent="saveDistricts">
                <label class="flex flex-col gap-1"><span :class="capsLabel">Senatorial district</span><input v-model="districts.senatorial" type="text" maxlength="80" class="ui-input h-9" list="senatorial-names" placeholder="e.g. Ogun Central" /></label>
                <label class="flex flex-col gap-1"><span :class="capsLabel">Federal constituency</span><input v-model="districts.federal" type="text" maxlength="120" class="ui-input h-9" list="federal-names" placeholder="e.g. Ifo/Ewekoro" /></label>
                <label class="flex flex-col gap-1"><span :class="capsLabel">Assembly seat(s), comma-separated</span><input v-model="districts.seats" type="text" maxlength="200" class="ui-input h-9" placeholder="e.g. Ifo I, Ifo II" /></label>
                <div class="flex justify-end gap-2 sm:col-span-3">
                  <button type="button" class="h-9 rounded-lg bg-surface-container px-3 text-xs font-semibold" @click="districts.lga = ''">Cancel</button>
                  <button type="submit" class="h-9 rounded-lg bg-deep-navy px-3 text-xs font-semibold text-pure-white disabled:opacity-50" :disabled="busy || !districts.seats.trim()">Save districts</button>
                </div>
              </form>
            </div>
            <table class="w-full text-left text-sm">
              <thead class="text-[11px] uppercase tracking-wide text-outline"><tr><th class="py-2">Ward</th><th>Assembly seat</th><th>Units</th><th>Set up</th><th>Agents</th><th>Voters</th><th /></tr></thead>
              <tbody class="divide-y divide-outline-variant/20">
                <template v-for="w in l.wards" :key="w.name">
                <tr>
                  <td class="py-1.5">
                    <button type="button" class="inline-flex items-center gap-1 text-left hover:underline" :aria-expanded="openWard === `${l.name}|${w.name}`" @click="toggleWard(l, w.name)">
                      <span class="material-symbols-outlined text-[16px] text-outline">{{ openWard === `${l.name}|${w.name}` ? "expand_more" : "chevron_right" }}</span>{{ w.name }}
                    </button>
                    <span v-if="w.catalog_name !== w.name" class="ml-1 text-[11px] text-outline">(INEC: {{ w.catalog_name }})</span>
                  </td>
                  <td>
                    <select
                      v-if="l.state_constituency_options.length > 1"
                      :value="w.state_constituency || ''"
                      class="ui-input h-8 w-auto text-xs"
                      :class="!w.state_constituency ? 'border-amber-500' : ''"
                      :aria-label="`Assembly seat for ${w.name}`"
                      :disabled="busy"
                      @change="setSeat(l, w.name, ($event.target as HTMLSelectElement).value)"
                    >
                      <option value="">Choose…</option>
                      <option v-for="s in l.state_constituency_options" :key="s" :value="s">{{ s }}</option>
                    </select>
                    <span v-else class="text-xs text-outline">{{ w.state_constituency || "—" }}</span>
                  </td>
                  <td>{{ w.polling_units }}</td><td>{{ w.registered_units }}</td><td>{{ w.agents }}</td><td>{{ w.voters.toLocaleString() }}</td>
                  <td class="text-right">
                    <button type="button" :class="iconBtn" :disabled="busy" :aria-label="`Rename ${w.name}`" @click="renameWard(l, w.name)"><span class="material-symbols-outlined text-[16px]">edit</span></button>
                    <button type="button" :class="iconBtn" :disabled="busy || inUse(w)" :title="inUse(w) ? 'In use: move its units, agents and voters first' : ''" :aria-label="`Remove ${w.name}`" @click="removeWard(l, w.name)"><span class="material-symbols-outlined text-[16px]">delete</span></button>
                  </td>
                </tr>
                <tr v-if="openWard === `${l.name}|${w.name}`">
                  <td colspan="7" class="pb-3">
                    <div class="rounded-xl bg-surface-container-lowest p-3">
                      <p v-if="unitsLoading" class="text-xs text-outline">Loading polling units…</p>
                      <template v-else-if="wardUnits">
                        <p v-if="wardUnits.units.some((u) => u.source === 'placeholder')" class="mb-2 text-[11px] text-outline">
                          These are placeholders. Add the real polling units and the placeholders disappear.
                        </p>
                        <ul class="max-h-80 divide-y divide-outline-variant/20 overflow-y-auto text-sm">
                          <li v-for="u in wardUnits.units" :key="u.code" class="flex items-center gap-2 py-1">
                            <span class="w-28 shrink-0 font-mono text-xs text-outline">{{ u.code }}</span>
                            <span class="min-w-0 flex-1 truncate">{{ u.name }}</span>
                            <span v-if="u.source === 'added'" class="rounded bg-action-green/15 px-1.5 text-[10px] font-semibold">added</span>
                            <span v-if="u.renamed" class="rounded bg-surface-container px-1.5 text-[10px] font-semibold">renamed</span>
                            <span v-if="u.registered || u.agents" class="text-[11px] text-outline">{{ u.registered }} set up · {{ u.agents }} agents</span>
                            <button type="button" :class="iconBtn" :disabled="busy" :aria-label="`Rename ${u.code}`" @click="renameUnit(u.code, u.name)"><span class="material-symbols-outlined text-[16px]">edit</span></button>
                            <button type="button" :class="iconBtn" :disabled="busy || u.registered + u.agents > 0" :title="u.registered + u.agents > 0 ? 'In use: move its agents first' : ''" :aria-label="`Remove ${u.code}`" @click="removeUnit(u.code, u.name)"><span class="material-symbols-outlined text-[16px]">delete</span></button>
                          </li>
                        </ul>
                        <form class="mt-3 flex flex-wrap items-end gap-2" @submit.prevent="addUnit">
                          <input v-model="newUnit.code" type="text" maxlength="40" class="ui-input h-9 w-40" aria-label="Polling unit code" placeholder="Code, e.g. 27-12-01-020" />
                          <input v-model="newUnit.name" type="text" maxlength="160" class="ui-input h-9 min-w-[14rem] flex-1" aria-label="Polling unit name" placeholder="Polling unit name" />
                          <button type="submit" class="h-9 rounded-lg bg-deep-navy px-3 text-xs font-semibold text-pure-white disabled:opacity-50" :disabled="busy || !newUnit.code.trim() || !newUnit.name.trim()">Add polling unit</button>
                        </form>
                        <div v-if="wardUnits.removed.length" class="mt-3">
                          <button type="button" class="text-xs font-semibold text-primary hover:underline" @click="showRemoved = !showRemoved">
                            {{ showRemoved ? "Hide" : "Show" }} {{ wardUnits.removed.length }} removed unit(s)
                          </button>
                          <ul v-if="showRemoved" class="mt-1 text-sm">
                            <li v-for="u in wardUnits.removed" :key="u.code" class="flex items-center gap-2 py-1 text-outline">
                              <span class="w-28 shrink-0 font-mono text-xs">{{ u.code }}</span><span class="flex-1 truncate line-through">{{ u.name }}</span>
                              <button type="button" class="rounded-lg bg-surface-container px-2 py-1 text-xs font-semibold text-primary" :disabled="busy" @click="restoreUnit(u.code)">Restore</button>
                            </li>
                          </ul>
                        </div>
                      </template>
                    </div>
                  </td>
                </tr>
                </template>
              </tbody>
            </table>
            <form class="mt-3 flex flex-wrap items-end gap-2" @submit.prevent="(newWard[l.name] || '').trim() && run(() => ops.addWard(l.name, newWard[l.name].trim()), `${newWard[l.name].trim()} added.`).then(() => (newWard[l.name] = ''))">
              <input v-model="newWard[l.name]" type="text" maxlength="80" class="ui-input h-9 min-w-[14rem] flex-1" :aria-label="`New ward in ${l.name}`" placeholder="New ward name" />
              <button type="submit" class="h-9 rounded-lg bg-deep-navy px-3 text-xs font-semibold text-pure-white disabled:opacity-50" :disabled="busy || !(newWard[l.name] || '').trim()">Add ward</button>
            </form>
            <p class="mt-2 text-[11px] text-outline">Open a ward to see, add, rename or remove its polling units. New wards start with placeholders until you add their real units.</p>
          </div>
        </li>
      </ul>
    </template>
  </div>
</template>
