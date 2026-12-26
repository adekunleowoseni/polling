<script setup lang="ts">
/**
 * My Space: support chat groups. Admins create groups for everyone or for LGAs, wards or polling
 * units, choose who can join (voters & members, donors, agents), read the chat, post as the
 * organization and remove messages. People chat in the mobile app's My Space.
 */
import { apiError, type GeoUnit } from "~/composables/useFieldOps";

type Group = {
  id: string;
  name: string;
  description: string;
  scope: "all" | "lga" | "ward" | "polling_unit";
  area_label: string;
  audiences: string[];
  last_message: string | null;
  last_sender: string | null;
  last_message_at: string | null;
  message_count: number;
  archived: boolean;
  read_only: boolean;
  people: number;
  created_at: string | null;
};
type Message = {
  id: string;
  body: string;
  sender_kind: string;
  sender_name: string;
  sender_role: string;
  sender_lga: string | null;
  sender_ward: string | null;
  sender_pu: string | null;
  mine: boolean;
  deleted: boolean;
  reply_to: { id: string; sender_name: string; body: string } | null;
  created_at: string | null;
};

const emit = defineEmits<{ (e: "error", msg: string): void; (e: "message", msg: string): void }>();
const { apiBase, authHeaders } = useAdminAuth();
const ops = useFieldOps();

const AUDIENCES = [
  { id: "members", label: "Voters & members" },
  { id: "donors", label: "Donors" },
  { id: "agents", label: "Agents" },
];
const SCOPES = [
  { id: "all", label: "Everyone" },
  { id: "lga", label: "LGAs" },
  { id: "ward", label: "Wards" },
  { id: "polling_unit", label: "Polling units" },
] as const;

const groups = ref<Group[]>([]);
const loading = ref(true);
const selected = ref<Group | null>(null);
const messages = ref<Message[]>([]);
const draft = ref("");
const replyTo = ref<Message | null>(null);
const sending = ref(false);
const lgas = ref<{ name: string; wards: string[] }[]>([]);

async function call<T>(path: string, opts: Record<string, unknown> = {}) {
  return $fetch<T>(`${apiBase}${path}`, { headers: authHeaders(), ...opts });
}

async function loadGroups() {
  try {
    groups.value = await call<Group[]>("/admin/my-space/groups");
    if (selected.value) selected.value = groups.value.find((g) => g.id === selected.value?.id) ?? null;
  } catch (e) {
    emit("error", apiError(e, "Could not load My Space groups."));
  } finally {
    loading.value = false;
  }
}

// ---- create ----
const showCreate = ref(false);
const form = reactive({
  name: "",
  description: "",
  scope: "all" as Group["scope"],
  lgas: [] as string[],
  wards: [] as string[],
  polling_unit_codes: [] as string[],
  audiences: ["members"] as string[],
  read_only: false,
});
const wardLga = ref("");
const unitLga = ref("");
const unitWard = ref("");
const wardUnits = ref<GeoUnit[]>([]);
const creating = ref(false);

function toggle(list: string[], v: string) {
  const i = list.indexOf(v);
  if (i === -1) list.push(v);
  else list.splice(i, 1);
}
watch([unitLga, unitWard], async () => {
  wardUnits.value = [];
  if (!unitLga.value || !unitWard.value) return;
  try {
    wardUnits.value = (await ops.wardUnits(unitLga.value, unitWard.value)).units;
  } catch (e) {
    emit("error", apiError(e, "Could not load the polling units."));
  }
});
watch(unitLga, () => (unitWard.value = ""));

async function createGroup() {
  creating.value = true;
  try {
    const g = await call<Group>("/admin/my-space/groups", { method: "POST", body: { ...form } });
    emit("message", `Group "${g.name}" created. ${g.people.toLocaleString()} people can see it in the app.`);
    Object.assign(form, { name: "", description: "", scope: "all", lgas: [], wards: [], polling_unit_codes: [], audiences: ["members"], read_only: false });
    showCreate.value = false;
    await loadGroups();
    void openGroup(g.id);
  } catch (e) {
    emit("error", apiError(e, "Could not create the group."));
  } finally {
    creating.value = false;
  }
}

// ---- chat ----
let poll: ReturnType<typeof setInterval> | null = null;
const listEl = ref<HTMLElement | null>(null);

function scrollToEnd() {
  nextTick(() => {
    if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight;
  });
}

