<script setup lang="ts">
import { PARAM_LABELS, type Rule, type SituationConfig } from "~/composables/useSituation";

definePageMeta({ layout: "admin" });

const route = useRoute();
const { requireAdmin } = useAdminAuth();
const { loadRules, updateRule, loadConfig, saveConfig } = useSituation();
const { apiBase, authHeaders } = useAdminAuth();

type Safeguards = {
  agent_self_registration: boolean;
  face_detection_enabled: boolean;
  voter_packages_enabled: boolean;
  election_label: string;
};
const safeguards = ref<Safeguards | null>(null);
const labelDraft = ref("");
const safeguardMessage = ref("");
const SAFEGUARD_ROWS: { key: keyof Omit<Safeguards, "election_label">; title: string; off: string; on: string }[] = [
  {
    key: "agent_self_registration",
    title: "Public agent sign-up",
    off: "Closed. Agent accounts come only from admins and bulk import.",
    on: "Open. Anyone can create an agent account from the web or the app.",
  },
  {
    key: "face_detection_enabled",
    title: "Face detection on unit video",
    off: "Off. Video is streamed and recorded; no faces are detected, compared or stored. The votes-versus-people check uses the agent's accredited count.",
    on: "On. Faces in unit video are detected and compared to count unique people. Needs a lawful basis, impact assessment and retention schedule under the NDPA 2023.",
  },
  {
    key: "voter_packages_enabled",
    title: "Packages for voters",
    off: "Off. Packages can only be published to members; voters cannot see or claim them.",
    on: "On. Packages can target voters by polling unit. Only switch on after party legal counsel has approved it.",
  },
];

async function loadSafeguards() {
  try {
    safeguards.value = await $fetch<Safeguards>(`${apiBase}/admin/settings`, { headers: authHeaders() });
    labelDraft.value = safeguards.value.election_label;
  } catch {
    safeguards.value = null; // not a campaign-wide admin
  }
}

async function saveSafeguard(patch: Partial<Safeguards>) {
  safeguardMessage.value = "";
  try {
    safeguards.value = await $fetch<Safeguards>(`${apiBase}/admin/settings`, { method: "PATCH", headers: authHeaders(), body: patch });
    labelDraft.value = safeguards.value.election_label;
    safeguardMessage.value = "Saved.";
  } catch (e) {
    safeguardMessage.value = errorText(e, "Could not save.");
  }
}
const { activeTab, setTab } = useAdminShell();

const rules = ref<Rule[]>([]);
const config = ref<SituationConfig | null>(null);
const loading = ref(true);
const loadError = ref("");
const saving = ref<string | null>(null);
const rowError = ref<Record<string, string>>({});
const drafts = ref<Record<string, Record<string, string>>>({});
const electionDay = ref("");
const dayMessage = ref("");

const grouped = computed(() => {
  const desks = config.value?.desks || {};
  const order = Object.keys(desks);
  return order
    .map((desk) => ({ desk, label: desks[desk], rules: rules.value.filter((r) => r.desk === desk) }))
    .filter((g) => g.rules.length);
});

function errorText(e: unknown, fallback: string) {
  const err = e as { statusCode?: number; data?: { detail?: string } };
  if (err?.statusCode === 403) return "Only campaign-wide admins can change this.";
  return err?.data?.detail || fallback;
}

async function refresh() {
  loadError.value = "";
  try {
    const [r, c] = await Promise.all([loadRules(), loadConfig()]);
    rules.value = r;
    config.value = c;
    electionDay.value = c.election_day || "";
    drafts.value = Object.fromEntries(r.map((rule) => [rule.id, Object.fromEntries(Object.entries(rule.params).map(([k, v]) => [k, String(v)]))]));
  } catch {
    loadError.value = "Could not load the rule set.";
  } finally {
    loading.value = false;
  }
}

async function save(rule: Rule, body: { enabled?: boolean; desk?: string; params?: Record<string, number | string> }) {
  saving.value = rule.id;
  rowError.value = { ...rowError.value, [rule.id]: "" };
  try {
    const updated = await updateRule(rule.id, body);
    rules.value = rules.value.map((r) => (r.id === rule.id ? updated : r));
    drafts.value[rule.id] = Object.fromEntries(Object.entries(updated.params).map(([k, v]) => [k, String(v)]));
  } catch (e) {
    rowError.value = { ...rowError.value, [rule.id]: errorText(e, "Could not save.") };
  } finally {
    saving.value = null;
  }
}

