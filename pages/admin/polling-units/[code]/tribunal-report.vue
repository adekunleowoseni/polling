<template>
  <div class="mx-auto max-w-4xl px-4 py-8 sm:px-6">
    <div class="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
      <NuxtLink to="/admin/dashboard" class="text-sm text-ui-muted hover:text-ui-text">← Back to dashboard</NuxtLink>
      <button
        type="button"
        class="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
        @click="window.print()"
      >
        Print / Save as PDF
      </button>
    </div>

    <div v-if="loading" class="text-sm text-ui-muted">Loading…</div>
    <p v-else-if="error" class="text-sm text-red-500">{{ error }}</p>

    <article v-else-if="report" class="space-y-6 rounded-2xl border border-ui-border/50 bg-ui-surface p-8 text-sm leading-relaxed text-ui-text">
      <header class="border-b border-ui-border/40 pb-4">
        <h1 class="text-lg font-bold">Polling unit report — {{ report.polling_unit_name }}</h1>
        <p class="text-xs text-ui-muted">{{ report.code }} · {{ report.ward }}, {{ report.lga }}, {{ report.state }}</p>
        <p class="mt-1 text-xs text-ui-muted">Generated {{ formatWhen(report.generated_at) }}</p>
      </header>

      <section v-if="report.irregularity_summary.length">
        <h2 class="font-semibold text-red-600">Irregularities identified</h2>
        <ul class="mt-2 list-inside list-disc space-y-1 text-xs">
          <li v-for="(note, idx) in report.irregularity_summary" :key="idx">{{ note }}</li>
        </ul>
      </section>
      <p v-else class="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-emerald-700">
        No irregularities flagged for this unit at time of generation.
      </p>

      <section v-if="report.legal_actions && Object.keys(report.legal_actions).length">
        <h2 class="font-semibold">Legal actions at the unit</h2>
        <p class="mt-0.5 text-xs text-ui-muted">From our agent's server-stamped reports on {{ report.legal_actions.day }}.</p>
        <table class="mt-2 w-full text-left text-xs">
          <tbody>
            <tr v-for="row in legalRows" :key="row.label" class="border-b border-ui-border/20">
              <th class="w-1/3 py-1.5 pr-3 font-medium text-ui-muted">{{ row.label }}</th>
              <td class="py-1.5">
                <template v-if="Array.isArray(row.value)">
                  <span v-if="!row.value.length" class="text-ui-muted">None</span>
                  <ul v-else class="list-inside list-disc">
                    <li v-for="(item, idx) in row.value" :key="idx">{{ item }}</li>
                  </ul>
                </template>
                <template v-else>{{ row.value ?? "Not reported" }}</template>
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section>
        <h2 class="font-semibold">Figures at a glance</h2>
        <table class="mt-2 w-full text-left text-xs">
          <thead>
            <tr class="border-b border-ui-border/40 text-ui-muted">
              <th class="py-1 pr-3">Registered</th>
              <th class="py-1 pr-3">Accredited</th>
              <th class="py-1 pr-3">Agent figure</th>
              <th class="py-1 pr-3">Official figure</th>
              <th class="py-1 pr-3">IReV image</th>
              <th class="py-1">External PVT</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="py-1 pr-3">{{ report.registered_voters?.toLocaleString() ?? "—" }}</td>
              <td class="py-1 pr-3">{{ report.accredited_voters?.toLocaleString() ?? "—" }}</td>
              <td class="py-1 pr-3 font-semibold">{{ report.agent_votes?.toLocaleString() ?? "—" }}</td>
              <td class="py-1 pr-3">
                {{ report.official_votes?.toLocaleString() ?? "not yet checked" }}
                <span v-if="report.official_source" class="text-[10px] text-ui-muted">({{ report.official_source }})</span>
              </td>
              <td class="py-1 pr-3">
                <span v-if="report.irev_image_uploaded === true" class="text-emerald-600">Uploaded</span>
                <span v-else-if="report.irev_image_uploaded === false" class="text-red-600">Missing</span>
                <span v-else class="text-ui-muted">Not checked</span>
              </td>
              <td class="py-1">
                <span v-if="report.external_pvt_votes !== null">
                  {{ report.external_pvt_votes?.toLocaleString() }} ({{ report.external_pvt_source }})
                </span>
                <span v-else class="text-ui-muted">Not entered</span>
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section>
        <h2 class="font-semibold">Result-sheet submissions ({{ report.result_sheets.length }})</h2>
        <ul class="mt-2 space-y-2 text-xs">
          <li v-for="rs in report.result_sheets" :key="rs.id" class="rounded-lg border border-ui-border/30 p-3">
            <p>
              Version {{ rs.version }} · {{ rs.votes.toLocaleString() }} votes · captured
              {{ formatWhen(rs.received_at) }}
            </p>
            <p class="mt-1 break-all font-mono text-[10px] text-ui-muted">SHA-256: {{ rs.sha256 }}</p>
            <p v-if="rs.ipfs_cid" class="mt-1 break-all font-mono text-[10px] text-ui-muted">IPFS: {{ rs.ipfs_cid }}</p>
            <NuxtLink :to="`/admin/result-sheets/${rs.id}/certificate`" target="_blank" class="no-print text-emerald-600 hover:underline">
              View certificate →
            </NuxtLink>
            <NuxtLink :to="`/verify?q=${rs.sha256}`" target="_blank" class="no-print ml-2 text-emerald-600 hover:underline">
              Verify →
            </NuxtLink>
          </li>
        </ul>
      </section>

      <section>
        <h2 class="font-semibold">Witness statements ({{ report.witness_statements.length }})</h2>
        <div v-if="!report.witness_statements.length" class="mt-2 text-xs text-ui-muted">
          No witness statements recorded for this unit.
        </div>
        <ul v-else class="mt-2 space-y-3 text-xs">
          <li v-for="ws in report.witness_statements" :key="ws.id" class="rounded-lg border border-ui-border/30 p-3">
            <p class="font-medium">
              {{ ws.agent_name || "Agent" }} — {{ ws.incident_category.replace("_", " ") }}
              <span class="text-ui-muted">({{ formatWhen(ws.submitted_at) }})</span>
            </p>
            <p class="mt-1 whitespace-pre-wrap">{{ ws.narrative }}</p>
            <p v-if="ws.attested_name" class="mt-2 text-[11px] text-ui-muted">
              Attested by <span class="font-semibold text-ui-text">{{ ws.attested_name }}</span>, physically present at the unit,
              {{ formatWhen(ws.attested_at || ws.submitted_at) }}.
            </p>
            <p v-else class="mt-2 text-[11px] text-ui-muted">Not attested.</p>
            <div v-if="ws.people_present.length" class="mt-2">
              <p class="text-[10px] font-semibold uppercase tracking-wide text-ui-muted">Others present</p>
              <ul class="mt-1 list-inside list-disc">
                <li v-for="(p, idx) in ws.people_present" :key="idx">
                  {{ p.name }}<span v-if="p.role"> — {{ p.role }}</span><span v-if="p.phone"> ({{ p.phone }})</span>
                </li>
              </ul>
            </div>
          </li>
        </ul>
      </section>

      <section v-if="report.unit_record?.length">
        <h2 class="font-semibold">Unit record ({{ report.unit_record.length }} reports)</h2>
        <p class="mt-0.5 text-xs text-ui-muted">
          Every report from the unit, as received by the server (West Africa Time). Withdrawn reports are kept and marked.
          Photo fingerprints are SHA-256 hashes committed to the evidence ledger.
        </p>
        <ol class="mt-2 space-y-1.5 text-xs">
          <li v-for="r in report.unit_record" :key="r.id" class="border-l-2 pl-3" :class="r.withdrawn ? 'border-ui-border text-ui-muted line-through' : 'border-red-500/40'">
            <span class="font-mono">{{ r.time_wat }}</span> · <span v-if="r.election" class="font-semibold">{{ r.election }}: </span><span class="font-medium">{{ r.report }}</span><template v-if="r.detail">: {{ r.detail }}</template>
            <span class="text-ui-muted"> — {{ r.by }}<template v-if="r.withdrawn"> (withdrawn)</template></span>
            <span v-if="r.note" class="block text-ui-muted">“{{ r.note }}”</span>
            <span v-for="ph in r.photos" :key="ph.id" class="block font-mono text-[10px] text-ui-muted">photo ({{ ph.kind }}) sha256 {{ ph.sha256 }}</span>
          </li>
        </ol>
      </section>
    </article>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ layout: "default" });

