<script setup lang="ts">
/**
 * Collation centres, as our officers report them: senatorial district centres (Senate election),
 * LGA centres grouped by senatorial district, and an LGA's ward centres. Each card shows the
 * centre's status, check-in, results received, the collation sheet and whether its figures match
 * what the level below adds up to.
 */
type Diff = { code: string; sheet: number; below: number; diff: number };
type Centre = {
  id: string | null;
  level: "ward" | "lga" | "district";
  level_label: string;
  area_key: string;
  area_label: string;
  lga: string | null;
  ward: string | null;
  senatorial_district: string | null;
  contest: string | null;
  contest_label: string | null;
  applies: boolean;
  sheet_form: string;
  officer_name: string | null;
  centre_status: string | null;
  centre_status_label: string | null;
  present: string[];
  results_received: number | null;
  signed: boolean | null;
  refusal_reason: string | null;
  objections: { against_label: string; note: string; at: string; by: string | null }[];
  sheet: {
    party_votes: Record<string, number>;
    total_votes: number;
    uploaded_at: string | null;
    uploaded_by: string | null;
    has_photo: boolean;
    sha256: string | null;
    seal_verified: boolean | null;
    device_check_ok: boolean | null;
  } | null;
  crosscheck: {
    below_label: string;
    expected: number;
    in_app: number;
    complete: boolean;
    below_party_votes: Record<string, number>;
    below_total: number;
    diffs: Diff[];
    mismatch: boolean;
  } | null;
  checked_in_at: string | null;
  updated_at: string | null;
};

type Elections = {
  days: { date: string; label: string; contests: { code: string; label: string; short: string }[] }[];
  default_day: string | null;
  default_contest: string | null;
};

const props = defineProps<{ orgId?: string | null }>();
const emit = defineEmits<{ (e: "error", msg: string): void }>();
const { authHeaders, apiBase } = useAdminAuth();

const elections = ref<Elections | null>(null);
const day = ref("");
const contest = ref("");
const districtCentres = ref<Centre[]>([]);
const lgaGroups = ref<{ district: string; centres: Centre[] }[]>([]);
const openLga = ref("");
const wardCentres = ref<Centre[]>([]);
const loading = ref(false);
const detail = ref<Centre | null>(null);
const photoUrl = ref("");

const PRESENT: Record<string, string> = {
  inec: "INEC collation officer", police: "Police", military: "Military / DSS",
  other_party_agents: "Other party agents", observers: "Observers", media: "Media",
};

const choices = computed(() =>
  (elections.value?.days ?? []).flatMap((d) => d.contests.map((c) => ({ key: `${d.date}|${c.code}`, day: d.date, contest: c.code, label: c.short || c.label, date: d.date }))),
);

function base(): Record<string, string> {
  const q: Record<string, string> = {};
  if (day.value) q.day = day.value;
  if (contest.value) q.contest = contest.value;
  if (props.orgId) q.org_id = props.orgId;
  return q;
}

async function fetchCentres(params: Record<string, string>) {
  const res = await $fetch<{ centres: Centre[] }>(`${apiBase}/admin/collation/centres`, { headers: authHeaders(), query: { ...base(), ...params } });
  return res.centres;
}

async function load() {
  loading.value = true;
  try {
    if (openLga.value) {
      wardCentres.value = await fetchCentres({ level: "ward", lga: openLga.value });
      return;
    }
    districtCentres.value = await fetchCentres({ level: "district" });
    lgaGroups.value = await Promise.all(
      districtCentres.value.map(async (d) => ({ district: d.area_label, centres: await fetchCentres({ level: "lga", district: d.area_label }) })),
    );
  } catch (e: unknown) {
    const detailMsg = (e as { data?: { detail?: string } })?.data?.detail;
    emit("error", typeof detailMsg === "string" ? detailMsg : "Could not load collation centres.");
  } finally {
    loading.value = false;
  }
}

function choose(c: { day: string; contest: string }) {
  day.value = c.day;
  contest.value = c.contest;
  void load();
}

function openWards(lga: string) {
  openLga.value = lga;
  void load();
}

function back() {
  openLga.value = "";
  void load();
}

async function showDetail(c: Centre) {
  detail.value = c;
  if (photoUrl.value) URL.revokeObjectURL(photoUrl.value);
  photoUrl.value = "";
  if (c.id && c.sheet?.has_photo) {
    try {
      const res = await fetch(`${apiBase}/admin/collation/centres/${c.id}/photo`, { headers: authHeaders() });
      if (res.ok) photoUrl.value = URL.createObjectURL(await res.blob());
    } catch {
      /* photo optional */
    }
  }
}

function statusTone(c: Centre) {
  if (c.crosscheck?.mismatch || c.centre_status === "disrupted" || ["inconclusive", "suspended", "cancelled"].includes(c.centre_status || "")) return "border-error";
  if (c.centre_status === "declared") return "border-action-green";
  if (c.centre_status === "in_progress") return "border-secondary";
  return "border-transparent";
}

