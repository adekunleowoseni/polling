<script setup lang="ts">
/** One collation centre as a card: status, officer check-in, results in, sheet and figure check. */
defineProps<{
  centre: {
    area_label: string;
    applies: boolean;
    sheet_form: string;
    officer_name: string | null;
    centre_status: string | null;
    centre_status_label: string | null;
    results_received: number | null;
    signed: boolean | null;
    objections: unknown[];
    sheet: { total_votes: number } | null;
    crosscheck: { expected: number; in_app: number; mismatch: boolean; complete: boolean } | null;
    checked_in_at: string | null;
  };
  tone: string;
  showWards?: boolean;
}>();
const emit = defineEmits<{ (e: "open"): void; (e: "wards"): void }>();
</script>

<template>
  <div
    class="flex flex-col gap-2 rounded-xl border-l-4 bg-surface-container-lowest p-4 shadow-sm"
    :class="[tone, centre.applies ? '' : 'opacity-60']"
  >
    <button type="button" class="flex flex-col gap-2 text-left" :disabled="!centre.applies" @click="emit('open')">
      <div class="flex items-start justify-between gap-2">
        <p class="font-semibold text-primary">{{ centre.area_label }}</p>
        <span
          class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold"
          :class="centre.centre_status === 'declared' ? 'bg-action-green/15 text-deep-navy' : centre.centre_status ? 'bg-secondary-fixed text-on-secondary-fixed' : 'bg-surface-container-high text-outline'"
        >
          {{ !centre.applies ? "Not held" : centre.centre_status_label || "No report" }}
        </span>
      </div>
      <template v-if="centre.applies">
        <p class="text-xs text-on-surface-variant">
          {{ centre.officer_name || "No officer report" }}
          <span :class="centre.checked_in_at ? 'text-deep-navy' : 'text-secondary'"> · {{ centre.checked_in_at ? "checked in" : "not checked in" }}</span>
        </p>
        <div v-if="centre.crosscheck" class="text-xs text-on-surface-variant">
          Results in app: {{ centre.crosscheck.in_app }}/{{ centre.crosscheck.expected }}
          <template v-if="centre.results_received != null"> · at centre: {{ centre.results_received }}</template>
        </div>
        <div class="flex flex-wrap gap-1.5 text-[11px]">
          <span v-if="centre.sheet" class="rounded-full bg-action-green/15 px-2 py-0.5 font-semibold text-deep-navy">{{ centre.sheet_form }}: {{ centre.sheet.total_votes.toLocaleString() }} votes</span>
          <span v-else class="rounded-full bg-surface-container-high px-2 py-0.5 font-semibold text-outline">No {{ centre.sheet_form }}</span>
          <span v-if="centre.crosscheck?.mismatch" class="rounded-full bg-error-container px-2 py-0.5 font-bold text-error">Figures differ</span>
          <span v-if="centre.signed === false" class="rounded-full bg-error-container px-2 py-0.5 font-semibold text-error">Not signed</span>
          <span v-if="centre.objections.length" class="rounded-full bg-secondary-fixed px-2 py-0.5 font-semibold text-on-secondary-fixed">{{ centre.objections.length }} objection(s)</span>
        </div>
      </template>
    </button>
    <button v-if="showWards" type="button" class="self-start text-xs font-semibold text-electric-pink hover:underline" @click="emit('wards')">
      Ward centres →
    </button>
  </div>
</template>
