<script setup lang="ts">
import { apiError, type GeoUnit } from "~/composables/useFieldOps";

definePageMeta({ layout: "admin" });

type Options = {
  lgas: { name: string; wards: string[] }[];
  senatorial_district: string[];
  federal_constituency: string[];
  state_constituency: string[];
  placeholders: string[];
  agent_groups: { id: string; label: string }[];
};
type Preview = { voters: number; contacts: number; agents: number; agent_groups: Record<string, number>; with_phone: number; recipients: number; segments: number; credits: number; areas: string[] };
type Broadcast = {
  id: string;
  body: string;
  areas: string[];
  audience: string[];
  status: "sending" | "done" | "failed";
  recipients: number;
  sent: number;
  failed: number;
  errors: string[];
  sender_id: string | null;
  created_by: string | null;
  created_at: string;
  finished_at: string | null;
};
type PickKind = "lgas" | "wards" | "polling_units" | "senatorial_districts" | "federal_constituencies" | "state_constituencies";

const route = useRoute();
const { requireAdmin, isSuperAdmin, isOrgManager, isImpersonating, authHeaders, apiBase } = useAdminAuth();
const ops = useFieldOps();

const options = ref<Options | null>(null);
const loading = ref(true);
const error = ref("");
const message = ref("");
const busy = ref(false);

// Who gets it, and where: everyone, or anyone in any chosen area (each number gets it once).
const target = reactive({
  everywhere: false,
  include_voters: true,
  include_contacts: false,
  agent_groups: [] as string[],
  lgas: [] as string[],
  wards: [] as { lga: string; ward: string }[],
  polling_units: [] as string[],
  senatorial_districts: [] as string[],
  federal_constituencies: [] as string[],
  state_constituencies: [] as string[],
});
const unitNames = reactive<Record<string, string>>({});
const pick = ref<PickKind>("lgas");
const PICKS: { id: PickKind; label: string }[] = [
  { id: "lgas", label: "LGA" },
  { id: "wards", label: "Ward" },
  { id: "polling_units", label: "Polling unit" },
  { id: "senatorial_districts", label: "Senatorial district" },
  { id: "federal_constituencies", label: "Federal constituency" },
  { id: "state_constituencies", label: "State constituency" },
];
const wardLga = ref("");
const unitLga = ref("");
const unitWard = ref("");
const wardUnits = ref<GeoUnit[]>([]);
const unitSearch = ref("");

const body = ref("");
const testPhone = ref("");
const preview = ref<Preview | null>(null);
const previewing = ref(false);
const history = ref<Broadcast[]>([]);

const canSend = computed(() => isOrgManager.value || (isSuperAdmin.value && isImpersonating.value));
const chosenCount = computed(
  () =>
    target.lgas.length + target.wards.length + target.polling_units.length + target.senatorial_districts.length +
    target.federal_constituencies.length + target.state_constituencies.length,
);
const whoChosen = computed(() => target.include_voters || target.include_contacts || target.agent_groups.length > 0);
const ready = computed(() => whoChosen.value && (target.everywhere || chosenCount.value > 0));
const pages = computed(() => (body.value.length <= 160 ? 1 : Math.ceil(body.value.length / 153)));

function toggle(list: string[], value: string) {
  const i = list.indexOf(value);
  if (i === -1) list.push(value);
  else list.splice(i, 1);
}
function toggleWard(lga: string, ward: string) {
  const i = target.wards.findIndex((w) => w.lga === lga && w.ward === ward);
  if (i === -1) target.wards.push({ lga, ward });
  else target.wards.splice(i, 1);
}
const hasWard = (lga: string, ward: string) => target.wards.some((w) => w.lga === lga && w.ward === ward);
function clearAll() {
  for (const k of ["lgas", "wards", "polling_units", "senatorial_districts", "federal_constituencies", "state_constituencies"] as const) target[k].splice(0);
}

const chips = computed(() => [
  ...target.lgas.map((v) => ({ label: `${v} LGA`, remove: () => toggle(target.lgas, v) })),
  ...target.wards.map((w) => ({ label: `${w.ward} (${w.lga})`, remove: () => toggleWard(w.lga, w.ward) })),
  ...target.polling_units.map((c) => ({ label: unitNames[c] ? `${unitNames[c]} (${c})` : c, remove: () => toggle(target.polling_units, c) })),
  ...target.senatorial_districts.map((v) => ({ label: `${v} senatorial`, remove: () => toggle(target.senatorial_districts, v) })),
  ...target.federal_constituencies.map((v) => ({ label: `${v} (federal)`, remove: () => toggle(target.federal_constituencies, v) })),
  ...target.state_constituencies.map((v) => ({ label: `${v} (state)`, remove: () => toggle(target.state_constituencies, v) })),
]);