type ResultSheetBrief = {
  id: string;
  version: number;
  votes: number;
  sha256: string;
  ipfs_cid?: string | null;
  received_at: string;
};

type WitnessPersonPresent = { name: string; role: string | null; phone: string | null };

type WitnessStatement = {
  id: string;
  agent_name: string | null;
  incident_category: string;
  narrative: string;
  people_present: WitnessPersonPresent[];
  submitted_at: string;
  attested_name?: string | null;
  attested_at?: string | null;
};

type TribunalReport = {
  code: string;
  polling_unit_name: string;
  state: string;
  ward: string;
  lga: string;
  registered_voters: number | null;
  accredited_voters: number | null;
  agent_votes: number | null;
  official_votes: number | null;
  official_source: string | null;
  irev_image_uploaded: boolean | null;
  external_pvt_source: string | null;
  external_pvt_votes: number | null;
  result_sheets: ResultSheetBrief[];
  witness_statements: WitnessStatement[];
  irregularity_summary: string[];
  legal_actions?: Record<string, any>;
  unit_record?: {
    id: string;
    time_wat: string;
    report: string;
    election?: string | null;
    detail: string;
    note: string;
    by: string;
    withdrawn: boolean;
    photos: { id: string; kind: string; sha256: string }[];
  }[];
  generated_at: string;
};

