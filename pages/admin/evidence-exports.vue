<script setup lang="ts">
/**
 * Super admins: build and download a complete evidence package for an election, for one
 * organization or all of them, for forensic review, audit, or legal proceedings.
 */
definePageMeta({ layout: "admin" });

type Contest = { code: string; label: string };
type ElectionDay = { id: string; date: string; label: string; contests: Contest[] };
type Export = {
  id: string;
  org_name: string;
  election_date: string;
  contest: string | null;
  contest_label: string | null;
  days_after: number;
  include_recordings: boolean;
  status: "queued" | "building" | "ready" | "failed" | "deleted";
  progress: string | null;
  error: string | null;
  counts: Record<string, number>;
  file_count: number | null;
  missing_files: number | null;
  mismatched_files: number | null;
  size_bytes: number | null;
  sha256: string | null;
  requested_by: { name: string; email: string };
  created_at: string;
  finished_at: string | null;
  downloads: { at: string; by_name: string; ip: string | null }[];
};

const { apiBase, authHeaders, requireAdmin, isSuperAdmin } = useAdminAuth();
const { organizations, loadOrganizations } = useAdminOrgContext();

const days = ref<ElectionDay[]>([]);
const exports = ref<Export[]>([]);
const loading = ref(true);
const error = ref("");
const creating = ref(false);
const message = ref("");
const form = reactive({ election_date: "", org_id: "", contest: "", days_after: 3, include_recordings: true });

const contestsForDate = computed(() => {
  const seen = new Map<string, Contest>();
  for (const d of days.value.filter((d) => d.date === form.election_date)) for (const c of d.contests) seen.set(c.code, c);
  return [...seen.values()];
});
const knownDates = computed(() => [...new Set(days.value.map((d) => d.date))].sort().reverse());
watch(() => form.election_date, () => {
  if (form.contest && !contestsForDate.value.some((c) => c.code === form.contest)) form.contest = "";
});

