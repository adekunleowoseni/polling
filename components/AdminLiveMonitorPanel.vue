<script setup lang="ts">
import { liveUnitsOnly } from "~/composables/useFeedGroups";
import { useVideoFeeds, type PollingUnit } from "~/composables/useVideoFeeds";

/** Each tile opens its own WebRTC viewer session, so cap how many play at once. */
const PAGE_SIZE = 12;

const { data, loading, error, apiBase, frameVersions, refresh } = useVideoFeeds(5000);

const search = ref("");
const lgaFilter = ref("");
const wardFilter = ref("");
const page = ref(1);

const fullscreenOpen = ref(false);
const fullscreenUnits = ref<PollingUnit[]>([]);
const fullscreenStartIndex = ref(0);

const liveUnits = computed(() => liveUnitsOnly(data.value?.units ?? []));

const lgaOptions = computed(() =>
  [...new Set(liveUnits.value.map((u) => u.lga).filter(Boolean))].sort(),
);
const wardOptions = computed(() =>
  [
    ...new Set(
      liveUnits.value
        .filter((u) => !lgaFilter.value || u.lga === lgaFilter.value)
        .map((u) => u.ward)
        .filter(Boolean),
    ),
  ].sort(),
);

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return liveUnits.value
    .filter((u) => !lgaFilter.value || u.lga === lgaFilter.value)
    .filter((u) => !wardFilter.value || u.ward === wardFilter.value)
    .filter((u) => !q || `${u.name} ${u.code} ${u.lga} ${u.ward}`.toLowerCase().includes(q))
    .sort((a, b) => a.lga.localeCompare(b.lga) || a.ward.localeCompare(b.ward) || a.name.localeCompare(b.name));
});

const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)));
const pageUnits = computed(() => filtered.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE));

watch([search, lgaFilter, wardFilter], () => {
  page.value = 1;
});
watch(lgaFilter, () => {
  wardFilter.value = "";
});
watch(pageCount, (count) => {
  if (page.value > count) page.value = count;
});

const stats = computed(() => [
  { label: "Agents live", value: liveUnits.value.length, accent: "text-red-500" },
  { label: "LGAs live", value: lgaOptions.value.length },
  { label: "Wards live", value: new Set(liveUnits.value.map((u) => `${u.lga}|${u.ward}`)).size },
  {
    label: "People on site",
    value: liveUnits.value.reduce((sum, u) => sum + (u.people_count || 0), 0),
    accent: "text-action-green",
  },
]);

function lastFrameLabel(unit: PollingUnit) {
  if (!unit.last_frame_at) return "No frame yet";
  const secs = Math.max(0, Math.round((Date.now() - new Date(unit.last_frame_at).getTime()) / 1000));
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.round(secs / 60);
  return mins < 60 ? `${mins}m ago` : new Date(unit.last_frame_at).toLocaleTimeString();
}

