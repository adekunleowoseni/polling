<script setup lang="ts">
/**
 * Members and Donors pages: the organization's member accounts, or its donors (donor accounts and
 * registered supporters who have given to a campaign), as LGA cards and a searchable list.
 * Organization admins can set a new password for anyone listed.
 */
type Kind = "member" | "donor";

type Row = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  account_type: string;
  lga: string | null;
  ward: string | null;
  polling_unit: string | null;
  vin_verified: boolean;
  referral_code: string | null;
  referred_by_name: string | null;
  direct_referrals: number;
  donations_count: number;
  donations_total: number;
  last_donation_at: string | null;
  joined_at: string | null;
  password_reset_at: string | null;
};

type ListOut = {
  kind: Kind;
  total: number;
  page: number;
  page_size: number;
  vin_verified: number;
  donations_total: number;
  groups: { lga: string; count: number }[];
  rows: Row[];
  can_reset_passwords: boolean;
};

const props = defineProps<{ kind: Kind; orgId?: string | null }>();

const { authHeaders, apiBase } = useAdminAuth();
const toast = useToast();

const data = ref<ListOut | null>(null);
const loading = ref(false);
const error = ref("");
const lga = ref("");
const q = ref("");
const page = ref(1);
const pageSize = 50;

const isDonor = computed(() => props.kind === "donor");
const title = computed(() => (isDonor.value ? "Donors" : "Members"));
const blurb = computed(() =>
  isDonor.value
    ? "Donor accounts and registered supporters who have given to your campaigns."
    : "People registered as members of your organization.",
);
const naira = (n: number) => `₦${(n || 0).toLocaleString()}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : "—");
const pages = computed(() => (data.value ? Math.max(1, Math.ceil(data.value.total / pageSize)) : 1));

function errorText(e: unknown, fallback: string) {
  const d = (e as { data?: { detail?: unknown } })?.data?.detail;
  return typeof d === "string" ? d : fallback;
}

async function load() {
  loading.value = true;
  error.value = "";
  try {
    data.value = await $fetch<ListOut>(`${apiBase}/admin/members`, {
      headers: authHeaders(),
      query: { kind: props.kind, org_id: props.orgId || undefined, q: q.value.trim() || undefined, lga: lga.value || undefined, page: page.value, page_size: pageSize },
    });
  } catch (e) {
    error.value = errorText(e, `Could not load ${title.value.toLowerCase()}.`);
  } finally {
    loading.value = false;
  }
}

let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(q, () => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    page.value = 1;
    void load();
  }, 350);
});
watch([() => props.kind, () => props.orgId], () => {
  lga.value = "";
  q.value = "";
  page.value = 1;
  void load();
});
onMounted(() => void load());

function openLga(name: string) {
  lga.value = lga.value === name ? "" : name;
  page.value = 1;
  void load();
}
function goPage(n: number) {
  page.value = Math.min(Math.max(1, n), pages.value);
  void load();
}

// ---- password reset ----
const resetFor = ref<Row | null>(null);
const resetMode = ref<"generate" | "type">("generate");
const newPassword = ref("");
const sendSms = ref(true);
const resetting = ref(false);
const resetResult = ref<{ name: string; password: string; sms_sent: boolean; sms_error: string | null } | null>(null);

function openReset(row: Row) {
  resetFor.value = row;
  resetMode.value = "generate";
  newPassword.value = "";
  sendSms.value = !!row.phone;
  resetResult.value = null;
}
function closeReset() {
  resetFor.value = null;
  resetResult.value = null;
  newPassword.value = "";
}

async function submitReset() {
  const row = resetFor.value;
  if (!row) return;
  if (resetMode.value === "type" && newPassword.value.trim().length < 8) {
    toast.error("Use at least 8 characters for the new password.");
    return;
  }
  resetting.value = true;
  try {
    const res = await $fetch<{ name: string; password: string; sms_sent: boolean; sms_error: string | null }>(
      `${apiBase}/admin/members/${row.id}/password`,
      {
        method: "POST",
        headers: authHeaders(),
        body: { password: resetMode.value === "type" ? newPassword.value.trim() : null, send_sms: sendSms.value },
      },
    );
    resetResult.value = res;
    toast.success(`Password changed for ${res.name}. They have been signed out of the app.`);
    void load();
  } catch (e) {
    toast.error(errorText(e, "Could not change the password."));
  } finally {
    resetting.value = false;
  }
}

// ---- edit ----
const editFor = ref<Row | null>(null);
const editForm = reactive({ name: "", email: "", phone: "", account_type: "member", lga: "", ward: "" });
const editSaving = ref(false);
const editError = ref("");
const lgaOptions = ref<string[]>([]);
const wardOptions = ref<string[]>([]);

async function loadLgas() {
  if (lgaOptions.value.length) return;
  try {
    lgaOptions.value = await $fetch<string[]>(`${apiBase}/geo/states/ogun/lgas`);
  } catch {
    lgaOptions.value = [];
  }
}
async function loadWards(lga: string) {
  wardOptions.value = [];
  if (!lga) return;
  try {
    wardOptions.value = await $fetch<string[]>(`${apiBase}/geo/states/ogun/lgas/${encodeURIComponent(lga)}/wards`);
  } catch {
    wardOptions.value = [];
  }
}
const placeLocked = computed(() => !!editFor.value?.vin_verified && !!editFor.value?.polling_unit);

function openEdit(row: Row) {
  editFor.value = row;
  Object.assign(editForm, {
    name: row.name,
    email: row.email || "",
    phone: row.phone || "",
    account_type: row.account_type === "donor" ? "donor" : row.account_type === "voter" ? "voter" : "member",
    lga: row.lga || "",
    ward: row.ward || "",
  });
  editError.value = "";
  if (!placeLocked.value) {
    void loadLgas();
    void loadWards(editForm.lga);
  }
}
watch(
  () => editForm.lga,
  (lga, old) => {
    if (!editFor.value || placeLocked.value || lga === old) return;
    if (old !== undefined && lga !== (editFor.value.lga || "")) editForm.ward = "";
    void loadWards(lga);
  },
);

async function saveEdit() {
  const row = editFor.value;
  if (!row) return;
  editSaving.value = true;
  editError.value = "";
  const body: Record<string, unknown> = {
    name: editForm.name.trim(),
    phone: editForm.phone.trim() || null,
    account_type: editForm.account_type,
  };
  if (editForm.email.trim() || row.email) body.email = editForm.email.trim();
  if (!placeLocked.value && (editForm.lga !== (row.lga || "") || editForm.ward !== (row.ward || ""))) {
    if (editForm.lga && !editForm.ward) {
      editError.value = "Choose the ward too, or clear the LGA.";
      editSaving.value = false;
      return;
    }
    body.lga = editForm.lga || null;
    body.ward = editForm.ward || null;
  }
  try {
    await $fetch(`${apiBase}/admin/members/${row.id}`, { method: "PATCH", headers: authHeaders(), body });
    toast.success(`${editForm.name.trim()} updated.`);
    editFor.value = null;
    void load();
  } catch (e) {
    editError.value = errorText(e, "Could not save the changes.");
  } finally {
    editSaving.value = false;
  }
}

// ---- delete ----
async function removePerson(row: Row) {
  const what = isDonor.value ? "donor" : "member";
  const extra = row.vin_verified ? "\n\nTheir voter-register record stays in the voter register, unclaimed." : "";
  if (!confirm(`Delete ${row.name}'s ${what} account? They are signed out and lose their account; they can register again.${extra}`)) return;
  try {
    await $fetch(`${apiBase}/admin/members/${row.id}`, { method: "DELETE", headers: authHeaders() });
    toast.success(`${row.name}'s account was deleted.`);
    void load();
  } catch (e) {
    toast.error(errorText(e, "Could not delete the account."));
  }
}