async function loadExports() {
  try {
    exports.value = await $fetch<Export[]>(`${apiBase}/admin/evidence-exports`, { headers: authHeaders() });
  } catch {
    error.value = "Could not load evidence packages.";
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
function pollWhileBuilding() {
  if (timer) return;
  timer = setInterval(async () => {
    await loadExports();
    if (!exports.value.some((e) => e.status === "queued" || e.status === "building") && timer) {
      clearInterval(timer);
      timer = null;
    }
  }, 3000);
}

onMounted(async () => {
  if (!requireAdmin()) return;
  if (!isSuperAdmin.value) {
    loading.value = false;
    return;
  }
  try {
    await Promise.all([
      loadExports(),
      loadOrganizations(),
      $fetch<ElectionDay[]>(`${apiBase}/admin/election-days`, { headers: authHeaders() }).then((d) => (days.value = d)).catch(() => undefined),
    ]);
    if (!form.election_date && knownDates.value.length) form.election_date = knownDates.value[0];
    if (exports.value.some((e) => e.status === "queued" || e.status === "building")) pollWhileBuilding();
  } finally {
    loading.value = false;
  }
});
onBeforeUnmount(() => timer && clearInterval(timer));

async function create() {
  message.value = "";
  error.value = "";
  if (!form.election_date) {
    error.value = "Choose the election date.";
    return;
  }
  creating.value = true;
  try {
    await $fetch(`${apiBase}/admin/evidence-exports`, {
      method: "POST",
      headers: authHeaders(),
      body: {
        election_date: form.election_date,
        org_id: form.org_id || null,
        contest: form.contest || null,
        days_after: form.days_after,
        include_recordings: form.include_recordings,
      },
    });
    message.value = "Building the package. It appears below; large elections can take several minutes.";
    await loadExports();
    pollWhileBuilding();
  } catch (err: unknown) {
    const detail = (err as { data?: { detail?: string } })?.data?.detail;
    error.value = typeof detail === "string" ? detail : "Could not start the export.";
  } finally {
    creating.value = false;
  }
}

async function download(e: Export) {
  error.value = "";
  try {
    const link = await $fetch<{ path: string }>(`${apiBase}/admin/evidence-exports/${e.id}/download-link`, { method: "POST", headers: authHeaders() });
    // One-time link valid for a few minutes: the browser downloads the file directly (no size limit in memory).
    window.location.href = `${apiBase}${link.path}`;
    setTimeout(loadExports, 4000);
  } catch (err: unknown) {
    const detail = (err as { data?: { detail?: string } })?.data?.detail;
    error.value = typeof detail === "string" ? detail : "Could not start the download.";
  }
}

async function removeFile(e: Export) {
  if (!confirm("Delete the stored ZIP for this package? Its record, fingerprint and download log are kept, and you can build it again.")) return;
  try {
    await $fetch(`${apiBase}/admin/evidence-exports/${e.id}`, { method: "DELETE", headers: authHeaders() });
    await loadExports();
  } catch {
    error.value = "Could not delete the file.";
  }
}

const when = (iso: string) => new Date(iso).toLocaleString();
function size(bytes: number | null) {
  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
}
const total = (counts: Record<string, number>) => Object.values(counts).reduce((s, n) => s + n, 0);
const statusClass: Record<string, string> = {
  queued: "bg-sky-500/15 text-sky-700",
  building: "bg-sky-500/15 text-sky-700",
  ready: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  failed: "bg-red-500/15 text-red-600",
  deleted: "bg-ui-muted/20 text-ui-muted",
};
</script>

<template>
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <div>
      <p class="text-xs font-semibold uppercase tracking-wide text-outline">Forensic · audit · legal</p>
      <h1 class="mt-1 text-2xl font-bold tracking-tight text-primary">Evidence packages</h1>
      <p class="mt-1 max-w-3xl text-sm text-outline">
        Download everything recorded for an election as one ZIP: every EC8A version with its photo, typed results with
        each replaced figure, inspections, unit timelines, witness statements, photos, live-feed snaps and recordings,
        agents' accreditation, hash-ledger entries, access logs, test drills, server uptime and the Evidence Act s.84(2)
        checks. Every file carries its SHA-256 and is re-checked against the fingerprint taken at capture. The package's
        own fingerprint is recorded in the hash ledger, and each download is logged.
      </p>
    </div>

    <p v-if="loading" class="text-sm text-outline">Loading…</p>
    <p v-else-if="!isSuperAdmin" class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-700">
      Only super admins can create or download evidence packages.
    </p>

    <template v-else>
      <form class="ui-card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3" @submit.prevent="create">
        <label class="block">
          <span class="text-xs text-outline">Election date</span>
          <input v-model="form.election_date" type="date" list="election-dates" required class="ui-input mt-1" />
          <datalist id="election-dates">
            <option v-for="d in knownDates" :key="d" :value="d" />
          </datalist>
        </label>
        <label class="block">
          <span class="text-xs text-outline">Election</span>
          <select v-model="form.contest" class="ui-input mt-1">
            <option value="">All elections that day</option>
            <option v-for="c in contestsForDate" :key="c.code" :value="c.code">{{ c.label }}</option>
          </select>
        </label>
        <label class="block">
          <span class="text-xs text-outline">Organization</span>
          <select v-model="form.org_id" class="ui-input mt-1">
            <option value="">All organizations</option>
            <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
          </select>
        </label>
        <label class="block">
          <span class="text-xs text-outline">Include records up to … days after the election</span>
          <input v-model.number="form.days_after" type="number" min="0" max="14" class="ui-input mt-1" />
        </label>
        <label class="flex items-center gap-2 self-end pb-2">
          <input v-model="form.include_recordings" type="checkbox" class="h-4 w-4" />
          <span class="text-sm">Include live-feed video recordings (larger download)</span>
        </label>
        <div class="flex items-end">
          <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50" :disabled="creating">
            {{ creating ? "Starting…" : "Build evidence package" }}
          </button>
        </div>
        <p v-if="message" class="text-sm text-emerald-600 sm:col-span-2 lg:col-span-3">{{ message }}</p>
        <p v-if="error" class="text-sm text-red-500 sm:col-span-2 lg:col-span-3">{{ error }}</p>
      </form>

      <section class="ui-card overflow-hidden">
        <div class="border-b border-ui-border/40 px-5 py-3">
          <h2 class="font-semibold">Packages</h2>
          <p class="text-xs text-outline">Download links work once and expire after 10 minutes. Give the recipient the SHA-256 shown here so they can confirm the package is unaltered.</p>
        </div>
        <div v-if="!exports.length" class="p-6 text-center text-sm text-outline">No packages yet.</div>
        <ul v-else class="divide-y divide-ui-border/30">
          <li v-for="e in exports" :key="e.id" class="space-y-2 px-5 py-4 text-sm">
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded-full px-2 py-0.5 text-xs font-semibold" :class="statusClass[e.status]">{{ e.status }}</span>
              <span class="font-semibold">{{ e.contest_label || "All elections" }} · {{ e.election_date }}</span>
              <span class="text-outline">· {{ e.org_name }}</span>
              <span class="ml-auto flex gap-2">
                <button v-if="e.status === 'ready'" type="button" class="rounded-lg bg-deep-navy px-3 py-1.5 text-xs font-semibold text-white" @click="download(e)">Download ZIP ({{ size(e.size_bytes) }})</button>
                <button v-if="e.status === 'ready' || e.status === 'failed'" type="button" class="rounded-lg border border-ui-border px-3 py-1.5 text-xs" @click="removeFile(e)">Delete file</button>
              </span>
            </div>
            <p class="text-xs text-outline">
              Requested by {{ e.requested_by.name }} on {{ when(e.created_at) }}
              <template v-if="e.finished_at"> · finished {{ when(e.finished_at) }}</template>
              · records up to {{ e.days_after }} day(s) after{{ e.include_recordings ? "" : " · without recordings" }}
            </p>
            <p v-if="e.progress" class="text-xs text-sky-700">{{ e.progress }}…</p>
            <p v-if="e.error" class="text-xs text-red-600">{{ e.error }}</p>
            <template v-if="e.status === 'ready' || e.status === 'deleted'">
              <p class="text-xs">
                {{ total(e.counts) }} records · {{ e.file_count ?? 0 }} files
                <span v-if="e.mismatched_files" class="font-semibold text-red-600"> · {{ e.mismatched_files }} file(s) DO NOT match their capture fingerprint</span>
                <span v-if="e.missing_files" class="font-semibold text-amber-700"> · {{ e.missing_files }} file(s) missing from storage</span>
                <span v-if="!e.mismatched_files && !e.missing_files" class="text-emerald-700 dark:text-emerald-400"> · every file matches its capture fingerprint</span>
              </p>
              <p class="break-all font-mono text-[11px] text-outline">SHA-256 {{ e.sha256 }}</p>
              <details v-if="e.downloads.length" class="text-xs">
                <summary class="cursor-pointer">Downloaded {{ e.downloads.length }} time(s)</summary>
                <ul class="mt-1 space-y-0.5">
                  <li v-for="(d, i) in e.downloads" :key="i">{{ when(d.at) }} · {{ d.by_name }} · {{ d.ip || "—" }}</li>
                </ul>
              </details>
            </template>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
