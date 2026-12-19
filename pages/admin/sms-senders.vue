<script setup lang="ts">
import { apiError } from "~/composables/useFieldOps";

definePageMeta({ layout: "admin" });

type SmsDoc = { key: string; label: string; filename: string; size_bytes: number };
type SmsRequest = {
  id: string;
  org_id: string;
  org_name: string | null;
  kind: "corporate" | "promotional";
  sender_id: string;
  organization_name: string | null;
  sample_message: string;
  documents: SmsDoc[];
  status: string;
  review_note: string | null;
  approved_sender_id: string | null;
  created_at: string;
  reviewed_at: string | null;
};
type OrgSms = {
  org_id: string;
  org_name: string | null;
  corporate_sender_id: string | null;
  promotional_sender_id: string | null;
  platform_corporate_sender_id?: string | null;
  platform_promotional_sender_id?: string | null;
  provider?: string | null;
  requests: SmsRequest[];
  documents_required: Record<string, string>;
};

const route = useRoute();
const { requireAdmin, isSuperAdmin, isImpersonating, isOrgManager, authHeaders, apiBase } = useAdminAuth();
const { activeTab } = useAdminShell();

/** A super admin outside any organization reviews; everyone else manages their own organization. */
const reviewer = computed(() => isSuperAdmin.value && !isImpersonating.value);

const loading = ref(true);
const busy = ref(false);
const error = ref("");
const message = ref("");

// Organization side
const mine = ref<OrgSms | null>(null);
const kind = ref<"corporate" | "promotional">("corporate");
const form = reactive({ sender_id: "", organization_name: "", sample_message: "" });
const files = reactive<Record<string, File | null>>({
  cac_certificate: null,
  mtn_letter: null,
  glo_letter: null,
  airtel_letter: null,
  t2_letter: null,
});
const testPhone = ref("");
const formKey = ref(0); // re-mounts the file inputs after a submit

// Reviewer side
const requests = ref<SmsRequest[]>([]);
const orgs = ref<OrgSms[]>([]);
const statusFilter = ref("pending");
const editingOrg = ref<string | null>(null);
const orgEdit = reactive({ corporate: "", promotional: "" });

/** Kinds the organization can still ask for: one already approved is not offered again. */
const requestableKinds = computed(() =>
  (["corporate", "promotional"] as const).filter((k) => !(k === "corporate" ? mine.value?.corporate_sender_id : mine.value?.promotional_sender_id)),
);
watch(requestableKinds, (kinds) => {
  if (kinds.length && !kinds.includes(kind.value)) kind.value = kinds[0];
});
const pendingKinds = computed(() => new Set((mine.value?.requests || []).filter((r) => r.status === "pending").map((r) => r.kind)));
const senderOk = computed(() => /^[A-Za-z0-9][A-Za-z0-9 .&-]{1,10}$/.test(form.sender_id.trim()));

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  approved: "bg-action-green/15 text-deep-navy dark:text-action-green",
  rejected: "bg-error-container/50 text-error",
  withdrawn: "bg-surface-container text-outline",
  replaced: "bg-surface-container text-outline",
};

function fmt(ts: string | null) {
  if (!ts) return "";
  return new Date(ts).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" });
}

async function call<T>(path: string, opts: Record<string, unknown> = {}) {
  return $fetch<T>(`${apiBase}${path}`, { headers: authHeaders(), ...opts });
}

async function run(action: () => Promise<unknown>, done: string) {
  error.value = "";
  message.value = "";
  busy.value = true;
  try {
    await action();
    message.value = done;
    await load();
  } catch (e) {
    error.value = apiError(e, "Could not save.");
  } finally {
    busy.value = false;
  }
}

async function load() {
  if (reviewer.value) {
    const query = statusFilter.value ? { status: statusFilter.value } : {};
    [requests.value, orgs.value] = await Promise.all([
      call<SmsRequest[]>("/admin/sms-senders/requests", { query }),
      call<OrgSms[]>("/admin/sms-senders/organizations"),
    ]);
  } else {
    mine.value = await call<OrgSms>("/admin/sms-senders/me");
  }
}