async function copyPassword() {
  if (!resetResult.value) return;
  try {
    await navigator.clipboard.writeText(resetResult.value.password);
    toast.success("Password copied.");
  } catch {
    toast.error("Could not copy. Select the password and copy it.");
  }
}
</script>

<template>
  <section class="flex flex-col gap-5">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 class="text-2xl font-bold tracking-tight text-primary">{{ title }}</h2>
        <p class="mt-1 text-sm text-on-surface-variant">{{ blurb }}</p>
      </div>
      <button type="button" class="flex items-center gap-1.5 rounded-xl border border-outline-variant px-3 py-2 text-sm font-semibold text-primary hover:bg-surface-container" :disabled="loading" @click="load">
        <span class="material-symbols-outlined text-[18px]" :class="loading ? 'animate-spin' : ''">refresh</span>
        Refresh
      </button>
    </div>

    <p v-if="error" class="rounded-xl bg-error-container px-4 py-3 text-sm text-on-error-container">{{ error }}</p>

    <div v-if="data" class="grid grid-cols-2 gap-3 md:grid-cols-4">
      <div class="rounded-2xl bg-surface-container-lowest p-4 shadow-sm">
        <p class="text-xs font-semibold uppercase tracking-wide text-outline">{{ lga || q ? "Matching" : "Total" }}</p>
        <p class="mt-1 text-2xl font-bold text-primary">{{ data.total.toLocaleString() }}</p>
      </div>
      <div class="rounded-2xl bg-surface-container-lowest p-4 shadow-sm">
        <p class="text-xs font-semibold uppercase tracking-wide text-outline">VIN verified</p>
        <p class="mt-1 text-2xl font-bold text-primary">{{ data.vin_verified.toLocaleString() }}</p>
      </div>
      <div v-if="isDonor" class="rounded-2xl bg-surface-container-lowest p-4 shadow-sm">
        <p class="text-xs font-semibold uppercase tracking-wide text-outline">Given in total</p>
        <p class="mt-1 text-2xl font-bold text-primary">{{ naira(data.donations_total) }}</p>
      </div>
      <div class="rounded-2xl bg-surface-container-lowest p-4 shadow-sm">
        <p class="text-xs font-semibold uppercase tracking-wide text-outline">LGAs</p>
        <p class="mt-1 text-2xl font-bold text-primary">{{ data.groups.filter((g) => g.lga !== "No LGA").length }}</p>
      </div>
    </div>

    <!-- LGA cards -->
    <div v-if="data?.groups.length" class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      <button
        v-for="g in data.groups"
        :key="g.lga"
        type="button"
        class="rounded-xl border px-3 py-2.5 text-left transition-colors"
        :class="lga === g.lga ? 'border-primary bg-primary text-on-primary' : 'border-outline-variant bg-surface-container-lowest hover:border-primary'"
        :aria-pressed="lga === g.lga"
        @click="openLga(g.lga)"
      >
        <span class="block truncate text-sm font-bold">{{ g.lga }}</span>
        <span class="text-xs" :class="lga === g.lga ? 'text-on-primary/80' : 'text-outline'">{{ g.count.toLocaleString() }} {{ isDonor ? "donor" : "member" }}{{ g.count === 1 ? "" : "s" }}</span>
      </button>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <label class="relative min-w-[16rem] flex-1">
        <span class="sr-only">Search {{ title.toLowerCase() }}</span>
        <span class="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-outline">search</span>
        <input v-model="q" type="search" class="w-full rounded-xl border border-outline-variant bg-surface-container-lowest py-2 pl-9 pr-3 text-sm" placeholder="Name, phone, email or referral ID" />
      </label>
      <button v-if="lga" type="button" class="rounded-full bg-surface-container px-3 py-1.5 text-xs font-semibold text-primary" @click="openLga(lga)">
        {{ lga }} <span aria-hidden="true">✕</span>
      </button>
    </div>

    <div class="overflow-x-auto rounded-2xl bg-surface-container-lowest shadow-sm">
      <table class="w-full min-w-[56rem] text-left text-sm">
        <thead class="border-b border-outline-variant text-xs uppercase tracking-wide text-outline">
          <tr>
            <th class="px-4 py-3">Name</th>
            <th class="px-4 py-3">Contact</th>
            <th class="px-4 py-3">Where</th>
            <th class="px-4 py-3">VIN</th>
            <th v-if="isDonor" class="px-4 py-3">Given</th>
            <th class="px-4 py-3">Referrals</th>
            <th class="px-4 py-3">Joined</th>
            <th v-if="data?.can_reset_passwords" class="px-4 py-3"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in data?.rows || []" :key="r.id" class="border-b border-outline-variant/50 last:border-0">
            <td class="px-4 py-3">
              <span class="block font-semibold text-primary">{{ r.name || "—" }}</span>
              <span v-if="isDonor && r.account_type !== 'donor'" class="text-xs capitalize text-outline">{{ r.account_type }}</span>
            </td>
            <td class="px-4 py-3">
              <span class="block">{{ r.phone || "—" }}</span>
              <span v-if="r.email" class="block text-xs text-outline">{{ r.email }}</span>
            </td>
            <td class="px-4 py-3">
              <span class="block">{{ r.lga || "—" }}</span>
              <span v-if="r.ward" class="block text-xs text-outline">{{ r.ward }}</span>
            </td>
            <td class="px-4 py-3">
              <span class="rounded-full px-2 py-0.5 text-xs font-semibold" :class="r.vin_verified ? 'bg-action-green/20 text-on-tertiary-fixed' : 'bg-surface-container text-outline'">
                {{ r.vin_verified ? "Verified" : "Not yet" }}
              </span>
            </td>
            <td v-if="isDonor" class="px-4 py-3">
              <span class="block font-semibold">{{ naira(r.donations_total) }}</span>
              <span class="text-xs text-outline">{{ r.donations_count }} gift{{ r.donations_count === 1 ? "" : "s" }}<template v-if="r.last_donation_at"> · last {{ when(r.last_donation_at) }}</template></span>
            </td>
            <td class="px-4 py-3">
              <span class="block font-mono text-xs">{{ r.referral_code || "—" }}</span>
              <span class="text-xs text-outline">{{ r.direct_referrals }} registered<template v-if="r.referred_by_name"> · by {{ r.referred_by_name }}</template></span>
            </td>
            <td class="px-4 py-3 text-xs text-outline">{{ when(r.joined_at) }}</td>
            <td v-if="data?.can_reset_passwords" class="px-4 py-3">
              <div class="flex justify-end gap-1.5">
                <button type="button" class="inline-flex items-center gap-1 rounded-lg border border-outline-variant px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-surface-container" :aria-label="`Edit ${r.name}`" @click="openEdit(r)">
                  <span class="material-symbols-outlined text-[16px]">edit</span>
                  Edit
                </button>
                <button type="button" class="inline-flex items-center gap-1 rounded-lg border border-outline-variant px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-surface-container" :aria-label="`Change password for ${r.name}`" @click="openReset(r)">
                  <span class="material-symbols-outlined text-[16px]">lock_reset</span>
                  Password
                </button>
                <button type="button" class="inline-flex items-center gap-1 rounded-lg border border-outline-variant px-2.5 py-1.5 text-xs font-semibold text-error hover:bg-error-container/40" :aria-label="`Delete ${r.name}`" @click="removePerson(r)">
                  <span class="material-symbols-outlined text-[16px]">delete</span>
                  Delete
                </button>
              </div>
            </td>
          </tr>
          <tr v-if="!loading && data && !data.rows.length">
            <td :colspan="8" class="px-4 py-10 text-center text-sm text-outline">
              {{ q || lga ? `No ${title.toLowerCase()} match.` : isDonor ? "No donors yet." : "No members yet. People who register in the app as a member appear here." }}
            </td>
          </tr>
          <tr v-if="loading && !data">
            <td :colspan="8" class="px-4 py-10 text-center text-sm text-outline">Loading…</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="data && pages > 1" class="flex items-center justify-end gap-2 text-sm">
      <button type="button" class="rounded-lg border border-outline-variant px-3 py-1.5 disabled:opacity-40" :disabled="page <= 1 || loading" @click="goPage(page - 1)">Previous</button>
      <span class="text-outline">Page {{ page }} of {{ pages }}</span>
      <button type="button" class="rounded-lg border border-outline-variant px-3 py-1.5 disabled:opacity-40" :disabled="page >= pages || loading" @click="goPage(page + 1)">Next</button>
    </div>

    <!-- Edit -->
    <div v-if="editFor" class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" :aria-label="`Edit ${editFor.name}`" @click.self="editFor = null">
      <form class="w-full max-w-md rounded-2xl bg-surface-container-lowest p-6 shadow-xl" @submit.prevent="saveEdit">
        <h3 class="text-lg font-bold text-primary">Edit {{ isDonor ? "donor" : "member" }}</h3>
        <div class="mt-4 flex flex-col gap-3 text-sm">
          <label>
            <span class="mb-1 block font-semibold">Name</span>
            <input v-model="editForm.name" type="text" required minlength="2" maxlength="120" class="w-full rounded-xl border border-outline-variant px-3 py-2" />
          </label>
          <label>
            <span class="mb-1 block font-semibold">Email</span>
            <input v-model="editForm.email" type="email" maxlength="200" class="w-full rounded-xl border border-outline-variant px-3 py-2" />
          </label>
          <label>
            <span class="mb-1 block font-semibold">Phone</span>
            <input v-model="editForm.phone" type="tel" maxlength="20" class="w-full rounded-xl border border-outline-variant px-3 py-2" />
          </label>
          <label>
            <span class="mb-1 block font-semibold">Account type</span>
            <select v-model="editForm.account_type" class="w-full rounded-xl border border-outline-variant px-3 py-2">
              <option value="member">Member</option>
              <option value="donor">Donor</option>
              <option value="voter">Voter</option>
            </select>
          </label>
          <p v-if="placeLocked" class="rounded-xl bg-surface-container px-3 py-2 text-xs text-on-surface-variant">
            {{ editFor.lga }} · {{ editFor.ward }} · {{ editFor.polling_unit }}: from their voter record, so it can't be changed.
          </p>
          <template v-else>
            <label>
              <span class="mb-1 block font-semibold">LGA</span>
              <select v-model="editForm.lga" class="w-full rounded-xl border border-outline-variant px-3 py-2">
                <option value="">Not set</option>
                <option v-for="l in lgaOptions" :key="l" :value="l">{{ l }}</option>
              </select>
            </label>
            <label>
              <span class="mb-1 block font-semibold">Ward</span>
              <select v-model="editForm.ward" class="w-full rounded-xl border border-outline-variant px-3 py-2" :disabled="!editForm.lga">
                <option value="">{{ editForm.lga ? "Choose a ward" : "Choose the LGA first" }}</option>
                <option v-for="w in wardOptions" :key="w" :value="w">{{ w }}</option>
              </select>
            </label>
          </template>
          <p v-if="editError" class="text-sm text-error">{{ editError }}</p>
        </div>
        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="rounded-xl px-4 py-2 text-sm font-semibold text-primary hover:bg-surface-container" @click="editFor = null">Cancel</button>
          <button type="submit" class="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:opacity-50" :disabled="editSaving">
            {{ editSaving ? "Saving…" : "Save" }}
          </button>
        </div>
      </form>
    </div>

    <!-- Password reset -->
    <div v-if="resetFor" class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" :aria-label="`Change password for ${resetFor.name}`" @click.self="closeReset">
      <div class="w-full max-w-md rounded-2xl bg-surface-container-lowest p-6 shadow-xl">
        <h3 class="text-lg font-bold text-primary">Change password</h3>
        <p class="mt-1 text-sm text-on-surface-variant">
          {{ resetFor.name }}<template v-if="resetFor.phone"> · {{ resetFor.phone }}</template>
        </p>

        <template v-if="!resetResult">
          <fieldset class="mt-4 flex flex-col gap-2 text-sm">
            <legend class="sr-only">New password</legend>
            <label class="flex items-center gap-2">
              <input v-model="resetMode" type="radio" value="generate" />
              Make up a password for me
            </label>
            <label class="flex items-center gap-2">
              <input v-model="resetMode" type="radio" value="type" />
              I'll type the new password
            </label>
          </fieldset>
          <label v-if="resetMode === 'type'" class="mt-3 block text-sm">
            <span class="mb-1 block font-semibold">New password</span>
            <input v-model="newPassword" type="text" autocomplete="off" minlength="8" class="w-full rounded-xl border border-outline-variant px-3 py-2" placeholder="At least 8 characters" />
          </label>
          <label class="mt-3 flex items-center gap-2 text-sm" :class="resetFor.phone ? '' : 'opacity-50'">
            <input v-model="sendSms" type="checkbox" :disabled="!resetFor.phone" />
            Send it to their phone by SMS
          </label>
          <p class="mt-3 text-xs text-outline">They are signed out of the app on every phone and sign in again with the new password.</p>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" class="rounded-xl px-4 py-2 text-sm font-semibold text-primary hover:bg-surface-container" @click="closeReset">Cancel</button>
            <button type="button" class="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:opacity-50" :disabled="resetting" @click="submitReset">
              {{ resetting ? "Changing…" : "Change password" }}
            </button>
          </div>
        </template>

        <template v-else>
          <p class="mt-4 text-sm">New password:</p>
          <div class="mt-1 flex items-center gap-2">
            <code class="flex-1 select-all rounded-xl bg-surface-container px-3 py-2 font-mono text-lg">{{ resetResult.password }}</code>
            <button type="button" class="rounded-xl border border-outline-variant px-3 py-2 text-sm font-semibold" @click="copyPassword">Copy</button>
          </div>
          <p class="mt-3 text-sm" :class="resetResult.sms_sent ? 'text-on-tertiary-fixed' : 'text-on-surface-variant'">
            {{ resetResult.sms_sent ? "Sent to their phone by SMS." : resetResult.sms_error || "Give it to them yourself; it is not shown again." }}
          </p>
          <div class="mt-5 flex justify-end">
            <button type="button" class="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary" @click="closeReset">Done</button>
          </div>
        </template>
      </div>
    </div>
  </section>
</template>
