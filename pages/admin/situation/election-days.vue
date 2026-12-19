<script setup lang="ts">
import { apiError, type ElectionDay } from "~/composables/useFieldOps";

definePageMeta({ layout: "admin" });

const route = useRoute();
const { requireAdmin, isSuperAdmin } = useAdminAuth();
const { loadElectionDays, addElectionDay, updateElectionDay, deleteElectionDay } = useFieldOps();
const { activeTab, setTab } = useAdminShell();

const days = ref<ElectionDay[]>([]);
const loading = ref(true);
const message = ref("");
const error = ref("");
const busy = ref<string | null>(null);
const form = reactive({ date: "", label: "", report_by: "07:30", polls_open: "08:30", polls_close: "14:30", scope: "organization" });

async function refresh() {
  try {
    days.value = await loadElectionDays();
  } catch (e) {
    error.value = apiError(e, "Could not load the schedule.");
  } finally {
    loading.value = false;
  }
}

async function add() {
  error.value = "";
  message.value = "";
  busy.value = "add";
  try {
    await addElectionDay({ ...form });
    message.value = `${form.date} added.`;
    form.date = "";
    form.label = "";
    await refresh();
  } catch (e) {
    error.value = apiError(e, "Could not add the day.");
  } finally {
    busy.value = null;
  }
}

async function save(day: ElectionDay, field: keyof ElectionDay, value: string) {
  if (!value || value === day[field]) return;
  error.value = "";
  busy.value = day.id;
  try {
    const updated = await updateElectionDay(day.id, { [field]: value });
    days.value = days.value.map((d) => (d.id === day.id ? updated : d)).sort((a, b) => a.date.localeCompare(b.date));
    message.value = "Saved.";
  } catch (e) {
    error.value = apiError(e, "Could not save.");
    await refresh();
  } finally {
    busy.value = null;
  }
}

async function remove(day: ElectionDay) {
  if (!confirm(`Remove ${day.date}${day.label ? ` (${day.label})` : ""} from the schedule?`)) return;
  busy.value = day.id;
  try {
    await deleteElectionDay(day.id);
    days.value = days.value.filter((d) => d.id !== day.id);
  } catch (e) {
    error.value = apiError(e, "Could not remove the day.");
  } finally {
    busy.value = null;
  }
}

const todayIso = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);

onMounted(() => {
  if (!requireAdmin(route.fullPath)) return;
  activeTab.value = "votes";
  void refresh();
});

useHead({ title: "Election days" });
const card = "rounded-2xl bg-surface-container-lowest shadow-sm";
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <nav class="flex flex-wrap items-center gap-1 text-xs text-outline" aria-label="Breadcrumb">
      <button type="button" class="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 font-semibold text-primary hover:bg-surface-container-low" @click="setTab('votes')">
        <span class="material-symbols-outlined text-[16px]">how_to_vote</span>Vote results
      </button>
      <span class="material-symbols-outlined text-[14px]">chevron_right</span>
      <span class="px-1.5 font-semibold text-on-surface">Election days</span>
    </nav>

    <div>
      <p :class="capsLabel">Situation room</p>
      <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">Election days</h1>
      <p class="mt-1 max-w-3xl text-sm text-outline">
        Dates and times (West Africa Time) for your organization's elections. On these days the clock rules run (late
        opening, agent not at unit…) and agents who mark attendance after the report-by time are counted late.
        Platform-wide days apply to every organization.
      </p>
    </div>

    <form :class="card" class="flex flex-wrap items-end gap-3 p-4" @submit.prevent="add">
      <label class="flex flex-col gap-1"><span :class="capsLabel">Date</span><input v-model="form.date" type="date" required class="ui-input h-10" /></label>
      <label class="flex min-w-[12rem] flex-1 flex-col gap-1"><span :class="capsLabel">Label</span><input v-model="form.label" type="text" maxlength="80" class="ui-input h-10" placeholder="e.g. Governorship election" /></label>
      <label class="flex flex-col gap-1"><span :class="capsLabel">Agents report by</span><input v-model="form.report_by" type="time" required class="ui-input h-10" /></label>
      <label class="flex flex-col gap-1"><span :class="capsLabel">Polls open</span><input v-model="form.polls_open" type="time" required class="ui-input h-10" /></label>
      <label class="flex flex-col gap-1"><span :class="capsLabel">Polls close</span><input v-model="form.polls_close" type="time" required class="ui-input h-10" /></label>
      <label v-if="isSuperAdmin" class="flex flex-col gap-1"><span :class="capsLabel">Applies to</span>
        <select v-model="form.scope" class="ui-input h-10"><option value="organization">This organization</option><option value="platform">Every organization</option></select>
      </label>
      <button type="submit" class="h-10 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white disabled:opacity-60" :disabled="busy === 'add'">Add day</button>
    </form>
    <p v-if="message" class="text-sm text-action-green" role="status">{{ message }}</p>
    <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>

    <div v-if="loading" :class="card" class="h-24 animate-pulse" />
    <div v-else-if="!days.length" :class="card" class="p-10 text-center text-sm text-outline">No election days yet. Add the first one above.</div>
    <div v-else :class="card" class="overflow-x-auto">
      <table class="w-full min-w-[46rem] text-left text-sm">
        <thead class="bg-surface-container-low text-[11px] uppercase tracking-wide text-outline">
          <tr><th class="px-4 py-2">Date</th><th class="px-3 py-2">Label</th><th class="px-3 py-2">Report by</th><th class="px-3 py-2">Polls open</th><th class="px-3 py-2">Polls close</th><th class="px-3 py-2">Applies to</th><th class="px-3 py-2" /></tr>
        </thead>
        <tbody class="divide-y divide-outline-variant/20">
          <tr v-for="d in days" :key="d.id" :class="d.date < todayIso ? 'opacity-60' : ''">
            <td class="px-4 py-2">
              <input v-if="d.editable" type="date" :value="d.date" class="ui-input h-9" :aria-label="`Date of ${d.label || d.date}`" @change="save(d, 'date', ($event.target as HTMLInputElement).value)" />
              <span v-else class="font-semibold">{{ d.date }}</span>
              <span v-if="d.date === todayIso" class="ml-1 rounded-full bg-action-green/15 px-2 py-0.5 text-[10px] font-bold text-action-green">Today</span>
            </td>
            <td class="px-3 py-2"><input v-if="d.editable" type="text" :value="d.label" maxlength="80" class="ui-input h-9 min-w-[13rem]" aria-label="Label" @change="save(d, 'label', ($event.target as HTMLInputElement).value)" /><span v-else>{{ d.label || "—" }}</span></td>
            <td v-for="f in (['report_by', 'polls_open', 'polls_close'] as const)" :key="f" class="px-3 py-2">
              <input v-if="d.editable" type="time" :value="d[f]" class="ui-input h-9" :aria-label="f" @change="save(d, f, ($event.target as HTMLInputElement).value)" />
              <span v-else class="font-mono">{{ d[f] }}</span>
            </td>
            <td class="px-3 py-2 text-xs text-outline">{{ d.scope === "platform" ? "Every organization" : "This organization" }}</td>
            <td class="px-3 py-2 text-right">
              <button v-if="d.editable" type="button" class="rounded-lg p-1 text-outline hover:bg-error/10 hover:text-error" :aria-label="`Remove ${d.date}`" :disabled="busy === d.id" @click="remove(d)">
                <span class="material-symbols-outlined text-[18px]">delete</span>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