async function openGroup(id: string) {
  selected.value = groups.value.find((g) => g.id === id) ?? null;
  messages.value = [];
  replyTo.value = null;
  if (!selected.value) return;
  try {
    messages.value = await call<Message[]>(`/admin/my-space/groups/${id}/messages`);
    scrollToEnd();
  } catch (e) {
    emit("error", apiError(e, "Could not load the messages."));
  }
  if (poll) clearInterval(poll);
  poll = setInterval(() => void pollNew(), 4000);
}

async function pollNew() {
  if (!selected.value) return;
  const last = messages.value[messages.value.length - 1];
  try {
    const fresh = await call<Message[]>(`/admin/my-space/groups/${selected.value.id}/messages`, { query: last ? { after: last.id } : {} });
    if (fresh.length) {
      const atEnd = listEl.value ? listEl.value.scrollHeight - listEl.value.scrollTop - listEl.value.clientHeight < 80 : true;
      messages.value = [...messages.value, ...fresh.filter((m) => !messages.value.some((x) => x.id === m.id))];
      if (atEnd) scrollToEnd();
    }
  } catch {
    // keep polling quietly
  }
}
onBeforeUnmount(() => {
  if (poll) clearInterval(poll);
});

async function send() {
  const text = draft.value.trim();
  if (!text || !selected.value) return;
  sending.value = true;
  try {
    const m = await call<Message>(`/admin/my-space/groups/${selected.value.id}/messages`, {
      method: "POST",
      body: { body: text, reply_to_id: replyTo.value?.id ?? null },
    });
    messages.value = [...messages.value, m];
    draft.value = "";
    replyTo.value = null;
    scrollToEnd();
  } catch (e) {
    emit("error", apiError(e, "Could not send."));
  } finally {
    sending.value = false;
  }
}

async function removeMessage(m: Message) {
  if (!confirm(`Remove this message from ${m.sender_name}? Everyone sees "Message removed by an admin."`)) return;
  try {
    const updated = await call<Message>(`/admin/my-space/messages/${m.id}`, { method: "DELETE" });
    messages.value = messages.value.map((x) => (x.id === m.id ? updated : x));
  } catch (e) {
    emit("error", apiError(e, "Could not remove the message."));
  }
}

async function setArchived(g: Group, archived: boolean) {
  try {
    await call(`/admin/my-space/groups/${g.id}`, { method: "PATCH", body: { archived } });
    emit("message", archived ? `"${g.name}" archived: people no longer see it.` : `"${g.name}" is open again.`);
    await loadGroups();
  } catch (e) {
    emit("error", apiError(e, "Could not update the group."));
  }
}
async function setReadOnly(g: Group, read_only: boolean) {
  try {
    await call(`/admin/my-space/groups/${g.id}`, { method: "PATCH", body: { read_only } });
    await loadGroups();
  } catch (e) {
    emit("error", apiError(e, "Could not update the group."));
  }
}
async function deleteGroup(g: Group) {
  if (!confirm(`Delete "${g.name}" and all ${g.message_count.toLocaleString()} message(s)? This can't be undone.`)) return;
  try {
    await call(`/admin/my-space/groups/${g.id}`, { method: "DELETE" });
    if (selected.value?.id === g.id) {
      selected.value = null;
      if (poll) clearInterval(poll);
    }
    await loadGroups();
  } catch (e) {
    emit("error", apiError(e, "Could not delete the group."));
  }
}

// ---- looks ----
const PALETTE = ["#E17076", "#7BC862", "#E5CA77", "#65AADD", "#A695E7", "#EE7AAE", "#6EC9CB", "#FAA774"];
function colorFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
function initials(name: string) {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "") + (w[1]?.[0] ?? "")).toUpperCase() || "?";
}
function time(iso: string | null) {
  return iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
}
function dayLabel(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "long", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}
const withDays = computed(() => {
  const out: ({ kind: "day"; label: string; key: string } | { kind: "msg"; m: Message; key: string })[] = [];
  let last = "";
  for (const m of messages.value) {
    const label = dayLabel(m.created_at);
    if (label !== last) {
      out.push({ kind: "day", label, key: `d-${m.id}` });
      last = label;
    }
    out.push({ kind: "msg", m, key: m.id });
  }
  return out;
});
function placeOf(m: Message) {
  return [m.sender_pu, m.sender_ward, m.sender_lga].filter(Boolean).join(" · ");
}

onMounted(async () => {
  await loadGroups();
  try {
    lgas.value = (await call<{ lgas: { name: string; wards: string[] }[] }>("/admin/sms/area/options")).lgas;
  } catch {
    lgas.value = [];
  }
});
</script>

