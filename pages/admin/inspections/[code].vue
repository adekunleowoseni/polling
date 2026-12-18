<script setup lang="ts">
import { ARRIVAL_LABELS, arrivalClass, criticalCount, severityClass, submittedMs, type Inspection } from "~/composables/useInspections";

definePageMeta({ layout: "admin" });

const route = useRoute();
const { requireAdmin } = useAdminAuth();
const { loadInspections } = useInspections();
const { activeTab } = useAdminShell();

const code = computed(() => String(route.params.code || ""));
const records = ref<Inspection[]>([]);
const loading = ref(true);
const loadError = ref("");
const expanded = ref<Set<string>>(new Set());

/** Every record for the unit, newest first: the first is the one in force. */
const sorted = computed(() => [...records.value].sort((a, b) => submittedMs(b) - submittedMs(a)));
const current = computed(() => sorted.value[0] ?? null);
const earlier = computed(() => sorted.value.slice(1));
const agentCount = computed(() => new Set(records.value.map((r) => r.agent_id || "")).size);

async function refresh() {
  loading.value = true;
  loadError.value = "";
  try {
    records.value = await loadInspections({ code: code.value });
  } catch {
    loadError.value = "Could not load inspections for this polling unit.";
  } finally {
    loading.value = false;
  }
}

