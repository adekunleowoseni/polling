<script setup lang="ts">
/**
 * Evidence Act 2011 (as amended 2023), s.84(2): what the platform records for each of the four
 * conditions a court must find before admitting computer-generated evidence.
 */
definePageMeta({ layout: "admin" });

type CaptureStat = {
  kind: string;
  total: number;
  sealed: number;
  seal_matches: number;
  unsealed_legacy: number;
  device_check_ok: number;
  device_check_issues: number;
  no_device_check: number;
};

type Report = {
  generated_at: string;
  days: number;
  regular_use: {
    agents_total: number;
    agents_with_drill: number;
    agents_with_passed_drill: number;
    drills_total: number;
    activity_by_day: { date: string; sign_ins: number; drills: number; captures: number; typed_results: number }[];
  };
  ordinary_inputs: {
    captures: CaptureStat[];
    result_sheet_corrections: number;
    result_sheet_corrections_with_reason: number;
    typed_results: number;
    typed_results_corrected: number;
    typed_result_versions_kept: number;
    rejections_total: number;
    rejections_by_reason: { reason: string; count: number }[];
    recent_rejections: { entity_type: string; code: string | null; reason: string; capture_source: string | null; created_at: string }[];
  };
  operating_properly: {
    uptime: { minutes_measured: number; minutes_up: number; uptime_percent: number | null; server_errors: number; measured_from: string | null };
    recent_errors: { at: string; method: string; path: string; status: number; error: string | null }[];
    drills_total: number;
    drills_passed: number;
  };
  output_matches_input: {
    ledger: { valid: boolean; entries: number; broken_at_seq: number | null };
    rehash_checked: number;
    rehash_mismatches: { id: string; code: string; stored_sha256: string | null; expected_sha256: string }[];
    access_log_entries: number;
  };
};

type Drill = {
  id: string;
  agent_name: string;
  platform: string | null;
  created_at: string;
  passed: boolean;
  seal_error: string | null;
  device_check_issues: string[];
};

const { apiBase, authHeaders, requireAdmin } = useAdminAuth();
const days = ref(30);
const report = ref<Report | null>(null);
const drills = ref<Drill[]>([]);
const loading = ref(true);
const error = ref("");

const KIND_LABELS: Record<string, string> = {
  result_sheet: "EC8A result sheets",
  inspection_photo: "Inspection photos",
  unit_photo: "Unit & incident photos",
  feed_snap: "Live-feed snaps",
  collation_sheet: "Collation sheets (EC8B, EC8C, district)",
};

async function load() {
  loading.value = true;
  error.value = "";
  try {
    const [r, d] = await Promise.all([
      $fetch<Report>(`${apiBase}/admin/evidence-compliance`, { headers: authHeaders(), query: { days: days.value } }),
      $fetch<Drill[]>(`${apiBase}/admin/evidence-compliance/drills`, { headers: authHeaders(), query: { limit: 100 } }),
    ]);
    report.value = r;
    drills.value = d;
  } catch {
    error.value = "Could not load the compliance report.";
  } finally {
    loading.value = false;
  }
}

watch(days, load);
onMounted(() => {
  if (requireAdmin()) void load();
});

const when = (iso: string) => new Date(iso).toLocaleString();
const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "—");

const status = computed(() => {
  const r = report.value;
  if (!r) return null;
  const caps = r.ordinary_inputs.captures;
  const sealed = caps.reduce((s, c) => s + c.sealed, 0);
  const matches = caps.reduce((s, c) => s + c.seal_matches, 0);
  const issues = caps.reduce((s, c) => s + c.device_check_issues, 0);
  return {
    a: r.regular_use.agents_total > 0 && r.regular_use.agents_with_passed_drill === r.regular_use.agents_total,
    b: r.ordinary_inputs.result_sheet_corrections === r.ordinary_inputs.result_sheet_corrections_with_reason,
    c: (r.operating_properly.uptime.uptime_percent ?? 0) >= 99 && issues === 0,
    d: r.output_matches_input.ledger.valid && r.output_matches_input.rehash_mismatches.length === 0 && matches === sealed,
  };
});