function time(iso: string | null) {
  return iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
}

const summary = computed(() => {
  const list = openLga.value ? wardCentres.value : lgaGroups.value.flatMap((g) => g.centres);
  return {
    total: list.length,
    reported: list.filter((c) => c.id).length,
    checkedIn: list.filter((c) => c.checked_in_at).length,
    declared: list.filter((c) => c.centre_status === "declared").length,
    sheets: list.filter((c) => c.sheet).length,
    mismatches: list.filter((c) => c.crosscheck?.mismatch).length,
  };
});

onMounted(async () => {
  try {
    elections.value = await $fetch<Elections>(`${apiBase}/public/audit/elections`);
    day.value = elections.value.default_day || elections.value.days[0]?.date || "";
    contest.value = elections.value.default_contest || elections.value.days[0]?.contests[0]?.code || "";
  } catch {
    elections.value = null;
  }
  await load();
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <div>
      <h1 class="font-headline-md text-2xl font-bold text-primary">Collation Centres</h1>
      <p class="text-sm text-on-surface-variant">
        Ward, LGA and senatorial district collation, reported by our officers. Each sheet is checked against what the
        level below adds up to.
      </p>
    </div>

    <div v-if="choices.length" class="flex flex-wrap gap-2 rounded-xl bg-surface-container-lowest p-3 shadow-sm" role="tablist" aria-label="Election">
      <button
        v-for="c in choices"
        :key="c.key"
        type="button"
        role="tab"
        :aria-selected="day === c.day && contest === c.contest"
        class="rounded-lg px-3 py-2 text-left text-xs font-semibold"
        :class="day === c.day && contest === c.contest ? 'bg-deep-navy text-pure-white' : 'bg-surface-container-low text-primary hover:bg-surface-container'"
        @click="choose(c)"
      >
        <span class="block font-normal opacity-70">{{ c.date }}</span>{{ c.label }}
      </button>
    </div>

    <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <div v-for="[label, value, warn] in ([
        ['Centres', summary.total, false], ['Reported', summary.reported, false], ['Officer checked in', summary.checkedIn, false],
        ['Declared', summary.declared, false], ['Sheets received', summary.sheets, false], ['Figures differ', summary.mismatches, true],
      ] as const)" :key="label" class="rounded-xl bg-surface-container-lowest p-4 shadow-sm">
        <p class="text-xs uppercase text-outline">{{ label }}</p>
        <p class="mt-1 text-2xl font-bold" :class="warn && value ? 'text-error' : 'text-primary'">{{ value }}</p>
      </div>
    </div>

    <p v-if="loading" class="text-sm text-outline">Loading…</p>

    <!-- Wards of one LGA -->
    <template v-if="openLga">
      <div class="flex items-center gap-2">
        <button type="button" class="rounded-lg bg-surface-container-low px-3 py-1.5 text-sm font-semibold text-primary" @click="back">← All LGAs</button>
        <h2 class="text-lg font-bold text-primary">{{ openLga }}: ward collation centres</h2>
      </div>
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <CollationCentreCard v-for="c in wardCentres" :key="c.area_key" :centre="c" :tone="statusTone(c)" @open="showDetail(c)" />
      </div>
    </template>

    <template v-else>
      <template v-if="districtCentres.some((d) => d.applies)">
        <h2 class="text-sm font-semibold uppercase text-outline">Senatorial district collation (Senate)</h2>
        <div class="grid gap-3 sm:grid-cols-3">
          <CollationCentreCard v-for="c in districtCentres" :key="c.area_key" :centre="c" :tone="statusTone(c)" @open="showDetail(c)" />
        </div>
      </template>
      <div v-for="g in lgaGroups" :key="g.district" class="flex flex-col gap-2">
        <h2 class="text-sm font-semibold uppercase text-outline">{{ g.district }}: LGA collation centres</h2>
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <CollationCentreCard v-for="c in g.centres" :key="c.area_key" :centre="c" :tone="statusTone(c)" show-wards @open="showDetail(c)" @wards="openWards(c.lga || '')" />
        </div>
      </div>
    </template>

    <!-- Detail -->
    <div v-if="detail" class="fixed inset-0 z-50 flex justify-end bg-black/40" @click.self="detail = null">
      <aside class="h-full w-full max-w-xl overflow-y-auto bg-surface-container-lowest p-6 shadow-xl">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-xs uppercase text-outline">{{ detail.level_label }} · {{ detail.contest_label }}</p>
            <h2 class="text-xl font-bold text-primary">{{ detail.area_label }}</h2>
            <p class="text-sm text-on-surface-variant">
              {{ detail.officer_name || "No officer report yet" }}<template v-if="detail.checked_in_at"> · checked in {{ time(detail.checked_in_at) }}</template>
            </p>
          </div>
          <button type="button" class="rounded-full p-2 hover:bg-surface-container" aria-label="Close" @click="detail = null">
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>

        <dl class="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div class="rounded-lg bg-surface-container-low p-3"><dt class="text-xs text-outline">Status</dt><dd class="font-semibold">{{ detail.centre_status_label || "Not reported" }}</dd></div>
          <div class="rounded-lg bg-surface-container-low p-3"><dt class="text-xs text-outline">Results received</dt><dd class="font-semibold">{{ detail.results_received ?? "—" }} of {{ detail.crosscheck?.expected ?? "—" }}</dd></div>
          <div class="rounded-lg bg-surface-container-low p-3"><dt class="text-xs text-outline">Sign-off</dt><dd class="font-semibold">{{ detail.signed === true ? "Signed" : detail.signed === false ? `Declined: ${detail.refusal_reason || ""}` : "—" }}</dd></div>
          <div class="rounded-lg bg-surface-container-low p-3"><dt class="text-xs text-outline">Present</dt><dd class="font-semibold">{{ detail.present.map((p) => PRESENT[p] || p).join(", ") || "—" }}</dd></div>
        </dl>

        <section v-if="detail.crosscheck" class="mt-5">
          <h3 class="font-semibold text-primary">{{ detail.sheet_form }} against the {{ detail.crosscheck.below_label }}</h3>
          <p class="text-xs text-on-surface-variant">
            {{ detail.crosscheck.in_app }} of {{ detail.crosscheck.expected }} in the app{{ detail.crosscheck.complete ? " (complete)" : ": figures below are partial" }}.
          </p>
          <p v-if="detail.crosscheck.mismatch" class="mt-2 rounded-lg bg-error-container px-3 py-2 text-sm font-semibold text-error">
            The sheet's figures differ from the {{ detail.crosscheck.below_label }}.
          </p>
          <table class="mt-2 w-full text-sm">
            <thead class="text-xs uppercase text-outline"><tr><th class="py-1 text-left">Party</th><th class="text-right">Sheet</th><th class="text-right">Below</th><th class="text-right">Difference</th></tr></thead>
            <tbody>
              <tr v-for="code in Array.from(new Set([...Object.keys(detail.sheet?.party_votes || {}), ...Object.keys(detail.crosscheck.below_party_votes)]))" :key="code" class="border-t border-outline-variant/20">
                <td class="py-1 font-semibold">{{ code }}</td>
                <td class="text-right tabular-nums">{{ (detail.sheet?.party_votes[code] ?? 0).toLocaleString() }}</td>
                <td class="text-right tabular-nums">{{ (detail.crosscheck.below_party_votes[code] ?? 0).toLocaleString() }}</td>
                <td class="text-right tabular-nums" :class="(detail.sheet?.party_votes[code] ?? 0) - (detail.crosscheck.below_party_votes[code] ?? 0) ? 'font-bold text-error' : 'text-outline'">
                  {{ ((detail.sheet?.party_votes[code] ?? 0) - (detail.crosscheck.below_party_votes[code] ?? 0)).toLocaleString() }}
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="!detail.sheet" class="mt-2 text-sm text-outline">No {{ detail.sheet_form }} sent yet.</p>
        </section>

        <section v-if="photoUrl" class="mt-5">
          <h3 class="font-semibold text-primary">{{ detail.sheet_form }} photo</h3>
          <a :href="photoUrl" target="_blank" rel="noopener"><img :src="photoUrl" :alt="`${detail.sheet_form} for ${detail.area_label}`" class="mt-2 w-full rounded-lg" /></a>
          <p class="mt-1 text-xs text-outline">Sent by {{ detail.sheet?.uploaded_by }} at {{ time(detail.sheet?.uploaded_at || null) }}</p>
          <p class="mt-1 text-xs" :class="detail.sheet?.seal_verified ? 'text-deep-navy' : 'text-error'">
            <span class="material-symbols-outlined align-middle text-[14px]">{{ detail.sheet?.seal_verified ? "verified" : "gpp_maybe" }}</span>
            {{ detail.sheet?.seal_verified ? "Sealed at capture: the fingerprint matches the one the app made when the photo was taken." : "No verified capture seal on this photo." }}
            <template v-if="detail.sheet?.device_check_ok === false"> Device check flagged issues at capture.</template>
          </p>
          <p v-if="detail.sheet?.sha256" class="mt-1 break-all font-mono text-[10px] text-outline">SHA-256 {{ detail.sheet.sha256 }}</p>
        </section>

        <section v-if="detail.objections.length" class="mt-5">
          <h3 class="font-semibold text-primary">Objections</h3>
          <ul class="mt-2 space-y-2">
            <li v-for="(o, i) in detail.objections" :key="i" class="rounded-lg bg-surface-container-low p-3 text-sm">
              <p class="font-semibold">Against the {{ o.against_label.toLowerCase() }} · {{ time(o.at) }}</p>
              <p class="text-on-surface-variant">{{ o.note }}</p>
            </li>
          </ul>
        </section>
      </aside>
    </div>
  </div>
</template>
