<script setup lang="ts">
import {
  CONDITION_LABELS,
  conditionClass,
  type Inspection,
  type InspectionItem,
  type InspectionLine,
} from "~/composables/useInspections";

const props = defineProps<{ inspection: Inspection }>();

const { loadPhotoUrl } = useInspections();
const toast = useToast();
const openingPhoto = ref("");

const groups = computed(() => [
  { id: "sensitive", label: "Sensitive materials", items: props.inspection.items.filter((i) => i.sensitive) },
  { id: "other", label: "Non-sensitive materials", items: props.inspection.items.filter((i) => !i.sensitive) },
]);

/** The serial range disagrees with the quantity, or runs backwards: the same check the server flags. */
function serialMismatch(line: InspectionLine) {
  if (line.serial_count === null) return false;
  if (line.serial_count < 1) return true;
  return line.quantity !== null && line.serial_count !== line.quantity;
}

function quantityMismatch(line: InspectionLine) {
  return line.quantity !== null && line.expected_quantity !== null && line.quantity !== line.expected_quantity;
}

function hasExpected(item: InspectionItem) {
  return item.lines.some((l) => l.expected_quantity !== null);
}

function bvasChecks(line: InspectionLine) {
  return [
    { label: "Powers on", ok: line.bvas_powers_on },
    { label: "Correct unit", ok: line.bvas_correct_unit },
    { label: "Authenticates", ok: line.bvas_authentication_ok },
  ];
}

function num(n: number | null) {
  return n === null ? "—" : n.toLocaleString();
}

async function openPhoto(id: string) {
  // Open the tab synchronously so the popup blocker treats it as a user action.
  const win = window.open("", "_blank");
  openingPhoto.value = id;
  try {
    const url = await loadPhotoUrl(id);
    if (win) win.location.href = url;
    else window.location.href = url;
  } catch {
    win?.close();
    toast.error("Could not load that photo.");
  } finally {
    openingPhoto.value = "";
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <section v-for="group in groups" :key="group.id" class="flex flex-col gap-3">
      <h3 class="font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline">{{ group.label }}</h3>
      <div
        v-for="item in group.items"
        :key="item.key"
        class="overflow-hidden rounded-xl border"
        :class="item.condition === 'complete' ? 'border-outline-variant/40' : 'border-error/40'"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 bg-surface-container-low px-4 py-2.5">
          <p class="text-sm font-semibold text-on-surface">{{ item.label }}</p>
          <div class="flex items-center gap-2 text-xs">
            <span class="text-outline">Total: <span class="font-semibold text-on-surface">{{ num(item.total_quantity) }}</span></span>
            <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold" :class="conditionClass(item.condition)">
              {{ CONDITION_LABELS[item.condition] || item.condition }}
            </span>
          </div>
        </div>
        <div v-if="item.lines.length" class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead>
              <tr class="border-b border-outline-variant/30 text-outline">
                <th class="px-4 py-2 font-medium">Particulars</th>
                <th class="px-4 py-2 text-right font-medium">Quantity</th>
                <th v-if="hasExpected(item)" class="px-4 py-2 text-right font-medium">Expected</th>
                <th class="px-4 py-2 font-medium">Serial from</th>
                <th class="px-4 py-2 font-medium">Serial to</th>
                <th class="px-4 py-2 text-right font-medium">Serials covered</th>
                <th v-if="item.key === 'bvas'" class="px-4 py-2 font-medium">Functionality check</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(line, idx) in item.lines"
                :key="idx"
                class="border-b border-outline-variant/20 last:border-0"
                :class="serialMismatch(line) || quantityMismatch(line) ? 'bg-error/5' : ''"
              >
                <td class="px-4 py-2 text-on-surface">{{ line.particulars || "—" }}</td>
                <td class="px-4 py-2 text-right font-mono" :class="quantityMismatch(line) ? 'font-semibold text-error' : 'text-on-surface'">
                  {{ num(line.quantity) }}
                </td>
                <td v-if="hasExpected(item)" class="px-4 py-2 text-right font-mono text-on-surface">{{ num(line.expected_quantity) }}</td>
                <td class="px-4 py-2 font-mono text-on-surface">{{ line.serial_from || "—" }}</td>
                <td class="px-4 py-2 font-mono text-on-surface">{{ line.serial_to || "—" }}</td>
                <td class="px-4 py-2 text-right font-mono" :class="serialMismatch(line) ? 'font-semibold text-error' : 'text-on-surface'">
                  {{ num(line.serial_count) }}
                  <span v-if="serialMismatch(line)" class="material-symbols-outlined align-middle text-[14px]" title="Doesn't match the quantity">warning</span>
                </td>
                <td v-if="item.key === 'bvas'" class="px-4 py-2">
                  <div class="flex flex-wrap gap-1">
                    <span
                      v-for="check in bvasChecks(line)"
                      :key="check.label"
                      class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      :class="
                        check.ok === true
                          ? 'bg-action-green/15 text-action-green'
                          : check.ok === false
                            ? 'bg-error/15 text-error'
                            : 'bg-surface-container-high text-outline'
                      "
                    >
                      {{ check.label }}{{ check.ok === null ? ": not tested" : "" }}
                    </span>
                    <span
                      v-if="line.bvas_battery_pct !== null"
                      class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      :class="line.bvas_battery_pct < 30 ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-surface-container-high text-on-surface'"
                    >
                      Battery {{ line.bvas_battery_pct }}%
                    </span>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="px-4 py-2 text-xs text-outline">No batches recorded.</p>
        <p v-if="item.notes" class="border-t border-outline-variant/20 px-4 py-2 text-xs text-on-surface">
          <span class="font-semibold text-outline">Notes:</span> {{ item.notes }}
        </p>
        <div v-if="item.photos?.length" class="flex flex-wrap items-center gap-2 border-t border-outline-variant/20 px-4 py-2 text-xs">
          <span class="font-semibold text-outline">Photos:</span>
          <button
            v-for="(photo, idx) in item.photos"
            :key="photo.id"
            type="button"
            class="inline-flex items-center gap-1 rounded-lg border border-outline-variant/40 px-2 py-1 text-on-surface hover:bg-surface-container-low disabled:opacity-60"
            :disabled="openingPhoto === photo.id"
            :title="`SHA-256 ${photo.sha256}`"
            @click="openPhoto(photo.id)"
          >
            <span class="material-symbols-outlined text-[14px]">photo_camera</span>
            {{ openingPhoto === photo.id ? "Opening…" : `Photo ${idx + 1}` }}
          </button>
        </div>
      </div>
    </section>
  </div>
</template>