<template>
  <div class="flex w-full flex-col gap-5 pb-10">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p class="font-label-caps text-[11px] uppercase tracking-wider text-outline">Members &amp; Donors</p>
        <h1 class="mt-1 font-headline-md text-2xl font-bold tracking-tight text-primary">My Space</h1>
        <p class="mt-1 max-w-2xl text-sm text-on-surface-variant">
          Support chat groups in the mobile app. Create a group for everyone or for LGAs, wards or polling units; people who belong
          there see it in My Space and chat with each other. You post as the organization and can remove messages.
        </p>
      </div>
      <button type="button" class="inline-flex items-center gap-2 rounded-xl bg-electric-pink px-4 py-2.5 text-sm font-semibold text-pure-white" @click="showCreate = !showCreate">
        <span class="material-symbols-outlined text-[18px]">{{ showCreate ? "close" : "add" }}</span>
        {{ showCreate ? "Close" : "New group" }}
      </button>
    </div>

    <!-- Create -->
    <form v-if="showCreate" class="flex flex-col gap-4 rounded-2xl bg-surface-container-lowest p-5 shadow-sm" @submit.prevent="createGroup">
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="text-sm">
          <span class="mb-1 block font-semibold">Group name</span>
          <input v-model="form.name" type="text" required minlength="2" maxlength="80" class="w-full rounded-xl border border-outline-variant px-3 py-2" placeholder="e.g. Ifo LGA Support" />
        </label>
        <label class="text-sm">
          <span class="mb-1 block font-semibold">Description <span class="font-normal text-outline">(optional)</span></span>
          <input v-model="form.description" type="text" maxlength="500" class="w-full rounded-xl border border-outline-variant px-3 py-2" placeholder="What the group is for" />
        </label>
      </div>
      <fieldset>
        <legend class="text-sm font-semibold">Who can join</legend>
        <div class="mt-1.5 flex flex-wrap gap-4">
          <label v-for="a in AUDIENCES" :key="a.id" class="flex items-center gap-2 text-sm">
            <input type="checkbox" class="h-4 w-4" :checked="form.audiences.includes(a.id)" @change="toggle(form.audiences, a.id)" />
            {{ a.label }}
          </label>
        </div>
      </fieldset>
      <fieldset>
        <legend class="text-sm font-semibold">Where</legend>
        <div class="mt-1.5 flex flex-wrap gap-2" role="radiogroup">
          <button v-for="s in SCOPES" :key="s.id" type="button" role="radio" :aria-checked="form.scope === s.id" class="rounded-xl px-3 py-1.5 text-sm font-semibold" :class="form.scope === s.id ? 'bg-deep-navy text-pure-white' : 'bg-surface-container text-on-surface'" @click="form.scope = s.id">
            {{ s.label }}
          </button>
        </div>
        <div class="mt-3 max-h-64 overflow-y-auto">
          <div v-if="form.scope === 'lga'" class="flex flex-wrap gap-2">
            <button v-for="l in lgas" :key="l.name" type="button" class="rounded-full border px-3 py-1 text-xs font-semibold" :class="form.lgas.includes(l.name) ? 'border-deep-navy bg-deep-navy text-pure-white' : 'border-outline-variant'" :aria-pressed="form.lgas.includes(l.name)" @click="toggle(form.lgas, l.name)">{{ l.name }}</button>
          </div>
          <div v-else-if="form.scope === 'ward'" class="flex flex-col gap-2">
            <select v-model="wardLga" class="ui-input h-10 w-auto" aria-label="LGA">
              <option value="">Choose an LGA…</option>
              <option v-for="l in lgas" :key="l.name" :value="l.name">{{ l.name }}</option>
            </select>
            <div v-if="wardLga" class="flex flex-wrap gap-2">
              <button v-for="w in lgas.find((l) => l.name === wardLga)?.wards || []" :key="w" type="button" class="rounded-full border px-3 py-1 text-xs font-semibold" :class="form.wards.includes(`${wardLga}||${w}`) ? 'border-deep-navy bg-deep-navy text-pure-white' : 'border-outline-variant'" :aria-pressed="form.wards.includes(`${wardLga}||${w}`)" @click="toggle(form.wards, `${wardLga}||${w}`)">{{ w }}</button>
            </div>
            <p class="text-xs text-outline">{{ form.wards.length }} ward(s) chosen</p>
          </div>
          <div v-else-if="form.scope === 'polling_unit'" class="flex flex-col gap-2">
            <div class="flex flex-wrap gap-2">
              <select v-model="unitLga" class="ui-input h-10 w-auto" aria-label="LGA">
                <option value="">Choose an LGA…</option>
                <option v-for="l in lgas" :key="l.name" :value="l.name">{{ l.name }}</option>
              </select>
              <select v-model="unitWard" class="ui-input h-10 w-auto" aria-label="Ward" :disabled="!unitLga">
                <option value="">Choose a ward…</option>
                <option v-for="w in lgas.find((l) => l.name === unitLga)?.wards || []" :key="w" :value="w">{{ w }}</option>
              </select>
            </div>
            <label v-for="u in wardUnits" :key="u.code" class="flex items-center gap-2 text-sm">
              <input type="checkbox" class="h-4 w-4" :checked="form.polling_unit_codes.includes(u.code)" @change="toggle(form.polling_unit_codes, u.code)" />
              <span class="w-28 font-mono text-xs text-outline">{{ u.code }}</span>{{ u.name }}
            </label>
            <p class="text-xs text-outline">{{ form.polling_unit_codes.length }} polling unit(s) chosen</p>
          </div>
        </div>
      </fieldset>
      <label class="flex items-center gap-2 text-sm">
        <input v-model="form.read_only" type="checkbox" class="h-4 w-4" />
        Announcements only (only the organization can post)
      </label>
      <div class="flex justify-end">
        <button type="submit" class="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:opacity-50" :disabled="creating">
          {{ creating ? "Creating…" : "Create group" }}
        </button>
      </div>
    </form>

    <div class="grid min-h-[34rem] gap-4 lg:grid-cols-[22rem_1fr]">
      <!-- Group list -->
      <aside class="overflow-hidden rounded-2xl bg-surface-container-lowest shadow-sm">
        <p v-if="loading" class="p-4 text-sm text-outline">Loading…</p>
        <p v-else-if="!groups.length" class="p-4 text-sm text-outline">No groups yet. Create one to open My Space in the app.</p>
        <ul v-else class="max-h-[40rem] divide-y divide-outline-variant/30 overflow-y-auto">
          <li v-for="g in groups" :key="g.id">
            <button type="button" class="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-surface-container-low" :class="selected?.id === g.id ? 'bg-electric-pink/10' : ''" @click="openGroup(g.id)">
              <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" :style="{ background: colorFor(g.name) }">{{ initials(g.name) }}</span>
              <span class="min-w-0 flex-1">
                <span class="flex items-baseline justify-between gap-2">
                  <span class="truncate font-semibold text-on-surface">{{ g.name }}</span>
                  <span class="shrink-0 text-[11px] text-outline">{{ time(g.last_message_at) }}</span>
                </span>
                <span class="block truncate text-xs text-outline">
                  <template v-if="g.last_message">{{ g.last_sender }}: {{ g.last_message }}</template>
                  <template v-else>{{ g.area_label }} · no messages yet</template>
                </span>
                <span class="mt-0.5 block text-[11px] text-outline">
                  {{ g.area_label }} · {{ g.people.toLocaleString() }} people
                  <template v-if="g.archived"> · <span class="font-semibold text-amber-700">Archived</span></template>
                  <template v-if="g.read_only"> · Announcements</template>
                </span>
              </span>
            </button>
          </li>
        </ul>
      </aside>

      <!-- Chat -->
      <section class="flex min-h-[34rem] flex-col overflow-hidden rounded-2xl shadow-sm" style="background: #f3eef1">
        <template v-if="selected">
          <header class="flex flex-wrap items-center gap-3 bg-white px-4 py-2.5">
            <span class="flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold text-white" :style="{ background: colorFor(selected.name) }">{{ initials(selected.name) }}</span>
            <div class="min-w-0 flex-1">
              <p class="truncate font-semibold text-on-surface">{{ selected.name }}</p>
              <p class="truncate text-xs text-outline">
                {{ selected.people.toLocaleString() }} people · {{ selected.area_label }} ·
                {{ AUDIENCES.filter((a) => selected!.audiences.includes(a.id)).map((a) => a.label).join(", ") }}
              </p>
            </div>
            <div class="flex flex-wrap gap-1.5 text-xs font-semibold">
              <button type="button" class="rounded-lg border border-outline-variant px-2.5 py-1.5" @click="setReadOnly(selected, !selected.read_only)">{{ selected.read_only ? "Let everyone post" : "Announcements only" }}</button>
              <button type="button" class="rounded-lg border border-outline-variant px-2.5 py-1.5" @click="setArchived(selected, !selected.archived)">{{ selected.archived ? "Reopen" : "Archive" }}</button>
              <button type="button" class="rounded-lg border border-outline-variant px-2.5 py-1.5 text-error" @click="deleteGroup(selected)">Delete</button>
            </div>
          </header>

          <div ref="listEl" class="flex-1 overflow-y-auto px-4 py-3" style="max-height: 32rem" aria-live="polite">
            <p v-if="!messages.length" class="mx-auto mt-10 w-fit rounded-full bg-deep-navy/45 px-3 py-1 text-xs text-white">No messages yet. Say hello.</p>
            <template v-for="item in withDays" :key="item.key">
              <p v-if="item.kind === 'day'" class="mx-auto my-2 w-fit rounded-full bg-deep-navy/45 px-3 py-0.5 text-xs font-semibold text-white">{{ item.label }}</p>
              <div v-else class="group my-1 flex" :class="item.m.mine ? 'justify-end' : 'justify-start'">
                <div class="relative max-w-[75%] rounded-2xl px-3 py-1.5 shadow-sm" :class="item.m.mine ? 'rounded-br-md bg-[#FFE4EC]' : 'rounded-bl-md bg-white'">
                  <p v-if="!item.m.mine" class="text-[13px] font-semibold" :style="{ color: colorFor(item.m.sender_name) }">
                    {{ item.m.sender_name }} <span class="font-normal text-outline">· {{ item.m.sender_role }}</span>
                  </p>
                  <div v-if="item.m.reply_to" class="my-1 border-l-2 border-electric-pink pl-2 text-xs">
                    <p class="font-semibold text-electric-pink">{{ item.m.reply_to.sender_name }}</p>
                    <p class="truncate text-outline">{{ item.m.reply_to.body }}</p>
                  </div>
                  <p class="whitespace-pre-wrap break-words text-sm" :class="item.m.deleted ? 'italic text-outline' : 'text-on-surface'">{{ item.m.body }}</p>
                  <p class="mt-0.5 flex items-center justify-end gap-1 text-[11px]" :class="item.m.mine ? 'text-[#D62F6B]' : 'text-outline'">
                    <span v-if="!item.m.mine && placeOf(item.m)" class="mr-auto truncate pr-2">{{ placeOf(item.m) }}</span>
                    {{ time(item.m.created_at) }}
                    <span v-if="item.m.mine" class="material-symbols-outlined text-[14px]">done_all</span>
                  </p>
                  <div v-if="!item.m.deleted" class="absolute -top-3 hidden gap-1 group-hover:flex" :class="item.m.mine ? 'left-0' : 'right-0'">
                    <button type="button" class="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold shadow" @click="replyTo = item.m">Reply</button>
                    <button type="button" class="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-error shadow" @click="removeMessage(item.m)">Remove</button>
                  </div>
                </div>
              </div>
            </template>
          </div>

          <form class="flex flex-col gap-1 bg-white px-3 py-2" @submit.prevent="send">
            <div v-if="replyTo" class="flex items-center gap-2 border-l-2 border-electric-pink pl-2 text-xs">
              <div class="min-w-0 flex-1">
                <p class="font-semibold text-electric-pink">Reply to {{ replyTo.sender_name }}</p>
                <p class="truncate text-outline">{{ replyTo.body }}</p>
              </div>
              <button type="button" class="material-symbols-outlined text-[18px] text-outline" aria-label="Cancel reply" @click="replyTo = null">close</button>
            </div>
            <div class="flex items-end gap-2">
              <textarea v-model="draft" rows="1" maxlength="2000" class="max-h-32 min-h-[2.5rem] flex-1 resize-none rounded-2xl bg-surface-container-low px-4 py-2 text-sm outline-none" :placeholder="`Message as the organization`" aria-label="Message" @keydown.enter.exact.prevent="send" />
              <button type="submit" class="flex h-10 w-10 items-center justify-center rounded-full bg-electric-pink text-white disabled:opacity-40" :disabled="sending || !draft.trim()" aria-label="Send">
                <span class="material-symbols-outlined text-[20px]">send</span>
              </button>
            </div>
          </form>
        </template>
        <div v-else class="m-auto rounded-full bg-deep-navy/45 px-4 py-1.5 text-sm text-white">Choose a group to see the chat</div>
      </section>
    </div>
  </div>
</template>