const unitWards = computed(() => options.value?.lgas.find((l) => l.name === unitLga.value)?.wards ?? []);
const shownUnits = computed(() => {
  const q = unitSearch.value.trim().toLowerCase();
  return q ? wardUnits.value.filter((u) => u.name.toLowerCase().includes(q) || u.code.toLowerCase().includes(q)) : wardUnits.value;
});
watch([unitLga, unitWard], async () => {
  wardUnits.value = [];
  if (!unitLga.value || !unitWard.value) return;
  try {
    const res = await ops.wardUnits(unitLga.value, unitWard.value);
    wardUnits.value = res.units;
    for (const u of res.units) unitNames[u.code] = u.name;
  } catch (e) {
    error.value = apiError(e, "Could not load the polling units.");
  }
});
watch(unitLga, () => (unitWard.value = ""));

async function call<T>(path: string, opts: Record<string, unknown> = {}) {
  return $fetch<T>(`${apiBase}${path}`, { headers: authHeaders(), ...opts });
}

const payload = () => ({ target: { ...target }, body: body.value.trim() || "x" });

let previewTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  [() => JSON.stringify(target), body],
  () => {
    if (previewTimer) clearTimeout(previewTimer);
    if (!ready.value) {
      preview.value = null;
      return;
    }
    previewTimer = setTimeout(() => void runPreview(), 400);
  },
);
async function runPreview() {
  previewing.value = true;
  try {
    preview.value = await call<Preview>("/admin/sms/area/preview", { method: "POST", body: payload() });
  } catch (e) {
    preview.value = null;
    error.value = apiError(e, "Could not count the recipients.");
  } finally {
    previewing.value = false;
  }
}

async function sendTest() {
  error.value = "";
  message.value = "";
  if (!testPhone.value.trim() || !body.value.trim()) {
    error.value = "Write the message and enter your phone number for the test.";
    return;
  }
  busy.value = true;
  try {
    const res = await call<{ ok: boolean; error?: string; text: string }>("/admin/sms/area/test", {
      method: "POST",
      body: { ...payload(), phone: testPhone.value.trim() },
    });
    if (res.ok) message.value = `Test sent: “${res.text}”`;
    else error.value = `Test failed: ${res.error || "unknown error"}`;
  } catch (e) {
    error.value = apiError(e, "Test failed.");
  } finally {
    busy.value = false;
  }
}

async function send() {
  if (!preview.value || !body.value.trim()) return;
  const p = preview.value;
  if (!confirm(`Send this SMS to ${p.recipients.toLocaleString()} phone number(s) (${whoLabel.value}) in ${p.areas.join(", ")}?\n\nAbout ${p.credits.toLocaleString()} SMS credit(s). This can't be undone.`)) return;
  error.value = "";
  message.value = "";
  busy.value = true;
  try {
    await call<Broadcast>("/admin/sms/area/send", { method: "POST", body: payload() });
    message.value = "Sending. Progress shows below.";
    body.value = "";
    await loadHistory();
  } catch (e) {
    error.value = apiError(e, "Could not send.");
  } finally {
    busy.value = false;
  }
}

let poll: ReturnType<typeof setInterval> | null = null;
async function loadHistory() {
  history.value = await call<Broadcast[]>("/admin/sms/area/broadcasts");
  const sending = history.value.some((b) => b.status === "sending");
  if (sending && !poll) poll = setInterval(() => void loadHistory().catch(() => {}), 3000);
  if (!sending && poll) {
    clearInterval(poll);
    poll = null;
  }
}
onBeforeUnmount(() => {
  if (poll) clearInterval(poll);
});

function fmt(ts: string | null) {
  return ts ? new Date(ts).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }) : "";
}

onMounted(async () => {
  if (!requireAdmin(route.fullPath)) return;
  if (!canSend.value) {
    loading.value = false;
    return;
  }
  try {
    options.value = await call<Options>("/admin/sms/area/options");
    await loadHistory();
  } catch (e) {
    error.value = apiError(e, "Could not load.");
  } finally {
    loading.value = false;
  }
});