function onFile(key: string, e: Event) {
  files[key] = (e.target as HTMLInputElement).files?.[0] || null;
}

function submitRequest() {
  const body = new FormData();
  body.append("kind", kind.value);
  body.append("sender_id", form.sender_id.trim());
  body.append("sample_message", form.sample_message.trim());
  if (kind.value === "corporate") {
    body.append("organization_name", form.organization_name.trim());
    for (const [key, file] of Object.entries(files)) {
      if (file) body.append(key, file);
    }
  }
  void run(() => call("/admin/sms-senders/me/requests", { method: "POST", body }), "Request sent. The platform team will register it with the networks and approve it.").then(() => {
    if (!error.value) {
      form.sender_id = "";
      form.sample_message = "";
      for (const key of Object.keys(files)) files[key] = null;
      formKey.value += 1;
    }
  });
}

function withdraw(r: SmsRequest) {
  if (confirm(`Withdraw the ${r.kind} request for "${r.sender_id}"?`)) {
    void run(() => call(`/admin/sms-senders/me/requests/${r.id}`, { method: "DELETE" }), "Request withdrawn.");
  }
}

function sendTest(which: "corporate" | "promotional") {
  if (!testPhone.value.trim()) {
    error.value = "Enter a phone number for the test.";
    return;
  }
  error.value = "";
  message.value = "";
  busy.value = true;
  call<{ ok: boolean; error?: string; sender_id?: string }>("/admin/sms-senders/me/test", {
    method: "POST",
    body: { phone: testPhone.value.trim(), kind: which },
  })
    .then((res) => {
      if (res.ok) message.value = `Test sent from ${res.sender_id || "the platform ID"}.`;
      else error.value = `Test failed: ${res.error || "unknown error"}`;
    })
    .catch((e) => (error.value = apiError(e, "Test failed.")))
    .finally(() => (busy.value = false));
}

