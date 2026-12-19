<script setup lang="ts">
import { apiError, type GeoLga } from "~/composables/useFieldOps";

definePageMeta({ layout: "admin" });

const route = useRoute();
const { requireAdmin, isSuperAdmin } = useAdminAuth();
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

useHead({ title: "LGAs and wards" });
const card = "rounded-2xl bg-surface-container-lowest shadow-sm";
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
const iconBtn = "rounded-lg p-1 text-outline hover:bg-surface-container disabled:opacity-40";
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <nav class="flex flex-wrap items-center gap-1 text-xs text-outline" aria-label="Breadcrumb">
      <button type="button" class="rounded-lg px-1.5 py-1 font-semibold text-primary hover:bg-surface-container-low" @click="setTab('overview')">Overview</button>
      <span class="material-symbols-outlined text-[14px]">chevron_right</span>
      <span class="px-1.5 font-semibold text-on-surface">LGAs and wards</span>
    </nav>

    <div>
      <p :class="capsLabel">Geography · Ogun State</p>
      <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">LGAs and wards</h1>
      <p class="mt-1 max-w-3xl text-sm text-outline">
        Shared by every organization, so only super admins change it. Renames carry into every stored record and the old
        name keeps working in imports. An LGA or ward can only be removed when no polling unit, agent or voter uses it.
      </p>
    </div>

    <p v-if="!isSuperAdmin" class="rounded-xl bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">Only super admins manage LGAs and wards.</p>

    <template v-else>
      <div :class="card" class="flex flex-wrap items-end gap-3 p-4">
        <form class="flex flex-1 flex-wrap items-end gap-2" @submit.prevent="newLga.trim() && run(() => ops.addLga(newLga.trim()), `${newLga.trim()} added.`).then(() => (newLga = ''))">
          <label class="flex min-w-[14rem] flex-1 flex-col gap-1"><span :class="capsLabel">New LGA</span><input v-model="newLga" type="text" maxlength="80" class="ui-input h-10" placeholder="LGA name" /></label>
          <button type="submit" class="h-10 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white disabled:opacity-50" :disabled="busy || !newLga.trim()">Add LGA</button>
        </form>
        <label class="flex min-w-[12rem] flex-col gap-1"><span :class="capsLabel">Find</span><input v-model="search" type="search" class="ui-input h-10" placeholder="LGA or ward" /></label>
      </div>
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
            </button>
            <div class="flex items-center gap-1">
              <button type="button" :class="iconBtn" :disabled="busy || i === 0 || !!search" aria-label="Move up" @click="move(l, -1)"><span class="material-symbols-outlined text-[18px]">arrow_upward</span></button>
              <button type="button" :class="iconBtn" :disabled="busy || i === visible.length - 1 || !!search" aria-label="Move down" @click="move(l, 1)"><span class="material-symbols-outlined text-[18px]">arrow_downward</span></button>
              <button type="button" :class="iconBtn" :disabled="busy" :aria-label="`Rename ${l.name}`" @click="renameLga(l)"><span class="material-symbols-outlined text-[18px]">edit</span></button>
              <button type="button" :class="iconBtn" :disabled="busy || inUse(l)" :title="inUse(l) ? 'In use: move its units, agents and voters first' : ''" :aria-label="`Remove ${l.name}`" @click="removeLga(l)"><span class="material-symbols-outlined text-[18px]">delete</span></button>
            </div>
          </div>
          <div v-if="open === l.name" class="bg-surface-container-low/50 px-4 pb-4">
            <table class="w-full text-left text-sm">
              <thead class="text-[11px] uppercase tracking-wide text-outline"><tr><th class="py-2">Ward</th><th>Units</th><th>Set up</th><th>Agents</th><th>Voters</th><th /></tr></thead>
              <tbody class="divide-y divide-outline-variant/20">
                <tr v-for="w in l.wards" :key="w.name">
                  <td class="py-1.5">{{ w.name }}<span v-if="w.catalog_name !== w.name" class="ml-1 text-[11px] text-outline">(INEC: {{ w.catalog_name }})</span></td>
                  <td>{{ w.polling_units }}</td><td>{{ w.registered_units }}</td><td>{{ w.agents }}</td><td>{{ w.voters.toLocaleString() }}</td>
                  <td class="text-right">
                    <button type="button" :class="iconBtn" :disabled="busy" :aria-label="`Rename ${w.name}`" @click="renameWard(l, w.name)"><span class="material-symbols-outlined text-[16px]">edit</span></button>
                    <button type="button" :class="iconBtn" :disabled="busy || inUse(w)" :title="inUse(w) ? 'In use: move its units, agents and voters first' : ''" :aria-label="`Remove ${w.name}`" @click="removeWard(l, w.name)"><span class="material-symbols-outlined text-[16px]">delete</span></button>
                  </td>
                </tr>
              </tbody>
            </table>
            <form class="mt-3 flex flex-wrap items-end gap-2" @submit.prevent="(newWard[l.name] || '').trim() && run(() => ops.addWard(l.name, newWard[l.name].trim()), `${newWard[l.name].trim()} added.`).then(() => (newWard[l.name] = ''))">
              <input v-model="newWard[l.name]" type="text" maxlength="80" class="ui-input h-9 min-w-[14rem] flex-1" :aria-label="`New ward in ${l.name}`" placeholder="New ward name" />
              <button type="submit" class="h-9 rounded-lg bg-deep-navy px-3 text-xs font-semibold text-pure-white disabled:opacity-50" :disabled="busy || !(newWard[l.name] || '').trim()">Add ward</button>
            </form>
            <p class="mt-2 text-[11px] text-outline">New wards start with placeholder polling units until INEC's list for them is loaded.</p>
          </div>
        </li>
      </ul>
    </template>
  </div>
</template>
