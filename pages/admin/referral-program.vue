<script setup lang="ts">
/**
 * Referral program for an organization: VIN verification at registration, incentives for verifying a
 * VIN and for each person registered through someone's referral ID (several levels deep), the
 * referral tree, and payouts. Organization admins manage their own organization; super admins
 * manage whichever organization they have switched into.
 */
definePageMeta({ layout: "admin" });

type Settings = {
  org_id: string;
  org_name: string | null;
  max_levels: number;
  vin_verification_enabled: boolean;
  incentives_enabled: boolean;
  vin_reward_ngn: number;
  level_rewards_ngn: number[];
  payout_methods: string[];
  airtime_wallet_ngn: number;
  data_wallet_ngn: number;
  vtpass_configured: boolean;
};
type PayoutPref = { method: "bank" | "airtime" | "data"; phone: string | null; network: string | null };
type SendResult = { earner_id: string; name?: string; ok: boolean; method?: string; message: string; sent_ngn?: number; remaining_ngn?: number };
type TelecomPayout = {
  id: string;
  earner_name: string | null;
  method: string;
  phone: string;
  network: string;
  amount_ngn: number;
  owed_ngn: number;
  plan: string | null;
  status: string;
  request_id: string;
  error: string | null;
  created_by: string | null;
  created_at: string;
};
type Wallet = { held: number; earned: number; paid: number };
type Person = {
  id: string;
  name: string;
  account_type: string;
  lga: string | null;
  ward: string | null;
  vin_verified: boolean;
  joined_at: string | null;
  direct_referrals: number | null;
};
type Leader = Person & { direct_verified: number; total_downline: number; wallet: Wallet };
type Summary = { members: number; vin_verified: number; referred: number; incentives: Wallet; top_referrers: Leader[] };
type Payout = {
  earner_id: string;
  name: string | null;
  phone: string | null;
  bank_name: string | null;
  account_number: string | null;
  account_name: string | null;
  amount_ngn: number;
  items: number;
  payout: PayoutPref;
};
type Incentive = {
  id: string;
  earner_name: string | null;
  kind: string;
  level: number;
  source_name: string | null;
  amount_ngn: number;
  status: "held" | "earned" | "sending" | "paid";
  created_at: string;
  payment_reference: string | null;
};
type TreeNode = Person & { referral_code: string | null; children: TreeNode[] };

const { apiBase, authHeaders, requireAdmin } = useAdminAuth();
const base = `${apiBase}/admin/referral-program`;

const settings = ref<Settings | null>(null);
const form = reactive({ vin_verification_enabled: true, incentives_enabled: false, vin_reward_ngn: 0, level_rewards_ngn: [] as number[], payout_methods: ["bank"] as string[] });
const sending = ref(false);
const sendResults = ref<SendResult[]>([]);
const telecomHistory = ref<TelecomPayout[]>([]);
const { setTab } = useAdminShell();
const METHOD_LABEL: Record<string, string> = { bank: "Bank transfer", airtime: "Airtime", data: "Data" };
const NETWORK_LABEL: Record<string, string> = { mtn: "MTN", airtel: "Airtel", glo: "Glo", "9mobile": "9mobile" };
const summary = ref<Summary | null>(null);
const payouts = ref<Payout[]>([]);
const incentives = ref<Incentive[]>([]);
const statusFilter = ref<"" | "held" | "earned" | "paid">("");
const selected = ref<Set<string>>(new Set());
const reference = ref("");
const tree = ref<TreeNode | null>(null);
const loading = ref(true);
const saving = ref(false);
const paying = ref(false);
const error = ref("");
const message = ref("");