function badge(ok: boolean | undefined) {
  return ok ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : "bg-amber-500/15 text-amber-700 dark:text-amber-400";
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p class="text-xs font-semibold uppercase tracking-wide text-outline">Evidence Act 2011 (as amended 2023)</p>
        <h1 class="mt-1 text-2xl font-bold tracking-tight text-primary">Section 84(2) compliance</h1>
        <p class="mt-1 max-w-3xl text-sm text-outline">
          A court admits computer-generated evidence only if four conditions are shown. This page shows what the
          platform records for each one across your agents. For a single record, open its certificate from the result
          sheets list. The certificate must still be signed under s.84(4) by a responsible person.
        </p>
      </div>
      <label class="flex items-center gap-2 text-sm">
        <span class="text-outline">Period</span>
        <select v-model.number="days" class="ui-input w-auto">
          <option :value="7">Last 7 days</option>
          <option :value="30">Last 30 days</option>
          <option :value="90">Last 90 days</option>
          <option :value="366">Last year</option>
        </select>
      </label>
    </div>

    <p v-if="loading" class="text-sm text-outline">Loading…</p>
    <p v-else-if="error" class="text-sm text-red-500">{{ error }}</p>

    <template v-else-if="report && status">
      <!-- (a) Regular use -->
      <section class="ui-card space-y-3 p-5">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="font-semibold">(a) Regular use</h2>
            <p class="text-xs text-outline">The computer was in regular use for the activity. Agents use the app throughout the election period, with test drills before polling day; dated activity logs record this.</p>
          </div>
          <span class="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold" :class="badge(status.a)">{{ status.a ? "All agents drilled" : "Drills outstanding" }}</span>
        </div>
        <dl class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt class="text-xs text-outline">Agents</dt><dd class="text-lg font-semibold">{{ report.regular_use.agents_total }}</dd></div>
          <div><dt class="text-xs text-outline">Ran a test drill</dt><dd class="text-lg font-semibold">{{ report.regular_use.agents_with_drill }} <span class="text-xs text-outline">({{ pct(report.regular_use.agents_with_drill, report.regular_use.agents_total) }})</span></dd></div>
          <div><dt class="text-xs text-outline">Passed a drill</dt><dd class="text-lg font-semibold">{{ report.regular_use.agents_with_passed_drill }}</dd></div>
          <div><dt class="text-xs text-outline">Drills run</dt><dd class="text-lg font-semibold">{{ report.regular_use.drills_total }}</dd></div>
        </dl>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead><tr class="border-b border-ui-border/40 text-outline"><th class="py-1 pr-3">Date</th><th class="py-1 pr-3">Sign-ins</th><th class="py-1 pr-3">Drills</th><th class="py-1 pr-3">Captures</th><th class="py-1">Typed results</th></tr></thead>
            <tbody>
              <tr v-for="d in report.regular_use.activity_by_day" :key="d.date" class="border-b border-ui-border/20">
                <td class="py-1 pr-3">{{ d.date }}</td><td class="py-1 pr-3">{{ d.sign_ins }}</td><td class="py-1 pr-3">{{ d.drills }}</td><td class="py-1 pr-3">{{ d.captures }}</td><td class="py-1">{{ d.typed_results }}</td>
              </tr>
              <tr v-if="!report.regular_use.activity_by_day.length"><td colspan="5" class="py-2 text-outline">No activity in this period.</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- (b) Ordinary inputs -->
      <section class="ui-card space-y-3 p-5">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="font-semibold">(b) Ordinary inputs</h2>
            <p class="text-xs text-outline">The information was supplied in the ordinary course of the activity. Only registered, signed-in agents can submit. A typed result is accepted once and corrections keep the original. Files the app did not make are rejected.</p>
          </div>
          <span class="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold" :class="badge(status.b)">{{ status.b ? "Every correction has a reason" : "Corrections without reason" }}</span>
        </div>
        <dl class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt class="text-xs text-outline">EC8A corrections</dt><dd class="text-lg font-semibold">{{ report.ordinary_inputs.result_sheet_corrections }}</dd></div>
          <div><dt class="text-xs text-outline">Typed results corrected</dt><dd class="text-lg font-semibold">{{ report.ordinary_inputs.typed_results_corrected }} / {{ report.ordinary_inputs.typed_results }}</dd></div>
          <div><dt class="text-xs text-outline">Original figures kept</dt><dd class="text-lg font-semibold">{{ report.ordinary_inputs.typed_result_versions_kept }}</dd></div>
          <div><dt class="text-xs text-outline">Uploads rejected</dt><dd class="text-lg font-semibold">{{ report.ordinary_inputs.rejections_total }}</dd></div>
        </dl>
        <div v-if="report.ordinary_inputs.rejections_by_reason.length">
          <p class="text-xs font-semibold">Why uploads were rejected</p>
          <ul class="mt-1 list-disc pl-5 text-xs">
            <li v-for="r in report.ordinary_inputs.rejections_by_reason" :key="r.reason">{{ r.count }} × {{ r.reason }}</li>
          </ul>
        </div>
      </section>

      <!-- (c) Operating properly -->
      <section class="ui-card space-y-3 p-5">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="font-semibold">(c) Operating properly</h2>
            <p class="text-xs text-outline">The computer was working properly, or any fault did not affect accuracy. Pre-election testing, server uptime and error logs, and a device check recorded with each capture.</p>
          </div>
          <span class="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold" :class="badge(status.c)">{{ status.c ? "No faults found" : "Review faults" }}</span>
        </div>
        <dl class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt class="text-xs text-outline">Server uptime</dt>
            <dd class="text-lg font-semibold">{{ report.operating_properly.uptime.uptime_percent ?? "—" }}<span v-if="report.operating_properly.uptime.uptime_percent !== null">%</span></dd>
            <dd class="text-[11px] text-outline">{{ report.operating_properly.uptime.minutes_up }} of {{ report.operating_properly.uptime.minutes_measured }} min measured</dd>
          </div>
          <div><dt class="text-xs text-outline">Server errors logged</dt><dd class="text-lg font-semibold">{{ report.operating_properly.uptime.server_errors }}</dd></div>
          <div><dt class="text-xs text-outline">Drills passed</dt><dd class="text-lg font-semibold">{{ report.operating_properly.drills_passed }} / {{ report.operating_properly.drills_total }}</dd></div>
          <div><dt class="text-xs text-outline">Monitoring since</dt><dd class="text-sm font-semibold">{{ report.operating_properly.uptime.measured_from ? when(report.operating_properly.uptime.measured_from) : "not started" }}</dd></div>
        </dl>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead><tr class="border-b border-ui-border/40 text-outline"><th class="py-1 pr-3">Capture</th><th class="py-1 pr-3">Total</th><th class="py-1 pr-3">Device check passed</th><th class="py-1 pr-3">Device issues</th><th class="py-1">No device check (older app)</th></tr></thead>
            <tbody>
              <tr v-for="c in report.ordinary_inputs.captures" :key="c.kind" class="border-b border-ui-border/20">
                <td class="py-1 pr-3">{{ KIND_LABELS[c.kind] || c.kind }}</td><td class="py-1 pr-3">{{ c.total }}</td><td class="py-1 pr-3">{{ c.device_check_ok }}</td><td class="py-1 pr-3">{{ c.device_check_issues }}</td><td class="py-1">{{ c.no_device_check }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <details v-if="report.operating_properly.recent_errors.length" class="text-xs">
          <summary class="cursor-pointer font-semibold">Recent server errors</summary>
          <ul class="mt-1 space-y-1">
            <li v-for="(e, i) in report.operating_properly.recent_errors" :key="i" class="break-all">{{ when(e.at) }} · {{ e.status }} {{ e.method }} {{ e.path }} <span v-if="e.error" class="text-outline">· {{ e.error }}</span></li>
          </ul>
        </details>
      </section>

      <!-- (d) Output matches input -->
      <section class="ui-card space-y-3 p-5">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="font-semibold">(d) Output matches input</h2>
            <p class="text-xs text-outline">The record reproduces what was supplied. Agents cannot edit, choose or delete captures. Each file is sealed with a SHA-256 fingerprint at capture and the server checks it. Every access is logged.</p>
          </div>
          <span class="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold" :class="badge(status.d)">{{ status.d ? "All fingerprints match" : "Mismatch found" }}</span>
        </div>
        <dl class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt class="text-xs text-outline">Hash-chain ledger</dt><dd class="text-lg font-semibold">{{ report.output_matches_input.ledger.valid ? "Intact" : `Broken at #${report.output_matches_input.ledger.broken_at_seq}` }}</dd><dd class="text-[11px] text-outline">{{ report.output_matches_input.ledger.entries }} entries</dd></div>
          <div><dt class="text-xs text-outline">Stored EC8A files re-hashed</dt><dd class="text-lg font-semibold">{{ report.output_matches_input.rehash_checked }}</dd><dd class="text-[11px] text-outline">{{ report.output_matches_input.rehash_mismatches.length }} mismatch(es)</dd></div>
          <div><dt class="text-xs text-outline">Accesses logged</dt><dd class="text-lg font-semibold">{{ report.output_matches_input.access_log_entries }}</dd></div>
          <div><dt class="text-xs text-outline">Sealed at capture</dt><dd class="text-lg font-semibold">{{ report.ordinary_inputs.captures.reduce((s, c) => s + c.sealed, 0) }}</dd><dd class="text-[11px] text-outline">{{ report.ordinary_inputs.captures.reduce((s, c) => s + c.unsealed_legacy, 0) }} from older app versions</dd></div>
        </dl>
        <ul v-if="report.output_matches_input.rehash_mismatches.length" class="list-disc pl-5 text-xs text-red-600">
          <li v-for="m in report.output_matches_input.rehash_mismatches" :key="m.id" class="break-all">
            <NuxtLink :to="`/admin/result-sheets/${m.id}/certificate`" class="underline">{{ m.code }}</NuxtLink>: stored file {{ m.stored_sha256 || "missing" }}, expected {{ m.expected_sha256 }}
          </li>
        </ul>
      </section>

      <!-- Drill log -->
      <section class="ui-card overflow-hidden">
        <div class="border-b border-ui-border/40 px-5 py-3">
          <h2 class="font-semibold">Test drill log</h2>
          <p class="text-xs text-outline">Each drill takes a photo in the app, seals it, sends it, and checks the device. Only the result is kept.</p>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead><tr class="border-b border-ui-border/40 text-outline"><th class="px-5 py-2">When</th><th class="py-2 pr-3">Agent</th><th class="py-2 pr-3">App</th><th class="py-2 pr-3">Result</th><th class="py-2 pr-5">Issues</th></tr></thead>
            <tbody>
              <tr v-for="d in drills" :key="d.id" class="border-b border-ui-border/20 align-top">
                <td class="px-5 py-1.5">{{ when(d.created_at) }}</td>
                <td class="py-1.5 pr-3">{{ d.agent_name }}</td>
                <td class="py-1.5 pr-3">{{ d.platform || "—" }}</td>
                <td class="py-1.5 pr-3"><span class="rounded-full px-2 py-0.5 font-semibold" :class="badge(d.passed)">{{ d.passed ? "Passed" : "Needs attention" }}</span></td>
                <td class="py-1.5 pr-5">{{ [d.seal_error, ...d.device_check_issues].filter(Boolean).join("; ") || "—" }}</td>
              </tr>
              <tr v-if="!drills.length"><td colspan="5" class="px-5 py-3 text-outline">No drills yet. Ask agents to run "Device test" in the app before polling day.</td></tr>
            </tbody>
          </table>
        </div>
      </section>
      <p class="text-xs text-outline">Generated {{ when(report.generated_at) }}.</p>
    </template>
  </div>
</template>