function openFullscreen(index: number) {
  fullscreenUnits.value = filtered.value;
  fullscreenStartIndex.value = (page.value - 1) * PAGE_SIZE + index;
  fullscreenOpen.value = true;
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <div class="mb-2 inline-flex items-center gap-2 rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1 font-label-caps text-[11px] uppercase tracking-wider text-red-600 dark:text-red-400">
          <span class="relative flex h-2 w-2">
            <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
            <span class="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
          </span>
          Live video monitor
        </div>
        <h2 class="font-headline-lg text-2xl font-bold text-primary">Live Monitor</h2>
        <p class="mt-1 max-w-2xl text-sm text-on-surface-variant">
          Polling unit agents currently streaming video. Updates automatically as agents go on or off air.
        </p>
      </div>
      <div class="flex items-center gap-3 text-xs text-on-surface-variant">
        <span v-if="data?.updated_at">Last sync {{ new Date(data.updated_at).toLocaleTimeString() }}</span>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-xl border border-outline-variant px-3 py-2 text-sm text-primary transition hover:bg-surface-container-low"
          @click="refresh"
        >
          <span class="material-symbols-outlined text-[18px]">refresh</span>
          Refresh
        </button>
      </div>
    </div>

    <p v-if="error" class="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-300">
      {{ error }}
    </p>

    <section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div v-for="stat in stats" :key="stat.label" class="ui-card p-4">
        <p class="font-label-caps text-[10px] uppercase tracking-wider text-ui-muted">{{ stat.label }}</p>
        <p class="mt-1 text-2xl font-bold tabular-nums" :class="stat.accent ?? 'text-ui-text'">
          <span v-if="!loading || data">{{ stat.value.toLocaleString() }}</span>
          <span v-else class="inline-block h-7 w-10 animate-pulse rounded bg-ui-elevated" />
        </p>
      </div>
    </section>

    <section class="ui-card flex flex-wrap items-end gap-3 p-4">
      <label class="flex min-w-[14rem] flex-1 flex-col gap-1">
        <span class="font-label-caps text-[10px] uppercase tracking-wider text-outline">Search</span>
        <input
          v-model="search"
          type="search"
          placeholder="Polling unit, code, ward…"
          class="h-9 rounded-xl bg-off-white px-3 text-sm text-on-surface outline-none"
        />
      </label>
      <label class="flex min-w-[10rem] flex-col gap-1">
        <span class="font-label-caps text-[10px] uppercase tracking-wider text-outline">LGA</span>
        <select v-model="lgaFilter" class="h-9 rounded-xl bg-off-white px-3 text-sm text-on-surface outline-none">
          <option value="">All LGAs</option>
          <option v-for="lga in lgaOptions" :key="lga" :value="lga">{{ lga }}</option>
        </select>
      </label>
      <label class="flex min-w-[10rem] flex-col gap-1">
        <span class="font-label-caps text-[10px] uppercase tracking-wider text-outline">Ward</span>
        <select v-model="wardFilter" class="h-9 rounded-xl bg-off-white px-3 text-sm text-on-surface outline-none">
          <option value="">All wards</option>
          <option v-for="ward in wardOptions" :key="ward" :value="ward">{{ ward }}</option>
        </select>
      </label>
    </section>

    <div v-if="loading && !data" class="py-16 text-center text-ui-muted">Loading live feeds…</div>

    <div
      v-else-if="!filtered.length"
      class="rounded-2xl border border-dashed border-outline-variant p-12 text-center"
    >
      <span class="material-symbols-outlined text-[40px] text-outline">videocam_off</span>
      <p class="mt-2 text-on-surface-variant">
        {{ liveUnits.length ? "No live feeds match these filters." : "No polling unit agent is live right now." }}
      </p>
      <p v-if="!liveUnits.length" class="mt-1 text-sm text-ui-muted">
        Feeds appear here as soon as an agent starts streaming.
      </p>
    </div>

    <template v-else>
      <section class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <article
          v-for="(unit, idx) in pageUnits"
          :key="unit.code"
          class="group ui-card overflow-hidden"
        >
          <div class="relative aspect-video bg-black">
            <LiveFeedPlayer
              :code="unit.code"
              :api-base="apiBase"
              :people-count="unit.people_count"
              :start-muted="true"
            />
            <div class="pointer-events-none absolute left-2 top-2 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
              LIVE
            </div>
            <button
              type="button"
              class="absolute right-2 top-2 flex items-center rounded bg-black/60 p-1 text-white opacity-0 transition hover:bg-black/80 group-hover:opacity-100 focus:opacity-100"
              :aria-label="`Fullscreen ${unit.name}`"
              @click="openFullscreen(idx)"
            >
              <span class="material-symbols-outlined text-[18px]">fullscreen</span>
            </button>
          </div>
          <div class="flex items-start justify-between gap-3 p-3">
            <div class="min-w-0">
              <p class="truncate text-sm font-semibold text-ui-text" :title="unit.name">{{ unit.name }}</p>
              <p class="truncate text-xs text-ui-muted">{{ unit.lga }} · {{ unit.ward }}</p>
              <p class="mt-0.5 font-label-caps text-[10px] text-outline">{{ unit.code }}</p>
            </div>
            <div class="shrink-0 text-right">
              <p class="text-sm font-bold text-action-green tabular-nums">{{ unit.people_count }} on site</p>
              <p class="text-[10px] text-ui-muted">{{ lastFrameLabel(unit) }}</p>
            </div>
          </div>
        </article>
      </section>

      <div v-if="pageCount > 1" class="flex items-center justify-center gap-3 text-sm">
        <button
          type="button"
          class="rounded-xl border border-outline-variant px-3 py-1.5 disabled:opacity-40"
          :disabled="page <= 1"
          @click="page--"
        >
          Previous
        </button>
        <span class="text-on-surface-variant">Page {{ page }} of {{ pageCount }} · {{ filtered.length }} live</span>
        <button
          type="button"
          class="rounded-xl border border-outline-variant px-3 py-1.5 disabled:opacity-40"
          :disabled="page >= pageCount"
          @click="page++"
        >
          Next
        </button>
      </div>
    </template>

    <LiveFeedFullscreenModal
      :open="fullscreenOpen"
      :units="fullscreenUnits"
      :start-index="fullscreenStartIndex"
      :api-base="apiBase"
      :frame-versions="frameVersions"
      @close="fullscreenOpen = false"
    />
  </div>
</template>