const whoLabel = computed(() =>
  [
    target.include_voters ? "voters" : "",
    target.include_contacts ? "supporter contacts" : "",
    ...(options.value?.agent_groups ?? []).filter((g) => target.agent_groups.includes(g.id)).map((g) => g.label),
  ]
    .filter(Boolean)
    .join(", "),
);

useHead({ title: "Send SMS" });
const card = "rounded-2xl bg-surface-container-lowest p-5 shadow-sm";
const capsLabel = "font-label-caps text-[11px] font-semibold uppercase tracking-wider text-outline";
const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs font-semibold ${on ? "border-deep-navy bg-deep-navy text-pure-white" : "border-outline-variant text-on-surface hover:bg-surface-container-low"}`;
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6 md:p-8">
    <div>
      <p :class="capsLabel">Messaging</p>
      <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">Send SMS</h1>
      <p class="mt-1 max-w-3xl text-sm text-outline">
        Text voters, supporter contacts, polling unit agents, Ward Collation Officers and Senatorial Collation Officers, everywhere
        or by LGA, ward, polling unit, senatorial district or constituency. Each phone number gets the message once. Messages go out
        under your organization's promotional sender ID (or the platform's until yours is approved).
      </p>
    </div>

    <p v-if="message" class="text-sm text-action-green" role="status">{{ message }}</p>
    <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>

    <div v-if="loading" :class="card" class="h-40 animate-pulse" />
    <p v-else-if="!canSend" class="rounded-xl bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
      Only organization admins send SMS. Super admins: enter an organization first.
    </p>

    <template v-else-if="options">
      <section :class="card">
        <h2 class="font-button-text text-lg font-bold text-primary">1. Who gets it</h2>
        <div class="mt-3 grid gap-2 sm:grid-cols-2">
          <label class="flex items-center gap-2 text-sm">
            <input v-model="target.include_voters" type="checkbox" class="h-4 w-4" />
            Registered voters
          </label>
          <label class="flex items-center gap-2 text-sm">
            <input v-model="target.include_contacts" type="checkbox" class="h-4 w-4" />
            Supporter contacts
          </label>
          <label v-for="g in options.agent_groups" :key="g.id" class="flex items-center gap-2 text-sm">
            <input type="checkbox" class="h-4 w-4" :checked="target.agent_groups.includes(g.id)" @change="toggle(target.agent_groups, g.id)" />
            {{ g.label }}
          </label>
        </div>
        <p v-if="!whoChosen" class="mt-2 text-xs text-error">Choose at least one group.</p>
      </section>

      <section :class="card">
        <h2 class="font-button-text text-lg font-bold text-primary">2. Where</h2>
        <div class="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Where">
          <button type="button" role="radio" :aria-checked="target.everywhere" class="rounded-xl px-3 py-1.5 text-sm font-semibold" :class="target.everywhere ? 'bg-deep-navy text-pure-white' : 'bg-surface-container text-on-surface'" @click="target.everywhere = true">Every area</button>
          <button type="button" role="radio" :aria-checked="!target.everywhere" class="rounded-xl px-3 py-1.5 text-sm font-semibold" :class="!target.everywhere ? 'bg-deep-navy text-pure-white' : 'bg-surface-container text-on-surface'" @click="target.everywhere = false">Choose areas</button>
        </div>
        <p v-if="target.everywhere" class="mt-3 text-sm text-outline">Everyone in the chosen groups, wherever they are.</p>
        <template v-else>
        <p class="mt-3 text-xs text-outline">A Senatorial Collation Officer gets it when their district covers a chosen area.</p>
        <div class="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Area type">
          <button v-for="p in PICKS" :key="p.id" type="button" role="tab" :aria-selected="pick === p.id" class="rounded-xl px-3 py-1.5 text-sm font-semibold" :class="pick === p.id ? 'bg-deep-navy text-pure-white' : 'bg-surface-container text-on-surface'" @click="pick = p.id">
            {{ p.label }}
          </button>
        </div>

        <div class="mt-4 max-h-72 overflow-y-auto">
          <div v-if="pick === 'lgas'" class="flex flex-wrap gap-2">
            <button v-for="l in options.lgas" :key="l.name" type="button" :class="chip(target.lgas.includes(l.name))" :aria-pressed="target.lgas.includes(l.name)" @click="toggle(target.lgas, l.name)">{{ l.name }}</button>
          </div>

          <div v-else-if="pick === 'wards'" class="flex flex-col gap-3">
            <select v-model="wardLga" class="ui-input h-10 w-auto" aria-label="LGA">
              <option value="">Choose an LGA…</option>
              <option v-for="l in options.lgas" :key="l.name" :value="l.name">{{ l.name }}</option>
            </select>
            <div v-if="wardLga" class="flex flex-wrap gap-2">
              <button v-for="w in options.lgas.find((l) => l.name === wardLga)?.wards || []" :key="w" type="button" :class="chip(hasWard(wardLga, w))" :aria-pressed="hasWard(wardLga, w)" @click="toggleWard(wardLga, w)">{{ w }}</button>
            </div>
          </div>

          <div v-else-if="pick === 'polling_units'" class="flex flex-col gap-3">
            <div class="flex flex-wrap gap-2">
              <select v-model="unitLga" class="ui-input h-10 w-auto" aria-label="LGA">
                <option value="">Choose an LGA…</option>
                <option v-for="l in options.lgas" :key="l.name" :value="l.name">{{ l.name }}</option>
              </select>
              <select v-model="unitWard" class="ui-input h-10 w-auto" aria-label="Ward" :disabled="!unitLga">
                <option value="">Choose a ward…</option>
                <option v-for="w in unitWards" :key="w" :value="w">{{ w }}</option>
              </select>
              <input v-if="wardUnits.length" v-model="unitSearch" type="search" class="ui-input h-10 min-w-[12rem] flex-1" placeholder="Find a unit" />
            </div>
            <ul v-if="wardUnits.length" class="divide-y divide-outline-variant/20 text-sm">
              <li v-for="u in shownUnits" :key="u.code">
                <label class="flex cursor-pointer items-center gap-2 py-1.5">
                  <input type="checkbox" class="h-4 w-4" :checked="target.polling_units.includes(u.code)" @change="toggle(target.polling_units, u.code)" />
                  <span class="w-28 font-mono text-xs text-outline">{{ u.code }}</span>
                  <span class="flex-1">{{ u.name }}</span>
                </label>
              </li>
            </ul>
          </div>

          <div v-else class="flex flex-wrap gap-2">
            <template v-for="name in options[pick === 'senatorial_districts' ? 'senatorial_district' : pick === 'federal_constituencies' ? 'federal_constituency' : 'state_constituency']" :key="name">
              <button type="button" :class="chip(target[pick].includes(name))" :aria-pressed="target[pick].includes(name)" @click="toggle(target[pick], name)">{{ name }}</button>
            </template>
            <p class="w-full text-xs text-outline">Districts come from <NuxtLink to="/admin/geography" class="font-semibold text-primary hover:underline">LGAs, wards &amp; units</NuxtLink>.</p>
          </div>
        </div>

        <div class="mt-4 border-t border-outline-variant/20 pt-3">
          <div class="flex flex-wrap items-center gap-2">
            <span :class="capsLabel">Chosen</span>
            <span v-if="!chips.length" class="text-sm text-outline">No area yet.</span>
            <span v-for="c in chips" :key="c.label" class="inline-flex items-center gap-1 rounded-full bg-deep-navy py-1 pl-3 pr-1 text-xs font-semibold text-pure-white">
              {{ c.label }}
              <button type="button" class="rounded-full p-0.5 hover:bg-pure-white/20" :aria-label="`Remove ${c.label}`" @click="c.remove()"><span class="material-symbols-outlined text-[14px]">close</span></button>
            </span>
            <button v-if="chips.length" type="button" class="text-xs font-semibold text-primary hover:underline" @click="clearAll">Clear</button>
          </div>
        </div>
        </template>
      </section>

      <section :class="card">
        <h2 class="font-button-text text-lg font-bold text-primary">3. Message</h2>
        <textarea v-model="body" rows="4" maxlength="640" class="ui-input mt-3 w-full py-2" placeholder="e.g. Hello {First_Name}, polls open 8:30am on Saturday at {Polling_Unit}. Bring your PVC." />
        <div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-outline">
          <span>Insert:</span>
          <button v-for="p in options.placeholders" :key="p" type="button" class="rounded-lg bg-surface-container px-2 py-1 font-mono text-[11px] text-primary" @click="body += (body && !body.endsWith(' ') ? ' ' : '') + p">{{ p }}</button>
          <span class="ml-auto">{{ body.length }} characters · {{ pages }} page{{ pages > 1 ? "s" : "" }} per person</span>
        </div>
        <p v-if="options.placeholders.some((p) => body.includes(p))" class="mt-1 text-[11px] text-outline">Personal fields make each message different, so large sends take longer.</p>
      </section>

      <section :class="card">
        <h2 class="font-button-text text-lg font-bold text-primary">4. Check and send</h2>
        <div v-if="preview" class="mt-3 grid gap-3 sm:grid-cols-4">
          <div class="rounded-xl bg-surface-container-low p-3">
            <p :class="capsLabel">People chosen</p>
            <p class="mt-1 text-xl font-bold">{{ (preview.voters + preview.contacts + preview.agents).toLocaleString() }}</p>
            <p class="text-[11px] text-outline">
              <template v-if="target.include_voters">{{ preview.voters.toLocaleString() }} voters · </template>
              <template v-if="target.include_contacts">{{ preview.contacts.toLocaleString() }} contacts · </template>
              <template v-for="g in options.agent_groups.filter((x) => target.agent_groups.includes(x.id))" :key="g.id">{{ (preview.agent_groups[g.id] || 0).toLocaleString() }} {{ g.label.toLowerCase() }} · </template>
            </p>
          </div>
          <div class="rounded-xl bg-surface-container-low p-3"><p :class="capsLabel">With a phone</p><p class="mt-1 text-xl font-bold">{{ preview.with_phone.toLocaleString() }}</p></div>
          <div class="rounded-xl bg-surface-container-low p-3"><p :class="capsLabel">Will receive</p><p class="mt-1 text-xl font-bold text-primary">{{ preview.recipients.toLocaleString() }}</p><p class="text-[11px] text-outline">unique numbers</p></div>
          <div class="rounded-xl bg-surface-container-low p-3"><p :class="capsLabel">SMS credits</p><p class="mt-1 text-xl font-bold">{{ preview.credits.toLocaleString() }}</p></div>
        </div>
        <p v-else class="mt-3 text-sm text-outline">{{ previewing ? "Counting…" : "Choose who gets it and where to see the count." }}</p>
        <div class="mt-4 flex flex-wrap items-end gap-2">
          <label class="flex min-w-[12rem] flex-col gap-1"><span :class="capsLabel">Your phone, for a test</span><input v-model="testPhone" type="tel" class="ui-input h-10" placeholder="0803…" /></label>
          <button type="button" class="h-10 rounded-xl bg-surface-container px-4 text-sm font-semibold text-primary disabled:opacity-50" :disabled="busy || !ready || !body.trim()" @click="sendTest">Send me a test</button>
          <button type="button" class="ml-auto h-10 rounded-xl bg-electric-pink px-5 text-sm font-semibold text-pure-white disabled:opacity-50" :disabled="busy || !preview?.recipients || !body.trim()" @click="send">
            {{ preview?.recipients ? `Send to ${preview.recipients.toLocaleString()}` : "Send" }}
          </button>
        </div>
      </section>

      <section :class="card">
        <h2 class="font-button-text text-base font-bold text-primary">Recent SMS</h2>
        <p v-if="!history.length" class="mt-2 text-sm text-outline">None yet.</p>
        <ul v-else class="mt-2 divide-y divide-outline-variant/20">
          <li v-for="b in history" :key="b.id" class="py-3 text-sm">
            <div class="flex flex-wrap items-start gap-3">
              <div class="min-w-0 flex-1">
                <p class="text-on-surface">“{{ b.body }}”</p>
                <p class="mt-0.5 text-xs text-outline">{{ (b.audience || []).join(", ") }} · {{ b.areas.join(", ") }} · {{ fmt(b.created_at) }}{{ b.created_by ? ` · ${b.created_by}` : "" }}{{ b.sender_id ? ` · from ${b.sender_id}` : "" }}</p>
              </div>
              <span class="rounded-full px-2 py-0.5 text-[11px] font-bold" :class="b.status === 'done' ? 'bg-action-green/15 text-action-green' : b.status === 'failed' ? 'bg-error-container/50 text-error' : 'bg-amber-500/15 text-amber-800 dark:text-amber-200'">
                {{ b.status === "sending" ? "Sending…" : b.status === "done" ? "Sent" : "Stopped" }}
              </span>
            </div>
            <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-container">
              <div class="h-full bg-action-green" :style="{ width: `${Math.min(100, Math.round(((b.sent + b.failed) / Math.max(1, b.recipients)) * 100))}%` }" />
            </div>
            <p class="mt-1 text-xs text-outline">{{ b.sent.toLocaleString() }} sent · {{ b.failed.toLocaleString() }} failed · {{ b.recipients.toLocaleString() }} numbers</p>
            <p v-for="e in b.errors" :key="e" class="text-xs text-error">{{ e }}</p>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