const naira = (n: number) => `₦${(n || 0).toLocaleString()}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : "—");
const detail = (err: unknown, fallback: string) => {
  const d = (err as { data?: { detail?: string } })?.data?.detail;
  return typeof d === "string" ? d : fallback;
};

async function loadIncentives() {
  incentives.value = await $fetch<Incentive[]>(`${base}/incentives`, {
    headers: authHeaders(),
    query: statusFilter.value ? { status: statusFilter.value } : {},
  });
}

async function load() {
  error.value = "";
  try {
    const [s, sum, pay] = await Promise.all([
      $fetch<Settings>(base, { headers: authHeaders() }),
      $fetch<Summary>(`${base}/summary`, { headers: authHeaders() }),
      $fetch<Payout[]>(`${base}/payouts`, { headers: authHeaders() }),
    ]);
    settings.value = s;
    Object.assign(form, {
      vin_verification_enabled: s.vin_verification_enabled,
      incentives_enabled: s.incentives_enabled,
      vin_reward_ngn: s.vin_reward_ngn,
      level_rewards_ngn: [...s.level_rewards_ngn],
      payout_methods: [...s.payout_methods],
    });
    telecomHistory.value = await $fetch<TelecomPayout[]>(`${base}/payouts/telecom-history`, { headers: authHeaders() }).catch(() => []);
    summary.value = sum;
    payouts.value = pay;
    selected.value = new Set();
    await loadIncentives();
  } catch (err) {
    error.value = detail(err, "Could not load the referral program.");
  } finally {
    loading.value = false;
  }
}

watch(statusFilter, () => void loadIncentives());
onMounted(() => {
  if (requireAdmin()) void load();
});

async function save() {
  saving.value = true;
  message.value = "";
  error.value = "";
  try {
    settings.value = await $fetch<Settings>(base, {
      method: "PUT",
      headers: authHeaders(),
      body: { ...form, level_rewards_ngn: form.level_rewards_ngn.map((n) => Math.max(0, Math.round(Number(n) || 0))) },
    });
    message.value = "Saved. New amounts apply to incentives earned from now on.";
  } catch (err) {
    error.value = detail(err, "Could not save.");
  } finally {
    saving.value = false;
  }
}

function addLevel() {
  if (settings.value && form.level_rewards_ngn.length < settings.value.max_levels) form.level_rewards_ngn.push(0);
}

function toggle(id: string) {
  const next = new Set(selected.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selected.value = next;
}
const selectedTotal = computed(() => selectedBank.value.reduce((s, p) => s + p.amount_ngn, 0));

async function markPaid() {
  if (!selected.value.size) return;
  if (!reference.value.trim()) {
    error.value = "Enter the payment reference (for example the bank transfer batch number).";
    return;
  }
  if (!selectedBank.value.length) return;
  if (!confirm(`Record ${naira(selectedTotal.value)} as paid to ${selectedBank.value.length} person(s) by bank transfer? Do this only after the money has been sent.`)) return;
  paying.value = true;
  error.value = "";
  try {
    const res = await $fetch<{ marked_paid: number }>(`${base}/payouts/mark-paid`, {
      method: "POST",
      headers: authHeaders(),
      body: { earner_ids: selectedBank.value.map((p) => p.earner_id), payment_reference: reference.value.trim() },
    });
    message.value = `Recorded ${res.marked_paid} incentive(s) as paid.`;
    reference.value = "";
    await load();
  } catch (err) {
    error.value = detail(err, "Could not record the payment.");
  } finally {
    paying.value = false;
  }
}

const selectedTelecom = computed(() => payouts.value.filter((p) => selected.value.has(p.earner_id) && p.payout.method !== "bank"));
const selectedBank = computed(() => payouts.value.filter((p) => selected.value.has(p.earner_id) && p.payout.method === "bank"));

async function sendTelecom() {
  if (!selectedTelecom.value.length) return;
  const total = selectedTelecom.value.reduce((s, p) => s + p.amount_ngn, 0);
  if (!confirm(`Send airtime/data worth up to ${naira(total)} to ${selectedTelecom.value.length} person(s) now? It is charged to your organization's airtime/data wallet.`)) return;
  sending.value = true;
  error.value = "";
  try {
    const res = await $fetch<{ sent: number; results: SendResult[] }>(`${base}/payouts/send-telecom`, {
      method: "POST",
      headers: authHeaders(),
      body: { earner_ids: selectedTelecom.value.map((p) => p.earner_id) },
    });
    sendResults.value = res.results;
    message.value = `Sent to ${res.sent} of ${res.results.length}.`;
    await load();
  } catch (err) {
    error.value = detail(err, "Could not send airtime/data.");
  } finally {
    sending.value = false;
  }
}