async function openDoc(r: SmsRequest, d: SmsDoc) {
  try {
    const blob = await call<Blob>(`/admin/sms-senders/requests/${r.id}/documents/${d.key}`, { responseType: "blob" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    error.value = apiError(e, "Could not open the document.");
  }
}

function approve(r: SmsRequest) {
  const exact = prompt(
    `Approve "${r.sender_id}" (${r.kind}) for ${r.org_name}?\n\nOnly approve once the ID is registered on your KudiSMS account. Type the exact registered ID if it differs:`,
    r.sender_id,
  );
  if (exact === null) return;
  const body: Record<string, string> = {};
  if (exact.trim() && exact.trim() !== r.sender_id) body.sender_id = exact.trim();
  void run(() => call(`/admin/sms-senders/requests/${r.id}/approve`, { method: "POST", body }), `${r.org_name} now sends ${r.kind} SMS as ${body.sender_id || r.sender_id}.`);
}

function reject(r: SmsRequest) {
  const note = prompt(`Reason for rejecting "${r.sender_id}" (shown to ${r.org_name}):`)?.trim();
  if (!note) return;
  void run(() => call(`/admin/sms-senders/requests/${r.id}/reject`, { method: "POST", body: { note } }), "Request rejected.");
}

function startOrgEdit(o: OrgSms) {
  editingOrg.value = o.org_id;
  orgEdit.corporate = o.corporate_sender_id || "";
  orgEdit.promotional = o.promotional_sender_id || "";
}

function saveOrg(o: OrgSms) {
  void run(
    () => call(`/admin/sms-senders/organizations/${o.org_id}`, { method: "PUT", body: { corporate_sender_id: orgEdit.corporate.trim(), promotional_sender_id: orgEdit.promotional.trim() } }),
    `Sender IDs saved for ${o.org_name}.`,
  ).then(() => {
    if (!error.value) editingOrg.value = null;
  });
}

watch(statusFilter, () => void load().catch((e) => (error.value = apiError(e, "Could not load requests."))));

onMounted(async () => {
  if (!requireAdmin(route.fullPath)) return;
  activeTab.value = "overview";
  try {
    await load();
  } catch (e) {
    error.value = apiError(e, "Could not load SMS sender IDs.");
  } finally {
    loading.value = false;
  }
});

useHead({ title: "SMS sender IDs" });
const card = "rounded-2xl bg-surface-container-lowest p-5 shadow-sm";
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
const input = "ui-input h-10 w-full";
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <div>
      <p :class="capsLabel">Messaging</p>
      <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">SMS sender IDs</h1>
      <p class="mt-1 max-w-3xl text-sm text-outline">
        <template v-if="reviewer">
          Organizations ask for their own sender IDs here. Register each ID on the KudiSMS account first, then approve it.
          From then on that organization's messages go out under its own ID through the one platform API key.
        </template>
        <template v-else>
          Send SMS under your own name. A <strong>corporate</strong> sender ID carries alerts and one-time codes; a
          <strong>promotional</strong> sender ID carries bulk messages to voters and members. Until yours is approved, the
          platform's sender IDs are used.
        </template>
      </p>
    </div>

    <p v-if="message" class="text-sm text-action-green" role="status">{{ message }}</p>
    <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
    <div v-if="loading" :class="card" class="h-40 animate-pulse" />

    <!-- ================= Organization ================= -->
    <template v-else-if="!reviewer && mine">
      <div class="grid gap-4 sm:grid-cols-2">
        <div :class="card">
          <p :class="capsLabel">Corporate (alerts, OTP)</p>
          <p class="mt-2 text-xl font-bold text-on-surface">{{ mine.corporate_sender_id || "Not set" }}</p>
          <p class="mt-1 text-xs text-outline">
            {{ mine.corporate_sender_id ? "Your alerts go out under this ID." : `Using the platform ID${mine.platform_corporate_sender_id ? ` (${mine.platform_corporate_sender_id})` : ""}.` }}
          </p>
        </div>
        <div :class="card">
          <p :class="capsLabel">Promotional (bulk SMS)</p>
          <p class="mt-2 text-xl font-bold text-on-surface">{{ mine.promotional_sender_id || "Not set" }}</p>
          <p class="mt-1 text-xs text-outline">
            {{ mine.promotional_sender_id ? "Your bulk messages go out under this ID." : `Using the platform ID${mine.platform_promotional_sender_id ? ` (${mine.platform_promotional_sender_id})` : ""}.` }}
          </p>
        </div>
      </div>
      <p v-if="mine.provider && mine.provider !== 'kudisms'" class="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
        The platform currently sends SMS through {{ mine.provider }}; your own sender IDs apply when it sends through KudiSMS.
      </p>

      <div v-if="isOrgManager && requestableKinds.length" :class="card">
        <h2 class="font-button-text text-lg font-bold text-primary">Request a sender ID</h2>
        <div v-if="requestableKinds.length > 1" class="mt-3 inline-flex rounded-xl bg-surface-container p-1 text-sm" role="tablist">
          <button
            v-for="k in requestableKinds"
            :key="k"
            type="button"
            role="tab"
            :aria-selected="kind === k"
            class="rounded-lg px-4 py-1.5 font-semibold capitalize"
            :class="kind === k ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-outline'"
            @click="kind = k"
          >
            {{ k }}
          </button>
        </div>
        <p v-else class="mt-1 text-sm capitalize text-outline">{{ kind }} sender ID</p>
        <p v-if="pendingKinds.has(kind)" class="mt-3 text-sm text-outline">You already have a {{ kind }} request under review — see below.</p>
        <form v-else :key="formKey" class="mt-4 grid gap-3 sm:grid-cols-2" @submit.prevent="submitRequest">
          <label class="flex flex-col gap-1">
            <span :class="capsLabel">{{ kind === "corporate" ? "Corporate sender ID" : "Sender ID" }}</span>
            <input v-model="form.sender_id" type="text" maxlength="11" :class="input" placeholder="Up to 11 characters" required />
            <span v-if="form.sender_id && !senderOk" class="text-[11px] text-error">2–11 letters, digits, spaces, '.', '&amp;' or '-'.</span>
          </label>
          <label v-if="kind === 'corporate'" class="flex flex-col gap-1">
            <span :class="capsLabel">Name of organization</span>
            <input v-model="form.organization_name" type="text" maxlength="160" :class="input" placeholder="As on the CAC certificate" required />
          </label>
          <label class="flex flex-col gap-1 sm:col-span-2">
            <span :class="capsLabel">Sample message</span>
            <textarea v-model="form.sample_message" rows="3" maxlength="640" class="ui-input w-full py-2" :placeholder="kind === 'corporate' ? 'e.g. Your verification code is 482913. Do not share it.' : 'e.g. Join us at the rally on Saturday, 10am, Ikenne town hall.'" required />
          </label>
          <template v-if="kind === 'corporate'">
            <p class="text-xs text-outline sm:col-span-2">The networks need these documents before they whitelist a corporate ID. PDF, JPEG or PNG, up to 10 MB each.</p>
            <label v-for="(label, key) in mine.documents_required" :key="key" class="flex flex-col gap-1">
              <span :class="capsLabel">{{ label }}</span>
              <input type="file" accept="application/pdf,image/jpeg,image/png" class="text-sm" required @change="onFile(String(key), $event)" />
            </label>
          </template>
          <div class="flex justify-end sm:col-span-2">
            <button type="submit" class="h-10 rounded-xl bg-electric-pink px-5 text-sm font-semibold text-pure-white disabled:opacity-50" :disabled="busy || !senderOk">
              {{ busy ? "Sending…" : "Submit request" }}
            </button>
          </div>
        </form>
      </div>

      <div v-if="isOrgManager" :class="card">
        <h2 class="font-button-text text-base font-bold text-primary">Send a test SMS</h2>
        <div class="mt-3 flex flex-wrap items-end gap-2">
          <label class="flex min-w-[12rem] flex-col gap-1"><span :class="capsLabel">Phone</span><input v-model="testPhone" type="tel" class="ui-input h-10" placeholder="0803…" /></label>
          <button type="button" class="h-10 rounded-xl bg-surface-container px-4 text-sm font-semibold text-primary disabled:opacity-50" :disabled="busy" @click="sendTest('corporate')">Test corporate</button>
          <button type="button" class="h-10 rounded-xl bg-surface-container px-4 text-sm font-semibold text-primary disabled:opacity-50" :disabled="busy" @click="sendTest('promotional')">Test promotional</button>
        </div>
      </div>

      <div :class="card">
        <h2 class="font-button-text text-base font-bold text-primary">Your requests</h2>
        <p v-if="!mine.requests.length" class="mt-2 text-sm text-outline">No requests yet.</p>
        <ul v-else class="mt-2 divide-y divide-outline-variant/20">
          <li v-for="r in mine.requests" :key="r.id" class="flex flex-wrap items-start gap-3 py-3 text-sm">
            <div class="min-w-0 flex-1">
              <p class="font-semibold text-on-surface">
                {{ r.sender_id }} <span class="font-normal capitalize text-outline">· {{ r.kind }}</span>
                <span v-if="r.approved_sender_id && r.approved_sender_id !== r.sender_id" class="font-normal text-outline"> · registered as {{ r.approved_sender_id }}</span>
              </p>
              <p class="text-xs text-outline">Sent {{ fmt(r.created_at) }}<template v-if="r.reviewed_at"> · reviewed {{ fmt(r.reviewed_at) }}</template></p>
              <p v-if="r.review_note" class="mt-1 text-xs text-on-surface-variant">Note: {{ r.review_note }}</p>
            </div>
            <span class="rounded-full px-2 py-0.5 text-[11px] font-bold capitalize" :class="STATUS_STYLE[r.status] || ''">{{ r.status }}</span>
            <button v-if="r.status === 'pending' && isOrgManager" type="button" class="text-xs font-semibold text-error hover:underline" :disabled="busy" @click="withdraw(r)">Withdraw</button>
          </li>
        </ul>
      </div>
    </template>

    <!-- ================= Super admin review ================= -->
    <template v-else-if="reviewer">
      <div :class="card">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-button-text text-lg font-bold text-primary">Requests</h2>
          <select v-model="statusFilter" class="ui-input h-9 w-auto text-sm" aria-label="Status">
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="">All</option>
          </select>
        </div>
        <p v-if="!requests.length" class="mt-3 text-sm text-outline">No {{ statusFilter || "" }} requests.</p>
        <ul v-else class="mt-3 divide-y divide-outline-variant/20">
          <li v-for="r in requests" :key="r.id" class="py-4 text-sm">
            <div class="flex flex-wrap items-start gap-3">
              <div class="min-w-0 flex-1">
                <p class="font-semibold text-on-surface">
                  {{ r.org_name || "Organization" }} — <span class="font-mono">{{ r.sender_id }}</span>
                  <span class="font-normal capitalize text-outline"> · {{ r.kind }}</span>
                </p>
                <p v-if="r.organization_name" class="text-xs text-outline">Registered name: {{ r.organization_name }}</p>
                <p class="mt-1 rounded-lg bg-surface-container-low px-3 py-2 text-xs text-on-surface-variant">“{{ r.sample_message }}”</p>
                <div v-if="r.documents.length" class="mt-2 flex flex-wrap gap-2">
                  <button v-for="d in r.documents" :key="d.key" type="button" class="inline-flex items-center gap-1 rounded-lg bg-surface-container px-2 py-1 text-xs font-semibold text-primary hover:underline" @click="openDoc(r, d)">
                    <span class="material-symbols-outlined text-[14px]">description</span>{{ d.label }}
                  </button>
                </div>
                <p class="mt-1 text-[11px] text-outline">Sent {{ fmt(r.created_at) }}<template v-if="r.review_note"> · {{ r.review_note }}</template></p>
              </div>
              <span class="rounded-full px-2 py-0.5 text-[11px] font-bold capitalize" :class="STATUS_STYLE[r.status] || ''">{{ r.status }}</span>
            </div>
            <div v-if="r.status === 'pending'" class="mt-3 flex gap-2">
              <button type="button" class="h-9 rounded-lg bg-action-green px-3 text-xs font-semibold text-deep-navy disabled:opacity-50" :disabled="busy" @click="approve(r)">Approve</button>
              <button type="button" class="h-9 rounded-lg bg-surface-container px-3 text-xs font-semibold text-error disabled:opacity-50" :disabled="busy" @click="reject(r)">Reject</button>
            </div>
          </li>
        </ul>
      </div>

      <div :class="card">
        <h2 class="font-button-text text-lg font-bold text-primary">Sender IDs by organization</h2>
        <p class="mt-1 text-xs text-outline">Set or clear an organization's IDs directly. Empty means the platform's IDs are used.</p>
        <table class="mt-3 w-full text-left text-sm">
          <thead class="text-[11px] uppercase tracking-wide text-outline"><tr><th class="py-2">Organization</th><th>Corporate</th><th>Promotional</th><th /></tr></thead>
          <tbody class="divide-y divide-outline-variant/20">
            <tr v-for="o in orgs" :key="o.org_id">
              <td class="py-2">{{ o.org_name }}</td>
              <template v-if="editingOrg === o.org_id">
                <td><input v-model="orgEdit.corporate" maxlength="11" class="ui-input h-8 w-32" aria-label="Corporate sender ID" /></td>
                <td><input v-model="orgEdit.promotional" maxlength="11" class="ui-input h-8 w-32" aria-label="Promotional sender ID" /></td>
                <td class="text-right">
                  <button type="button" class="rounded-lg bg-deep-navy px-2 py-1 text-xs font-semibold text-pure-white" :disabled="busy" @click="saveOrg(o)">Save</button>
                  <button type="button" class="ml-1 rounded-lg bg-surface-container px-2 py-1 text-xs font-semibold" @click="editingOrg = null">Cancel</button>
                </td>
              </template>
              <template v-else>
                <td class="font-mono">{{ o.corporate_sender_id || "—" }}</td>
                <td class="font-mono">{{ o.promotional_sender_id || "—" }}</td>
                <td class="text-right"><button type="button" class="rounded-lg bg-surface-container px-2 py-1 text-xs font-semibold text-primary" @click="startOrgEdit(o)">Edit</button></td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>