function toggle(id: string) {
  const next = new Set(expanded.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expanded.value = next;
}

function formatWhen(iso: string | null) {
  if (!iso) return "not recorded";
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

useHead(() => ({ title: current.value ? `${current.value.polling_unit_name} · Inspection` : "Inspection" }));

const card = "rounded-2xl bg-surface-container-lowest shadow-sm";
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <nav class="no-print flex flex-wrap items-center gap-1 text-xs text-outline" aria-label="Breadcrumb">
      <NuxtLink
        to="/admin/inspections"
        class="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 font-semibold text-primary hover:bg-surface-container-low"
      >
        <span class="material-symbols-outlined text-[16px]">inventory</span>
        Material inspections
      </NuxtLink>
      <span class="material-symbols-outlined text-[14px]">chevron_right</span>
      <span class="px-1.5 font-semibold text-on-surface">{{ current?.polling_unit_name || code }}</span>
    </nav>

    <div v-if="loading" :class="card" class="space-y-3 p-6" role="status" aria-label="Loading inspection">
      <div class="h-6 w-1/3 animate-pulse rounded bg-surface-container-high" />
      <div v-for="n in 3" :key="n" class="h-20 animate-pulse rounded-lg bg-surface-container-high" />
    </div>

    <div v-else-if="loadError || !current" :class="card" class="flex flex-col items-center gap-3 p-10 text-center">
      <span class="material-symbols-outlined text-[36px] text-outline">inventory</span>
      <p class="text-sm text-on-surface">{{ loadError || "No inspection has been recorded for this polling unit." }}</p>
      <NuxtLink to="/admin/inspections" class="flex h-10 items-center rounded-xl bg-deep-navy px-4 text-sm font-semibold text-pure-white">
        Back to inspections
      </NuxtLink>
    </div>

    <template v-else>
      <header :class="card" class="flex flex-col gap-4 p-5 sm:p-6">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p :class="capsLabel">Pre-voting inspection</p>
            <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">{{ current.polling_unit_name }}</h1>
            <p class="text-xs text-outline">{{ current.code }} · {{ current.ward }}, {{ current.lga }}<span v-if="current.state">, {{ current.state }}</span></p>
          </div>
          <div class="no-print flex gap-2">
            <NuxtLink
              :to="`/admin/polling-units/${current.code}/tribunal-report`"
              target="_blank"
              class="rounded-lg border border-ui-border/40 px-3 py-1.5 text-xs text-ui-text hover:bg-ui-elevated/40"
            >
              Tribunal report
            </NuxtLink>
            <button
              type="button"
              class="rounded-lg border border-ui-border/40 px-3 py-1.5 text-xs text-ui-text hover:bg-ui-elevated/40"
              @click="refresh"
            >
              Refresh
            </button>
          </div>
        </div>

        <dl class="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-4">
          <div>
            <dt class="text-outline">Agent</dt>
            <dd class="font-medium text-on-surface">{{ current.agent_name || "—" }}</dd>
          </div>
          <div>
            <dt class="text-outline">Presiding officer</dt>
            <dd class="font-medium text-on-surface">{{ current.presiding_officer_name || "not recorded" }}</dd>
          </div>
          <div>
            <dt class="text-outline">Materials arrived</dt>
            <dd class="font-medium text-on-surface">
              {{ formatWhen(current.materials_arrived_at) }}
              <span class="font-semibold" :class="arrivalClass(current.arrival_status)">· {{ ARRIVAL_LABELS[current.arrival_status] || current.arrival_status }}</span>
            </dd>
          </div>
          <div>
            <dt class="text-outline">Inspected</dt>
            <dd class="font-medium text-on-surface">{{ formatWhen(current.inspected_at) }}</dd>
          </div>
          <div>
            <dt class="text-outline">Submitted</dt>
            <dd class="font-medium text-on-surface">{{ formatWhen(current.submitted_at) }}</dd>
          </div>
          <div>
            <dt class="text-outline">Version</dt>
            <dd class="font-medium text-on-surface">
              {{ current.version }}<span v-if="earlier.length" class="text-outline"> · {{ earlier.length }} earlier record(s)</span>
            </dd>
          </div>
          <div>
            <dt class="text-outline">Registered voters</dt>
            <dd class="font-medium text-on-surface">{{ current.registered_voters?.toLocaleString() ?? "not recorded" }}</dd>
          </div>
          <div>
            <dt class="text-outline">Working BVAS</dt>
            <dd class="font-medium" :class="current.bvas_working === 0 ? 'text-error' : 'text-on-surface'">
              {{ current.bvas_working ?? "not recorded" }}
            </dd>
          </div>
          <div>
            <dt class="text-outline">GPS</dt>
            <dd class="font-medium text-on-surface">
              <span v-if="current.captured_lat !== null && current.captured_lng !== null">
                {{ current.captured_lat.toFixed(5) }}, {{ current.captured_lng.toFixed(5) }}
              </span>
              <span v-else>not recorded</span>
            </dd>
          </div>
        </dl>

        <p v-if="agentCount > 1" class="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          {{ agentCount }} agents have submitted inspections for this unit. The newest is shown first; compare the
          earlier records below.
        </p>
      </header>

      <section
        v-if="current.issues.length"
        class="rounded-2xl border p-5"
        :class="criticalCount(current) ? 'border-error/40 bg-error/5' : 'border-amber-500/40 bg-amber-500/5'"
      >
        <h2 class="flex items-center gap-2 text-sm font-semibold" :class="criticalCount(current) ? 'text-error' : 'text-amber-700 dark:text-amber-300'">
          <span class="material-symbols-outlined text-[18px]">report</span>
          {{ current.issues.length }} issue{{ current.issues.length === 1 ? "" : "s" }} flagged
          <span v-if="criticalCount(current)" class="font-normal">· {{ criticalCount(current) }} critical</span>
        </h2>
        <ul class="mt-2 space-y-1.5 text-xs text-on-surface">
          <li v-for="(issue, idx) in current.issues" :key="idx" class="flex items-start gap-2">
            <span
              class="mt-px shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
              :class="issue.severity === 'critical' ? 'bg-error/15 text-error' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'"
            >
              {{ issue.severity }}
            </span>
            <span>{{ issue.message }}</span>
          </li>
        </ul>
      </section>
      <p v-else class="rounded-2xl border border-action-green/30 bg-action-green/5 p-4 text-xs text-action-green">
        No issues flagged: materials arrived complete, on time, and the counts and serial ranges agree.
      </p>

      <section :class="card" class="p-5 sm:p-6">
        <h2 class="mb-4 text-sm font-semibold text-on-surface">Materials received</h2>
        <AdminInspectionBreakdown :inspection="current" />
        <div v-if="current.notes" class="mt-5 rounded-xl bg-surface-container-low p-4 text-xs text-on-surface">
          <p :class="capsLabel">General notes</p>
          <p class="mt-1 whitespace-pre-wrap">{{ current.notes }}</p>
        </div>
      </section>

      <section v-if="earlier.length" :class="card" class="overflow-hidden">
        <div class="border-b border-outline-variant/30 px-5 py-4">
          <h2 class="text-sm font-semibold text-on-surface">Earlier versions</h2>
          <p class="mt-0.5 text-xs text-outline">
            Records are never edited: each correction is saved as a new version and the older ones stay here.
          </p>
        </div>
        <ul class="divide-y divide-outline-variant/20">
          <li v-for="rec in earlier" :key="rec.id">
            <button
              type="button"
              class="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-3 text-left hover:bg-surface-container-low"
              :aria-expanded="expanded.has(rec.id)"
              @click="toggle(rec.id)"
            >
              <span class="text-sm text-on-surface">
                Version {{ rec.version }}
                <span class="text-xs text-outline">· {{ rec.agent_name || "Agent" }} · submitted {{ formatWhen(rec.submitted_at) }}</span>
              </span>
              <span class="flex items-center gap-2">
                <span
                  class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  :class="rec.issues.length ? 'bg-error/15 text-error' : 'bg-action-green/15 text-action-green'"
                >
                  {{ rec.issues.length ? `${rec.issues.length} issue(s)` : "No issues" }}
                </span>
                <span class="material-symbols-outlined text-[18px] text-outline transition-transform" :class="expanded.has(rec.id) ? 'rotate-180' : ''">
                  expand_more
                </span>
              </span>
            </button>
            <div v-if="expanded.has(rec.id)" class="flex flex-col gap-4 bg-surface-container-low/40 px-5 py-4">
              <dl class="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-3">
                <div><dt class="text-outline">Presiding officer</dt><dd class="text-on-surface">{{ rec.presiding_officer_name || "not recorded" }}</dd></div>
                <div><dt class="text-outline">Materials arrived</dt><dd class="text-on-surface">{{ formatWhen(rec.materials_arrived_at) }} · {{ ARRIVAL_LABELS[rec.arrival_status] || rec.arrival_status }}</dd></div>
                <div><dt class="text-outline">Inspected</dt><dd class="text-on-surface">{{ formatWhen(rec.inspected_at) }}</dd></div>
                <div><dt class="text-outline">Record id</dt><dd class="font-mono text-on-surface">{{ rec.id }}</dd></div>
              </dl>
              <ul v-if="rec.issues.length" class="list-inside list-disc space-y-0.5 text-xs">
                <li v-for="(issue, idx) in rec.issues" :key="idx" :class="severityClass(issue.severity)">
                  <span class="font-semibold uppercase">{{ issue.severity }}</span> · {{ issue.message }}
                </li>
              </ul>
              <AdminInspectionBreakdown :inspection="rec" />
              <p v-if="rec.notes" class="whitespace-pre-wrap text-xs text-on-surface">
                <span class="font-semibold text-outline">Notes:</span> {{ rec.notes }}
              </p>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