function saveParams(rule: Rule) {
  const params: Record<string, number | string> = {};
  for (const [k, raw] of Object.entries(drafts.value[rule.id] || {})) {
    params[k] = typeof rule.default_params[k] === "number" ? Number(raw) : raw;
  }
  void save(rule, { params });
}

function paramsChanged(rule: Rule) {
  return Object.entries(drafts.value[rule.id] || {}).some(([k, v]) => String(rule.params[k]) !== v);
}

async function saveDay(value: string | null) {
  dayMessage.value = "";
  try {
    config.value = await saveConfig(value);
    electionDay.value = config.value.election_day || "";
    dayMessage.value = value ? "Saved. Clock rules run on this day." : "Cleared. Clock rules are off.";
  } catch (e) {
    dayMessage.value = errorText(e, "Could not save the election day.");
  }
}

onMounted(() => {
  if (!requireAdmin(route.fullPath)) return;
  activeTab.value = "votes";
  void refresh();
  void loadSafeguards();
});

useHead({ title: "Situation rule set" });

const card = "rounded-2xl bg-surface-container-lowest shadow-sm";
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
</script>

<template>
  <div class="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <nav class="flex flex-wrap items-center gap-1 text-xs text-outline" aria-label="Breadcrumb">
      <button type="button" class="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 font-semibold text-primary hover:bg-surface-container-low" @click="setTab('votes')">
        <span class="material-symbols-outlined text-[16px]">how_to_vote</span>
        Vote results
      </button>
      <span class="material-symbols-outlined text-[14px]">chevron_right</span>
      <NuxtLink to="/admin/situation" class="rounded-lg px-1.5 py-1 font-semibold text-primary hover:bg-surface-container-low">Election day · Unit status</NuxtLink>
      <span class="material-symbols-outlined text-[14px]">chevron_right</span>
      <span class="px-1.5 font-semibold text-on-surface">Rule set</span>
    </nav>

    <div>
      <p :class="capsLabel">Situation room · W6</p>
      <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">Rule set</h1>
      <p class="mt-1 max-w-3xl text-sm text-outline">
        Every alert comes from one of these named rules, and each rule belongs to a desk. Switch a rule off, send it to
        another desk or change its threshold here. New rules are added in the backend
        (<code class="rounded bg-surface-container px-1">situation_rules.py</code>, documented in
        <code class="rounded bg-surface-container px-1">docs/SITUATION_RULES.md</code>).
      </p>
    </div>

    <div :class="card" class="flex flex-wrap items-end gap-3 p-4">
      <label class="flex flex-col gap-1">
        <span :class="capsLabel">Election day</span>
        <input v-model="electionDay" type="date" class="ui-input h-10" />
      </label>
      <button type="button" class="h-10 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white disabled:opacity-60" :disabled="!electionDay" @click="saveDay(electionDay)">Save</button>
      <button v-if="config?.election_day" type="button" class="h-10 rounded-xl bg-surface-container px-4 text-sm font-semibold" @click="saveDay(null)">Clear</button>
      <p class="max-w-md text-xs text-outline">
        Rules marked <span class="font-semibold">clock</span> (late opening, unit gone quiet, agent absent…) only run on this
        day, so an ordinary day never looks like units failing to open.
        <span v-if="dayMessage" class="mt-1 block font-semibold text-on-surface" role="status">{{ dayMessage }}</span>
      </p>
    </div>

    <section v-if="safeguards" :class="card" class="overflow-hidden">
      <div class="border-b border-outline-variant/30 px-5 py-3">
        <h2 class="font-headline-md text-base font-bold text-primary">Campaign safeguards</h2>
        <p class="text-xs text-outline">Switched off by default after the independent audit. Change them only with the campaign's legal team.</p>
      </div>
      <ul class="divide-y divide-outline-variant/20">
        <li v-for="row in SAFEGUARD_ROWS" :key="row.key" class="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold text-on-surface">{{ row.title }}</p>
            <p class="mt-0.5 text-xs" :class="safeguards[row.key] ? 'text-amber-700 dark:text-amber-300' : 'text-outline'">
              {{ safeguards[row.key] ? row.on : row.off }}
            </p>
          </div>
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" class="h-4 w-4" :checked="safeguards[row.key]" @change="saveSafeguard({ [row.key]: ($event.target as HTMLInputElement).checked })" />
            On
          </label>
        </li>
        <li class="flex flex-wrap items-end gap-3 px-5 py-4">
          <label class="flex flex-col gap-1">
            <span :class="capsLabel">Election name on public pages</span>
            <input v-model="labelDraft" type="text" maxlength="80" class="ui-input h-10 w-72" />
          </label>
          <button
            type="button"
            class="h-10 rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white disabled:opacity-60"
            :disabled="!labelDraft.trim() || labelDraft.trim() === safeguards.election_label"
            @click="saveSafeguard({ election_label: labelDraft.trim() })"
          >
            Save
          </button>
          <p v-if="safeguardMessage" class="h-10 text-xs leading-10 text-on-surface" role="status">{{ safeguardMessage }}</p>
        </li>
      </ul>
    </section>

    <div v-if="loading" :class="card" class="space-y-3 p-6" role="status" aria-label="Loading rules">
      <div v-for="n in 6" :key="n" class="h-12 animate-pulse rounded-lg bg-surface-container-high" />
    </div>
    <div v-else-if="loadError" :class="card" class="p-10 text-center text-sm">{{ loadError }}</div>

    <section v-for="group in grouped" v-else :key="group.desk" :class="card" class="overflow-hidden">
      <h2 class="border-b border-outline-variant/30 px-5 py-3 font-headline-md text-base font-bold text-primary">
        {{ group.label }} <span class="text-sm font-normal text-outline">· {{ group.rules.length }} rules</span>
      </h2>
      <ul class="divide-y divide-outline-variant/20">
        <li v-for="rule in group.rules" :key="rule.id" class="flex flex-wrap items-start gap-4 px-5 py-4" :class="rule.enabled ? '' : 'opacity-60'">
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-1.5 text-sm">
              <span class="font-semibold text-on-surface">{{ rule.name }}</span>
              <code class="rounded bg-surface-container px-1.5 text-[11px] text-outline">{{ rule.id }}</code>
              <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold" :class="rule.severity === 'critical' ? 'bg-error text-pure-white' : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'">
                {{ rule.severity }}
              </span>
              <span class="rounded-full bg-surface-container px-2 py-0.5 text-[10px] text-outline">{{ rule.source === "inspection" ? "pre-voting inspection" : rule.source === "witness" ? "witness statement" : "unit status" }}</span>
              <span v-if="rule.timed" class="rounded-full bg-surface-container px-2 py-0.5 text-[10px] text-outline">clock</span>
              <span v-if="rule.sms" class="rounded-full bg-surface-container px-2 py-0.5 text-[10px] text-outline">SMS when critical</span>
              <span v-if="rule.desk !== rule.default_desk" class="text-[11px] text-outline">(moved from {{ config?.desks[rule.default_desk] }})</span>
            </p>
            <p class="mt-1 text-xs text-outline">{{ rule.description }}</p>
            <div v-if="Object.keys(rule.default_params).length" class="mt-2 flex flex-wrap items-end gap-2">
              <label v-for="(def, key) in rule.default_params" :key="key" class="flex flex-col gap-0.5 text-[11px] text-outline">
                {{ PARAM_LABELS[key] || key }} <span class="text-[10px]">(default {{ def }})</span>
                <input v-model="drafts[rule.id][key]" :type="String(def).includes(':') ? 'time' : 'number'" min="1" class="ui-input h-8 w-28 text-xs" />
              </label>
              <button v-if="paramsChanged(rule)" type="button" class="h-8 rounded-lg bg-deep-navy px-3 text-xs font-semibold text-pure-white" :disabled="saving === rule.id" @click="saveParams(rule)">Save threshold</button>
            </div>
            <p v-if="rowError[rule.id]" class="mt-1 text-xs text-error" role="alert">{{ rowError[rule.id] }}</p>
          </div>
          <div class="flex items-center gap-3">
            <label class="flex flex-col gap-0.5 text-[11px] text-outline">
              Desk
              <select class="ui-input h-9 text-xs" :value="rule.desk" :disabled="saving === rule.id" @change="save(rule, { desk: ($event.target as HTMLSelectElement).value })">
                <option v-for="(label, id) in config?.desks" :key="id" :value="id">{{ label }}</option>
              </select>
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" class="h-4 w-4" :checked="rule.enabled" :disabled="saving === rule.id" @change="save(rule, { enabled: ($event.target as HTMLInputElement).checked })" />
              On
            </label>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