const route = useRoute();

function electionRows(e: Record<string, any>, tag = "") {
  return [
    { label: `${tag}EC8A sign-off`, value: e.ec8a_signature },
    { label: `${tag}Collation sheet (EC8B) sign-off`, value: e.collation_signature },
    { label: `${tag}Stamped duplicate EC8A received`, value: e.ec8a_duplicate_received },
    { label: `${tag}Rejected ballots`, value: e.rejected_ballots },
    { label: `${tag}IReV upload failure claimed`, value: e.irev_failure_claimed },
    { label: `${tag}EC60E photos`, value: e.ec60e_photos },
  ];
}
const legalRows = computed(() => {
  const l = report.value?.legal_actions || {};
  // On a day with several elections, each has its own EC8A, sign-off, IReV upload and rejected ballots.
  const perElection = l.elections
    ? Object.entries(l.elections as Record<string, Record<string, any>>).flatMap(([name, e]) => electionRows(e, `${name}: `))
    : electionRows(l);
  return [
    ...perElection,
    { label: "BVAS accredited count at close", value: l.bvas_accredited_final },
    { label: "Objections lodged", value: l.objections || [] },
    { label: "Offences reported to security", value: l.offences_reported || [] },
    { label: "Handed to the legal team", value: l.handed_to_legal_team || [] },
  ];
});
const config = useRuntimeConfig();
const apiBase = config.public.apiBase;
const { authHeaders, requireAdmin } = useAdminAuth();

const report = ref<TribunalReport | null>(null);
const loading = ref(true);
const error = ref("");

function formatWhen(iso: string) {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

onMounted(async () => {
  if (!requireAdmin()) return;
  try {
    report.value = await $fetch<TribunalReport>(
      `${apiBase}/admin/polling-units/${route.params.code}/tribunal-report`,
      { headers: authHeaders() },
    );
  } catch {
    error.value = "Could not load a report for this polling unit.";
  } finally {
    loading.value = false;
  }
});
</script>