async function resolvePayout(p: TelecomPayout, delivered: boolean) {
  const text = delivered
    ? `Confirm VTpass request ${p.request_id} was delivered? It is recorded as paid and charged to the wallet.`
    : `Confirm VTpass request ${p.request_id} failed? The amount goes back to what ${p.earner_name} is owed.`;
  if (!confirm(text)) return;
  try {
    await $fetch(`${base}/payouts/telecom/${p.id}/resolve`, { method: "POST", headers: authHeaders(), body: { delivered } });
    await load();
  } catch (err) {
    error.value = detail(err, "Could not resolve this payout.");
  }
}

async function openTree(id: string) {
  try {
    tree.value = await $fetch<TreeNode>(`${base}/tree/${id}`, { headers: authHeaders(), query: { depth: 3 } });
  } catch (err) {
    error.value = detail(err, "Could not load this person's team.");
  }
}

function exportPayoutsCsv() {
  const rows = [["Name", "Phone", "Paid by", "Payout phone", "Network", "Bank", "Account number", "Account name", "Amount (NGN)", "Incentives"]];
  for (const p of payouts.value)
    rows.push([p.name || "", p.phone || "", METHOD_LABEL[p.payout.method], p.payout.phone || "", NETWORK_LABEL[p.payout.network || ""] || "", p.bank_name || "", p.account_number || "", p.account_name || "", String(p.amount_ngn), String(p.items)]);
  const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `incentive-payouts-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const statusLabel: Record<string, string> = { held: "Held (VIN not verified)", earned: "To be paid", sending: "Being sent", paid: "Paid" };

function incentiveFor(r: Incentive) {
  if (r.kind === "vin_verified") return "Verified their VIN";
  if (r.kind === "carry_over") return r.source_name || "Balance carried over";
  return `Level ${r.level}: ${r.source_name || "new member"} registered`;
}

// ---- find anyone, to see their team and what they have earned ----
type FoundPerson = Person & { referral_code: string | null; referred_by_name: string | null; phone: string | null; total_downline: number; wallet: Wallet };
const peopleQuery = ref("");
const people = ref<FoundPerson[]>([]);
const peopleSearched = ref(false);
const searchingPeople = ref(false);

async function searchPeople() {
  const q = peopleQuery.value.trim();
  if (q.length < 2) {
    people.value = [];
    peopleSearched.value = false;
    return;
  }
  searchingPeople.value = true;
  try {
    people.value = await $fetch<FoundPerson[]>(`${base}/people`, { headers: authHeaders(), query: { q } });
    peopleSearched.value = true;
  } catch (err) {
    error.value = detail(err, "Could not search.");
  } finally {
    searchingPeople.value = false;
  }
}

// ---- bring rewards up to date with the settings ----
const recalculating = ref(false);
async function recalculate() {
  if (!confirm("Credit every reward people should have under the current settings (for example for people who registered before incentives were turned on), and release held rewards of people who may now earn? A reward already credited is never credited twice.")) return;
  recalculating.value = true;
  error.value = "";
  message.value = "";
  try {
    const res = await $fetch<{ people: number; referral_ids_created: number; rewards_credited: number; rewards_released: number; incentives_enabled: boolean }>(
      `${base}/recalculate`,
      { method: "POST", headers: authHeaders() },
    );
    message.value = res.incentives_enabled
      ? `Checked ${res.people.toLocaleString()} people: ${res.rewards_credited.toLocaleString()} reward(s) credited, ${res.rewards_released.toLocaleString()} released, ${res.referral_ids_created.toLocaleString()} referral ID(s) created.`
      : `Checked ${res.people.toLocaleString()} people and created ${res.referral_ids_created.toLocaleString()} referral ID(s). No rewards were credited because Pay incentives is off.`;
    await load();
  } catch (err) {
    error.value = detail(err, "Could not bring rewards up to date.");
  } finally {
    recalculating.value = false;
  }
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <div>
      <p class="text-xs font-semibold uppercase tracking-wide text-outline">{{ settings?.org_name || "Organization" }}</p>
      <h1 class="mt-1 text-2xl font-bold tracking-tight text-primary">Referrals &amp; incentives</h1>
      <p class="mt-1 max-w-3xl text-sm text-outline">
        Voters and members each get a referral ID. People who register with it join their team, and the people those
        people bring join it too. Choose whether registration asks for a VIN, and what is paid for a verified VIN and
        for each person registered at each level. Super admins: switch into an organization to manage its program.
      </p>
    </div>

    <p v-if="loading" class="text-sm text-outline">Loading…</p>
    <p v-if="error" class="text-sm text-red-500">{{ error }}</p>
    <p v-if="message" class="text-sm text-emerald-600">{{ message }}</p>

    <template v-if="settings">
      <div v-if="!settings.incentives_enabled" class="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <strong>Pay incentives is off,</strong> so no one earns anything for registering people or verifying a VIN. Turn it on
        below and save. To credit people who already registered, use <em>Bring rewards up to date</em> afterwards.
      </div>
      <div v-else-if="settings.vin_verification_enabled && summary && summary.incentives.held > 0" class="rounded-xl border border-ui-border bg-surface-container-lowest px-4 py-3 text-sm">
        {{ naira(summary.incentives.held) }} is held because the people who earned it have not verified their VIN yet. It is
        released the moment each of them verifies in the app, or for everyone if you turn VIN verification off.
      </div>

      <!-- Settings -->
      <form class="ui-card space-y-4 p-5" @submit.prevent="save">
        <h2 class="font-semibold">Settings</h2>
        <label class="flex items-start gap-3">
          <input v-model="form.vin_verification_enabled" type="checkbox" class="mt-1 h-4 w-4" />
          <span>
            <span class="text-sm font-semibold">VIN verification at registration</span>
            <span class="block text-xs text-outline">
              On: voters and members are asked for their VIN, checked against your voter records. Only people with a
              verified VIN receive incentives, and a new person counts for the people above them once their VIN is
              verified. Anyone who skips it can verify later in the app; what they earned meanwhile is held and released
              then. Off: no VIN is asked for and everyone counts at once.
            </span>
          </span>
        </label>
        <label class="flex items-start gap-3">
          <input v-model="form.incentives_enabled" type="checkbox" class="mt-1 h-4 w-4" />
          <span>
            <span class="text-sm font-semibold">Pay incentives</span>
            <span class="block text-xs text-outline">Off: nothing new is earned. Incentives already earned stay, and can still be paid.</span>
          </span>
        </label>
        <div class="grid gap-4 sm:grid-cols-2">
          <label class="block">
            <span class="text-xs text-outline">Incentive for verifying a VIN (₦, once per person)</span>
            <input v-model.number="form.vin_reward_ngn" type="number" min="0" max="1000000" class="ui-input mt-1" :disabled="!form.vin_verification_enabled" />
          </label>
        </div>
        <div>
          <p class="text-xs text-outline">Incentive per person registered under someone, by level (₦). Level 1: they used that person's referral ID. Level 2: they used the ID of someone that person brought in. And so on.</p>
          <div class="mt-2 flex flex-wrap items-end gap-3">
            <label v-for="(_, i) in form.level_rewards_ngn" :key="i" class="block w-32">
              <span class="text-xs text-outline">Level {{ i + 1 }}</span>
              <input v-model.number="form.level_rewards_ngn[i]" type="number" min="0" max="1000000" class="ui-input mt-1" />
            </label>
            <button v-if="form.level_rewards_ngn.length < settings.max_levels" type="button" class="rounded-lg border border-ui-border px-3 py-2 text-sm" @click="addLevel">+ Level</button>
            <button v-if="form.level_rewards_ngn.length" type="button" class="rounded-lg border border-ui-border px-3 py-2 text-sm" @click="form.level_rewards_ngn.pop()">− Level</button>
          </div>
        </div>
        <fieldset>
          <legend class="text-xs text-outline">How incentives can be paid (each person chooses one of these in the app)</legend>
          <div class="mt-2 flex flex-wrap gap-4">
            <label v-for="m in ['bank', 'airtime', 'data']" :key="m" class="flex items-center gap-2 text-sm">
              <input v-model="form.payout_methods" type="checkbox" :value="m" class="h-4 w-4" />
              {{ METHOD_LABEL[m] }}
            </label>
          </div>
          <p class="mt-1 text-xs text-outline">
            Airtime and data are sent through VTpass and charged to your organization's prepaid wallets:
            airtime {{ naira(settings.airtime_wallet_ngn) }}, data {{ naira(settings.data_wallet_ngn) }}.
            <button type="button" class="underline" @click="setTab('telecom')">Top up on Airtime &amp; Data packs</button>.
            Data pays the largest enabled data plan that fits what the person is owed; the rest stays owed.
            <span v-if="!settings.vtpass_configured" class="font-semibold text-amber-700">VTpass is not set up on the platform yet, so airtime/data cannot be sent.</span>
          </p>
        </fieldset>
        <p class="text-xs text-outline">Changes apply to incentives earned from now on; amounts already earned do not change. Incentives are for registering and verifying only.</p>
        <div class="flex flex-wrap items-center gap-3">
          <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50" :disabled="saving">
            {{ saving ? "Saving…" : "Save settings" }}
          </button>
          <button type="button" class="rounded-lg border border-ui-border px-4 py-2 text-sm font-semibold disabled:opacity-50" :disabled="recalculating || saving" @click="recalculate">
            {{ recalculating ? "Working…" : "Bring rewards up to date" }}
          </button>
        </div>
      </form>

      <!-- Find a person -->
      <section class="ui-card space-y-3 p-5">
        <h2 class="font-semibold">Find a person</h2>
        <form class="flex flex-wrap gap-2" @submit.prevent="searchPeople">
          <input v-model="peopleQuery" type="search" class="ui-input min-w-[16rem] flex-1" placeholder="Name, phone, email or referral ID" aria-label="Find a person" />
          <button type="submit" class="rounded-lg bg-deep-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" :disabled="searchingPeople || peopleQuery.trim().length < 2">
            {{ searchingPeople ? "Searching…" : "Search" }}
          </button>
        </form>
        <div v-if="peopleSearched" class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead><tr class="border-b border-ui-border/40 text-outline"><th class="py-1 pr-3">Name</th><th class="py-1 pr-3">Referral ID</th><th class="py-1 pr-3">Referred by</th><th class="py-1 pr-3">Brought in</th><th class="py-1 pr-3">Whole team</th><th class="py-1 pr-3">Held</th><th class="py-1 pr-3">To be paid</th><th class="py-1 pr-3">Paid</th><th class="py-1"></th></tr></thead>
            <tbody>
              <tr v-for="p in people" :key="p.id" class="border-b border-ui-border/20">
                <td class="py-1.5 pr-3">
                  {{ p.name }} <span class="capitalize text-outline">· {{ p.account_type }}</span>
                  <span v-if="!p.vin_verified" class="text-amber-700"> · VIN not verified</span>
                  <span v-if="p.phone" class="block text-outline">{{ p.phone }}</span>
                </td>
                <td class="py-1.5 pr-3 font-mono">{{ p.referral_code || "—" }}</td>
                <td class="py-1.5 pr-3">{{ p.referred_by_name || "—" }}</td>
                <td class="py-1.5 pr-3">{{ p.direct_referrals ?? 0 }}</td>
                <td class="py-1.5 pr-3">{{ p.total_downline }}</td>
                <td class="py-1.5 pr-3">{{ naira(p.wallet.held) }}</td>
                <td class="py-1.5 pr-3">{{ naira(p.wallet.earned) }}</td>
                <td class="py-1.5 pr-3">{{ naira(p.wallet.paid) }}</td>
                <td class="py-1.5"><button type="button" class="text-emerald-700 underline" @click="openTree(p.id)">View team</button></td>
              </tr>
              <tr v-if="!people.length"><td colspan="9" class="py-2 text-outline">No one matches.</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Summary -->
      <section v-if="summary" class="ui-card space-y-3 p-5">
        <h2 class="font-semibold">Overview</h2>
        <dl class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
          <div><dt class="text-xs text-outline">Voters &amp; members</dt><dd class="text-lg font-semibold">{{ summary.members.toLocaleString() }}</dd></div>
          <div><dt class="text-xs text-outline">VIN verified</dt><dd class="text-lg font-semibold">{{ summary.vin_verified.toLocaleString() }}</dd></div>
          <div><dt class="text-xs text-outline">Joined through a referral</dt><dd class="text-lg font-semibold">{{ summary.referred.toLocaleString() }}</dd></div>
          <div><dt class="text-xs text-outline">To be paid</dt><dd class="text-lg font-semibold">{{ naira(summary.incentives.earned) }}</dd></div>
          <div><dt class="text-xs text-outline">Held (no VIN yet)</dt><dd class="text-lg font-semibold">{{ naira(summary.incentives.held) }}</dd></div>
          <div><dt class="text-xs text-outline">Paid</dt><dd class="text-lg font-semibold">{{ naira(summary.incentives.paid) }}</dd></div>
        </dl>
        <h3 class="pt-2 text-sm font-semibold">Top referrers</h3>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead><tr class="border-b border-ui-border/40 text-outline"><th class="py-1 pr-3">Name</th><th class="py-1 pr-3">Brought in</th><th class="py-1 pr-3">Of them verified</th><th class="py-1 pr-3">Whole team</th><th class="py-1 pr-3">To be paid</th><th class="py-1 pr-3">Paid</th><th class="py-1"></th></tr></thead>
            <tbody>
              <tr v-for="p in summary.top_referrers" :key="p.id" class="border-b border-ui-border/20">
                <td class="py-1.5 pr-3">{{ p.name }} <span v-if="!p.vin_verified" class="text-amber-700">· VIN not verified</span></td>
                <td class="py-1.5 pr-3">{{ p.direct_referrals }}</td>
                <td class="py-1.5 pr-3">{{ p.direct_verified }}</td>
                <td class="py-1.5 pr-3">{{ p.total_downline }}</td>
                <td class="py-1.5 pr-3">{{ naira(p.wallet.earned) }}</td>
                <td class="py-1.5 pr-3">{{ naira(p.wallet.paid) }}</td>
                <td class="py-1.5"><button type="button" class="text-emerald-700 underline" @click="openTree(p.id)">View team</button></td>
              </tr>
              <tr v-if="!summary.top_referrers.length"><td colspan="7" class="py-2 text-outline">No referrals yet.</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Tree -->
      <section v-if="tree" class="ui-card space-y-2 p-5">
        <div class="flex items-center justify-between">
          <h2 class="font-semibold">{{ tree.name }}'s team <span class="text-xs font-normal text-outline">({{ tree.referral_code }}, 3 levels)</span></h2>
          <button type="button" class="text-sm underline" @click="tree = null">Close</button>
        </div>
        <ul class="space-y-1 text-sm">
          <li v-for="c in tree.children" :key="c.id">
            <span class="font-semibold">{{ c.name }}</span>
            <span class="text-xs text-outline"> · {{ c.vin_verified ? "VIN verified" : "VIN not verified" }} · brought in {{ c.direct_referrals }}</span>
            <ul class="ml-5 mt-1 space-y-1 border-l border-ui-border/40 pl-3">
              <li v-for="g in c.children" :key="g.id">
                {{ g.name }} <span class="text-xs text-outline">· {{ g.vin_verified ? "VIN verified" : "VIN not verified" }} · brought in {{ g.direct_referrals }}</span>
                <ul class="ml-5 mt-1 space-y-1 border-l border-ui-border/40 pl-3">
                  <li v-for="gg in g.children" :key="gg.id" class="text-xs">{{ gg.name }} · {{ gg.vin_verified ? "VIN verified" : "VIN not verified" }}<template v-if="gg.direct_referrals"> · brought in {{ gg.direct_referrals }} (<button type="button" class="underline" @click="openTree(gg.id)">open</button>)</template></li>
                </ul>
              </li>
            </ul>
          </li>
          <li v-if="!tree.children.length" class="text-outline">No one has registered with this person's referral ID yet.</li>
        </ul>
      </section>

      <!-- Payouts -->
      <section class="ui-card overflow-hidden">
        <div class="flex flex-wrap items-end justify-between gap-3 border-b border-ui-border/40 px-5 py-3">
          <div>
            <h2 class="font-semibold">Payouts</h2>
            <p class="text-xs text-outline">Who is owed and how each person chose to be paid. Airtime and data are sent from here; for bank transfers, send the money, then record it.</p>
          </div>
          <button v-if="payouts.length" type="button" class="rounded-lg border border-ui-border px-3 py-1.5 text-xs" @click="exportPayoutsCsv">Download CSV</button>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead><tr class="border-b border-ui-border/40 text-outline"><th class="px-5 py-2"></th><th class="py-2 pr-3">Name</th><th class="py-2 pr-3">Phone</th><th class="py-2 pr-3">Paid by</th><th class="py-2 pr-3">Bank details</th><th class="py-2 pr-3">Amount</th><th class="py-2 pr-5">Items</th></tr></thead>
            <tbody>
              <tr v-for="p in payouts" :key="p.earner_id" class="border-b border-ui-border/20">
                <td class="px-5 py-1.5"><input type="checkbox" :checked="selected.has(p.earner_id)" :aria-label="`Select ${p.name}`" @change="toggle(p.earner_id)" /></td>
                <td class="py-1.5 pr-3">{{ p.name }}</td>
                <td class="py-1.5 pr-3">{{ p.phone || "—" }}</td>
                <td class="py-1.5 pr-3">
                  {{ METHOD_LABEL[p.payout.method] }}
                  <span v-if="p.payout.method !== 'bank'" class="block text-outline">{{ p.payout.phone || "no phone" }} · {{ NETWORK_LABEL[p.payout.network || ""] || "no network" }}</span>
                </td>
                <td class="py-1.5 pr-3">
                  <template v-if="p.account_number">{{ p.bank_name }} · {{ p.account_number }} · {{ p.account_name }}</template>
                  <span v-else class="text-amber-700">No bank details yet</span>
                </td>
                <td class="py-1.5 pr-3 font-semibold">{{ naira(p.amount_ngn) }}</td>
                <td class="py-1.5 pr-5">{{ p.items }}</td>
              </tr>
              <tr v-if="!payouts.length"><td colspan="7" class="px-5 py-3 text-outline">Nothing is owed right now.</td></tr>
            </tbody>
          </table>
        </div>
        <div v-if="payouts.length" class="flex flex-wrap items-end gap-3 px-5 py-4">
          <label class="block">
            <span class="text-xs text-outline">Payment reference</span>
            <input v-model.trim="reference" type="text" maxlength="120" placeholder="e.g. transfer batch number" class="ui-input mt-1" />
          </label>
          <button type="button" class="rounded-lg bg-deep-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" :disabled="paying || !selectedBank.length" @click="markPaid">
            {{ paying ? "Recording…" : `Record bank transfers: ${naira(selectedTotal)} (${selectedBank.length})` }}
          </button>
          <button type="button" class="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" :disabled="sending || !selectedTelecom.length" @click="sendTelecom">
            {{ sending ? "Sending…" : `Send airtime / data now (${selectedTelecom.length})` }}
          </button>
        </div>
        <ul v-if="sendResults.length" class="space-y-1 px-5 pb-4 text-xs">
          <li v-for="r in sendResults" :key="r.earner_id" :class="r.ok ? 'text-emerald-700' : 'text-red-600'">
            {{ r.name }}: {{ r.ok ? `sent ${naira(r.sent_ngn || 0)}${r.remaining_ngn ? `, ${naira(r.remaining_ngn)} still owed` : ""}` : r.message }}
          </li>
        </ul>
        <div v-if="telecomHistory.length" class="border-t border-ui-border/40 px-5 py-3">
          <h3 class="text-sm font-semibold">Airtime &amp; data payouts</h3>
          <table class="mt-2 w-full text-left text-xs">
            <thead><tr class="text-outline"><th class="py-1 pr-3">When</th><th class="py-1 pr-3">To</th><th class="py-1 pr-3">What</th><th class="py-1 pr-3">Amount</th><th class="py-1 pr-3">Status</th><th class="py-1">VTpass request</th></tr></thead>
            <tbody>
              <tr v-for="t in telecomHistory" :key="t.id" class="border-t border-ui-border/20 align-top">
                <td class="py-1 pr-3">{{ when(t.created_at) }}</td>
                <td class="py-1 pr-3">{{ t.earner_name }} · {{ t.phone }} ({{ NETWORK_LABEL[t.network] || t.network }})</td>
                <td class="py-1 pr-3">{{ t.method === "data" ? t.plan || "Data" : "Airtime" }}</td>
                <td class="py-1 pr-3">{{ naira(t.amount_ngn) }}</td>
                <td class="py-1 pr-3">
                  {{ t.status }}
                  <template v-if="t.status === 'unknown'">
                    · <button type="button" class="underline" @click="resolvePayout(t, true)">Delivered</button>
                    · <button type="button" class="underline" @click="resolvePayout(t, false)">Failed</button>
                  </template>
                </td>
                <td class="py-1 font-mono">{{ t.request_id }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Incentive log -->
      <section class="ui-card overflow-hidden">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-ui-border/40 px-5 py-3">
          <h2 class="font-semibold">Incentive log</h2>
          <select v-model="statusFilter" class="ui-input w-auto">
            <option value="">All</option>
            <option value="held">Held (VIN not verified)</option>
            <option value="earned">To be paid</option>
            <option value="paid">Paid</option>
          </select>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead><tr class="border-b border-ui-border/40 text-outline"><th class="px-5 py-2">Date</th><th class="py-2 pr-3">Earned by</th><th class="py-2 pr-3">For</th><th class="py-2 pr-3">Amount</th><th class="py-2 pr-5">Status</th></tr></thead>
            <tbody>
              <tr v-for="r in incentives" :key="r.id" class="border-b border-ui-border/20">
                <td class="px-5 py-1.5">{{ when(r.created_at) }}</td>
                <td class="py-1.5 pr-3">{{ r.earner_name }}</td>
                <td class="py-1.5 pr-3">{{ incentiveFor(r) }}</td>
                <td class="py-1.5 pr-3">{{ naira(r.amount_ngn) }}</td>
                <td class="py-1.5 pr-5">{{ statusLabel[r.status] }}<template v-if="r.payment_reference"> · {{ r.payment_reference }}</template></td>
              </tr>
              <tr v-if="!incentives.length"><td colspan="5" class="px-5 py-3 text-outline">No incentives yet.</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
