<script setup lang="ts">
type OrgMember = {
  id: string;
  name: string;
  email: string;
  role: string;
  member_kind?: string;
  lga?: string | null;
  ward?: string | null;
  disabled: boolean;
  created_at: string;
  login_email_sent?: boolean | null;
  login_email_error?: string | null;
  generated_password?: string | null;
};

type Organization = {
  id: string;
  legal_name: string;
  name: string;
  slug: string;
  status: string;
  archetype?: string;
  admin_count: number;
};

type MemberRole =
  | "org_admin"
  | "org_operator"
  | "director_general"
  | "campaign_manager"
  | "lga_supervisor"
  | "ward_supervisor"
  | "supervisor"
  | "polling_unit_agent"
  | "field_agent";

const FIELD_ROLES: MemberRole[] = ["lga_supervisor", "ward_supervisor", "supervisor", "polling_unit_agent", "field_agent"];

const emit = defineEmits<{ (e: "error", msg: string): void; (e: "message", msg: string): void }>();

const { authHeaders, apiBase, admin, isOrgManager, refreshMe } = useAdminAuth();

// ---- organization name (owners/admins can change it) ----
const renaming = ref(false);
const renameForm = reactive({ name: "", legal_name: "" });
const renameSaving = ref(false);
const renameError = ref("");

function startRename() {
  renameForm.name = org.value?.name || org.value?.legal_name || "";
  renameForm.legal_name = org.value?.legal_name || "";
  renameError.value = "";
  renaming.value = true;
}

// ---- organization logo (shown on everyone's dashboard in the mobile app) ----
const logoUrl = ref<string | null>(null);
const logoBusy = ref(false);
const logoError = ref("");
const logoInput = ref<HTMLInputElement | null>(null);

async function loadBranding() {
  try {
    const b = await $fetch<{ logo_url: string | null }>(`${apiBase}/admin/organizations/me/branding`, { headers: authHeaders() });
    logoUrl.value = b.logo_url;
  } catch {
    logoUrl.value = null;
  }
}

async function onLogoPicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    logoError.value = "The logo must be under 2 MB.";
    return;
  }
  logoBusy.value = true;
  logoError.value = "";
  try {
    const form = new FormData();
    form.append("file", file);
    const b = await $fetch<{ logo_url: string | null }>(`${apiBase}/admin/organizations/me/logo`, { method: "POST", headers: authHeaders(), body: form });
    logoUrl.value = b.logo_url;
    emit("message", "Logo saved. It shows on everyone's dashboard in the app.");
  } catch (err) {
    const d = (err as { data?: { detail?: unknown } })?.data?.detail;
    logoError.value = typeof d === "string" ? d : "Could not upload the logo.";
  } finally {
    logoBusy.value = false;
  }
}

async function removeLogo() {
  if (!confirm("Remove the organization's logo?")) return;
  logoBusy.value = true;
  logoError.value = "";
  try {
    await $fetch(`${apiBase}/admin/organizations/me/logo`, { method: "DELETE", headers: authHeaders() });
    logoUrl.value = null;
  } catch {
    logoError.value = "Could not remove the logo.";
  } finally {
    logoBusy.value = false;
  }
}

async function saveRename() {
  const name = renameForm.name.trim();
  if (name.length < 2) {
    renameError.value = "Enter the organization's name.";
    return;
  }
  renameSaving.value = true;
  renameError.value = "";
  try {
    org.value = await $fetch<Organization>(`${apiBase}/admin/organizations/me`, {
      method: "PATCH",
      headers: authHeaders(),
      body: { name, legal_name: renameForm.legal_name.trim() || null },
    });
    renaming.value = false;
    emit("message", `Organization renamed to ${org.value.name}.`);
    await refreshMe(); // the sidebar shows the new name
  } catch (e) {
    const d = (e as { data?: { detail?: unknown } })?.data?.detail;
    renameError.value = typeof d === "string" ? d : "Could not rename the organization.";
  } finally {
    renameSaving.value = false;
  }
}
const { lgas, wards, loadingWards, loadLgas, loadWards } = useOgunGeo();

const loading = ref(true);
const saving = ref(false);
const org = ref<Organization | null>(null);
const members = ref<OrgMember[]>([]);
const showForm = ref(false);
const editingId = ref<string | null>(null);
// Shown once after a create/edit when the server generated a password that wasn't emailed.
const credentialNote = ref<{ name: string; email: string; password: string; reason: string } | null>(null);
const form = reactive({
  name: "",
  email: "",
  phone: "",
  password: "",
  role: "org_admin" as MemberRole,
  lga: "",
  ward: "",
  sendLoginEmail: true,
});
const editForm = reactive({
  name: "",
  email: "",
  password: "",
  role: "org_admin" as MemberRole,
  lga: "",
  ward: "",
  sendLoginEmail: false,
});

const isPoliticalOrg = computed(() => {
  const a = (org.value?.archetype || "").toLowerCase();
  return a === "political" || a === "campaign";
});

/** Roles offered in the pickers. Political organizations get the field structure; the old
 *  "Field agent" is offered as "Polling Unit Agent" there. */
const roleOptions = computed(() => {
  const hq = [
    { value: "org_admin", label: "Admin (full org HQ)" },
    ...(isPoliticalOrg.value
      ? [
          { value: "director_general", label: "Director-General (full admin)" },
          { value: "campaign_manager", label: "Campaign Manager (full admin)" },
        ]
      : []),
    { value: "org_operator", label: "Operator (limited)" },
  ];
  const field = isPoliticalOrg.value
    ? [
        { value: "lga_supervisor", label: "LGA Coordinator (mobile)" },
        { value: "ward_supervisor", label: "Ward Coordinator (mobile)" },
        { value: "supervisor", label: "Supervisor (mobile)" },
        { value: "polling_unit_agent", label: "Polling Unit Agent (mobile)" },
      ]
    : [];
  return { hq, field };
});

const editingMember = computed(() => members.value.find((m) => m.id === editingId.value) || null);
const editingIsAgent = computed(() => (editingMember.value?.member_kind || "admin") === "agent");
const createNeedsTurf = computed(() => FIELD_ROLES.includes(form.role));
const editNeedsTurf = computed(() => FIELD_ROLES.includes(editForm.role));
const createNeedsWard = computed(() => createNeedsTurf.value && form.role !== "lga_supervisor");
const editNeedsWard = computed(() => editNeedsTurf.value && editForm.role !== "lga_supervisor");
/** Editing moves the person between the dashboard and the mobile app. */
const editChangesKind = computed(
  () => !!editingMember.value && editingIsAgent.value !== FIELD_ROLES.includes(editForm.role),
);

function roleDisplay(role: string) {
  if (role === "org_owner") return "Owner";
  if (role === "director_general") return "Director-General";
  if (role === "campaign_manager") return "Campaign Manager";
  if (role === "senatorial_collation_officer") return "Senatorial Collation Officer";
  if (role === "lga_supervisor") return "LGA Coordinator";
  if (role === "ward_supervisor") return "Ward Coordinator";
  if (role === "supervisor") return "Supervisor";
  if (role === "polling_unit_agent") return "Polling Unit Agent";
  if (role === "field_agent") return isPoliticalOrg.value ? "Polling Unit Agent (old field agent)" : "Field Agent";
  if (role === "org_admin") return "Admin";
  if (role === "org_operator") return "Operator";
  if (role === "state_admin") return "State Admin";
  return role;
}

function isFieldRole(role: string) {
  return FIELD_ROLES.includes(role as MemberRole);
}

function errorDetail(e: unknown, fallback: string) {
  const detail = (e as { data?: { detail?: unknown } })?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
  return fallback;
}

function resetCreateForm() {
  form.name = "";
  form.email = "";
  form.phone = "";
  form.password = "";
  form.role = "org_admin";
  form.lga = "";
  form.ward = "";
  form.sendLoginEmail = true;
}

async function onCreateLgaChange() {
  form.ward = "";
  await loadWards(form.lga);
}

async function onEditLgaChange() {
  editForm.ward = "";
  await loadWards(editForm.lga);
}

function openEdit(m: OrgMember) {
  if (m.role === "org_owner") {
    emit("error", "Cannot edit the organization owner this way.");
    return;
  }
  showForm.value = false;
  credentialNote.value = null;
  editingId.value = m.id;
  editForm.name = m.name;
  editForm.email = m.email;
  editForm.password = "";
  editForm.lga = m.lga || "";
  editForm.ward = m.ward || "";
  editForm.role = m.role as MemberRole;
  editForm.sendLoginEmail = false;
  if (editForm.lga) void loadWards(editForm.lga);
}

function cancelEdit() {
  editingId.value = null;
  editForm.name = "";
  editForm.email = "";
  editForm.password = "";
  editForm.role = "org_admin";
  editForm.lga = "";
  editForm.ward = "";
  editForm.sendLoginEmail = false;
}

async function refresh() {
  loading.value = true;
  try {
    org.value = await $fetch<Organization>(`${apiBase}/admin/organizations/me`, {
      headers: authHeaders(),
    });
    members.value = await $fetch<OrgMember[]>(`${apiBase}/admin/organizations/me/users`, {
      headers: authHeaders(),
    });
    void loadBranding();
  } catch {
    org.value = null;
    members.value = [];
    emit("error", "Could not load organization users. This tab is for tenant org admins.");
  } finally {
    loading.value = false;
  }
}

/** What to tell the admin about the login details after a save. */
function reportLogin(out: OrgMember, wanted: boolean, done: string) {
  if (out.generated_password) {
    credentialNote.value = {
      name: out.name,
      email: out.email,
      password: out.generated_password,
      reason: wanted
        ? `The email could not be sent${out.login_email_error ? ` — ${out.login_email_error}` : ""}.`
        : "No email was sent.",
    };
  }
  if (wanted && out.login_email_sent) emit("message", `${done} Login details were emailed to ${out.email}.`);
  else if (wanted && !out.login_email_sent && !out.generated_password)
    emit("error", `${done} The login email failed: ${out.login_email_error || "unknown error"}. Share the password you set yourself.`);
  else emit("message", done);
}

async function createUser() {
  if (!form.name.trim() || !form.email.trim()) {
    emit("error", "Name and email are required.");
    return;
  }
  if (form.password && form.password.length < 8) {
    emit("error", "Password must be at least 8 characters, or leave it blank to generate one.");
    return;
  }
  if (createNeedsTurf.value) {
    if (!form.lga) {
      emit("error", "Select an LGA for this field role.");
      return;
    }
    if (createNeedsWard.value && !form.ward) {
      emit("error", "Select a ward for this role.");
      return;
    }
  }
  saving.value = true;
  credentialNote.value = null;
  try {
    const body: Record<string, string | boolean> = {
      name: form.name.trim(),
      email: form.email.trim(),
      role: form.role,
      send_login_email: form.sendLoginEmail,
    };
    if (form.password) body.password = form.password;
    if (form.phone.trim()) body.phone = form.phone.trim();
    if (createNeedsTurf.value) {
      body.lga = form.lga;
      if (createNeedsWard.value && form.ward) body.ward = form.ward;
    }
    const out = await $fetch<OrgMember>(`${apiBase}/admin/organizations/me/users`, {
      method: "POST",
      headers: authHeaders(),
      body,
    });
    const wasField = createNeedsTurf.value;
    showForm.value = false;
    resetCreateForm();
    await refresh();
    reportLogin(
      out,
      body.send_login_email as boolean,
      wasField ? `${roleDisplay(out.role)} added — they sign in on the mobile app.` : "Organization user added.",
    );
  } catch (e: unknown) {
    emit("error", errorDetail(e, "Failed to create user."));
  } finally {
    saving.value = false;
  }
}

async function saveEdit() {
  if (!editingId.value) return;
  if (!editForm.name.trim() || !editForm.email.trim()) {
    emit("error", "Name and email are required.");
    return;
  }
  if (editForm.password && editForm.password.length < 8) {
    emit("error", "New password must be at least 8 characters.");
    return;
  }
  if (editNeedsTurf.value) {
    if (!editForm.lga) {
      emit("error", "Select an LGA for this field role.");
      return;
    }
    if (editNeedsWard.value && !editForm.ward) {
      emit("error", "Select a ward for this role.");
      return;
    }
  }
  if (
    editChangesKind.value &&
    !confirm(
      editingIsAgent.value
        ? `${editForm.name} will move from the mobile app to the dashboard. Their mobile login stops working. Continue?`
        : `${editForm.name} will move from the dashboard to the mobile app. Their dashboard login stops working. Continue?`,
    )
  ) {
    return;
  }
  saving.value = true;
  credentialNote.value = null;
  try {
    const body: Record<string, string | boolean> = {
      name: editForm.name.trim(),
      email: editForm.email.trim(),
      role: editForm.role,
      send_login_email: editForm.sendLoginEmail,
    };
    if (editForm.password.trim()) body.password = editForm.password.trim();
    if (editNeedsTurf.value) {
      body.lga = editForm.lga;
      if (editNeedsWard.value) body.ward = editForm.ward;
    }
    const out = await $fetch<OrgMember>(`${apiBase}/admin/organizations/me/users/${editingId.value}`, {
      method: "PATCH",
      headers: authHeaders(),
      body,
    });
    cancelEdit();
    await refresh();
    reportLogin(out, body.send_login_email as boolean, "User details and role updated.");
  } catch (e: unknown) {
    emit("error", errorDetail(e, "Failed to update user."));
  } finally {
    saving.value = false;
  }
}

async function toggleDisabled(m: OrgMember) {
  if (m.role === "org_owner") {
    emit("error", "Cannot disable the organization owner.");
    return;
  }
  saving.value = true;
  try {
    await $fetch(`${apiBase}/admin/organizations/me/users/${m.id}`, {
      method: "PATCH",
      headers: authHeaders(),
      body: { disabled: !m.disabled },
    });
    await refresh();
    emit("message", m.disabled ? "User enabled." : "User disabled.");
  } catch (e: unknown) {
    emit("error", errorDetail(e, "Failed to update user."));
  } finally {
    saving.value = false;
  }
}

async function copyCredentials() {
  if (!credentialNote.value) return;
  const c = credentialNote.value;
  try {
    await navigator.clipboard.writeText(`Email: ${c.email}\nPassword: ${c.password}`);
    emit("message", "Login details copied.");
  } catch {
    emit("error", "Could not copy — select the text instead.");
  }
}

onMounted(async () => {
  await loadLgas();
  await refresh();
});
</script>

<template>
  <div class="flex w-full flex-col gap-6 pb-10">
    <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p class="font-label-caps text-on-surface-variant">{{ org?.slug || admin?.org_name || "TENANT" }}</p>
        <h1 class="mt-1 font-headline-md text-2xl font-bold text-primary">Org Users &amp; Roles</h1>
        <p class="mt-1 text-sm text-on-surface-variant">
          Create and edit users for {{ org?.name || org?.legal_name || "your organization" }}.
          <template v-if="isPoliticalOrg">
            HQ: Director-General &amp; Campaign Manager (full admin). Field: LGA Coordinator, Ward Coordinator,
            Supervisor &amp; Polling Unit Agent (mobile app). Any role can be changed to any other.
          </template>
          <template v-else>
            Admins manage roles; operators get a limited HQ surface.
          </template>
        </p>
      </div>
      <button
        type="button"
        class="inline-flex h-11 items-center gap-2 rounded-xl bg-electric-pink px-4 font-button-text text-sm font-semibold text-pure-white shadow-sm"
        @click="
          showForm = !showForm;
          if (showForm) cancelEdit();
        "
      >
        <span class="material-symbols-outlined text-[18px]">person_add</span>
        Add user
      </button>
    </div>

    <div v-if="org" class="rounded-2xl bg-surface-container-lowest p-5 shadow-sm">
      <div v-if="!renaming" class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-4">
          <div class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-outline-variant bg-off-white">
            <img v-if="logoUrl" :src="`${apiBase}${logoUrl}`" :alt="`${org.name || org.legal_name} logo`" class="h-full w-full object-contain" />
            <span v-else class="material-symbols-outlined text-[28px] text-outline" aria-hidden="true">apartment</span>
          </div>
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-wide text-outline">Organization name</p>
          <p class="mt-1 truncate text-lg font-bold text-primary">{{ org.name || org.legal_name }}</p>
          <p v-if="org.legal_name && org.legal_name !== org.name" class="text-xs text-on-surface-variant">Legal name: {{ org.legal_name }}</p>
          <p class="text-xs text-outline">The name and logo show on everyone's dashboard in the mobile app.</p>
          <p v-if="logoError" class="text-xs text-error">{{ logoError }}</p>
        </div>
        </div>
        <div v-if="isOrgManager" class="flex flex-wrap gap-2">
          <input ref="logoInput" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" @change="onLogoPicked" />
          <button
            type="button"
            class="inline-flex h-10 items-center gap-2 rounded-xl border border-outline-variant px-3 text-sm font-semibold text-primary hover:bg-surface-container disabled:opacity-50"
            :disabled="logoBusy"
            @click="logoInput?.click()"
          >
            <span class="material-symbols-outlined text-[18px]">image</span>
            {{ logoBusy ? "Uploading…" : logoUrl ? "Change logo" : "Upload logo" }}
          </button>
          <button v-if="logoUrl" type="button" class="h-10 rounded-xl px-3 text-sm font-semibold text-error hover:bg-surface-container disabled:opacity-50" :disabled="logoBusy" @click="removeLogo">
            Remove logo
          </button>
        <button
          v-if="isOrgManager"
          type="button"
          class="inline-flex h-10 items-center gap-2 rounded-xl border border-outline-variant px-3 text-sm font-semibold text-primary hover:bg-surface-container"
          @click="startRename"
        >
          <span class="material-symbols-outlined text-[18px]">edit</span>
          Change name
        </button>
        </div>
      </div>
      <form v-else class="flex flex-col gap-3" @submit.prevent="saveRename">
        <label class="text-sm">
          <span class="mb-1 block font-semibold">Organization name</span>
          <input v-model="renameForm.name" type="text" required minlength="2" maxlength="200" class="w-full rounded-xl border border-outline-variant px-3 py-2" />
          <span class="mt-1 block text-xs text-outline">Shown in the dashboard, the app and on your fundraising campaigns.</span>
        </label>
        <label class="text-sm">
          <span class="mb-1 block font-semibold">Legal name <span class="font-normal text-outline">(optional)</span></span>
          <input v-model="renameForm.legal_name" type="text" maxlength="200" class="w-full rounded-xl border border-outline-variant px-3 py-2" placeholder="Same as the name" />
        </label>
        <p v-if="renameError" class="text-sm text-error">{{ renameError }}</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="h-10 rounded-xl px-4 text-sm font-semibold text-primary hover:bg-surface-container" @click="renaming = false">Cancel</button>
          <button type="submit" class="h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary disabled:opacity-50" :disabled="renameSaving">
            {{ renameSaving ? "Saving…" : "Save name" }}
          </button>
        </div>
      </form>
    </div>

    <div v-if="credentialNote" class="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-on-surface">
      <p class="font-semibold">Login details for {{ credentialNote.name }} — shown once</p>
      <p class="mt-1 text-xs text-on-surface-variant">{{ credentialNote.reason }} Share these privately.</p>
      <p class="mt-2 font-mono text-sm">Email: {{ credentialNote.email }}<br />Password: {{ credentialNote.password }}</p>
      <div class="mt-3 flex gap-2">
        <button type="button" class="h-9 rounded-lg bg-surface-container px-3 text-xs font-semibold" @click="copyCredentials">Copy</button>
        <button type="button" class="h-9 rounded-lg bg-surface-container px-3 text-xs font-semibold" @click="credentialNote = null">Done</button>
      </div>
    </div>

    <div v-if="showForm" class="rounded-2xl bg-surface-container-lowest p-5 shadow-sm">
      <h2 class="font-button-text text-lg font-bold text-primary">New organization user</h2>
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <label class="block text-xs font-semibold text-outline">
          Full name
          <input v-model="form.name" class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface" />
        </label>
        <label class="block text-xs font-semibold text-outline">
          Email
          <input
            v-model="form.email"
            type="email"
            class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface"
          />
        </label>
        <label class="block text-xs font-semibold text-outline">
          Role
          <select v-model="form.role" class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface">
            <optgroup label="Dashboard (HQ)">
              <option v-for="o in roleOptions.hq" :key="o.value" :value="o.value">{{ o.label }}</option>
            </optgroup>
            <optgroup v-if="roleOptions.field.length" label="Field (mobile app)">
              <option v-for="o in roleOptions.field" :key="o.value" :value="o.value">{{ o.label }}</option>
            </optgroup>
          </select>
        </label>
        <label class="block text-xs font-semibold text-outline">
          Phone (optional)
          <input v-model="form.phone" type="tel" class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface" />
        </label>
        <label v-if="createNeedsTurf" class="block text-xs font-semibold text-outline">
          LGA
          <select
            v-model="form.lga"
            class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface"
            @change="onCreateLgaChange"
          >
            <option value="">Select LGA</option>
            <option v-for="l in lgas" :key="l" :value="l">{{ l }}</option>
          </select>
        </label>
        <label v-if="createNeedsWard" class="block text-xs font-semibold text-outline">
          Ward
          <select
            v-model="form.ward"
            :disabled="!form.lga || loadingWards"
            class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface disabled:opacity-60"
          >
            <option value="">{{ loadingWards ? "Loading…" : "Select ward" }}</option>
            <option v-for="w in wards" :key="w" :value="w">{{ w }}</option>
          </select>
        </label>
        <label class="block text-xs font-semibold text-outline">
          Password (optional)
          <input
            v-model="form.password"
            type="password"
            minlength="8"
            autocomplete="new-password"
            placeholder="Leave blank to generate one"
            class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface"
          />
        </label>
        <label class="flex items-center gap-2 self-end pb-2 text-sm text-on-surface">
          <input v-model="form.sendLoginEmail" type="checkbox" class="h-4 w-4 accent-electric-pink" />
          Email the login details to this person
        </label>
      </div>
      <p class="mt-3 text-xs text-on-surface-variant">
        <template v-if="createNeedsTurf">Field roles sign in on the e-mobilize mobile app, not the dashboard. </template>
        <template v-if="!form.sendLoginEmail && !form.password">A password will be generated and shown to you once. </template>
      </p>
      <div class="mt-4 flex justify-end gap-2">
        <button type="button" class="h-10 rounded-xl bg-surface-container px-4 text-sm font-semibold" @click="showForm = false">
          Cancel
        </button>
        <button
          type="button"
          class="h-10 rounded-xl bg-electric-pink px-4 text-sm font-semibold text-pure-white disabled:opacity-60"
          :disabled="saving"
          @click="createUser"
        >
          {{ saving ? "Saving…" : `Add ${roleDisplay(form.role)}` }}
        </button>
      </div>
    </div>

    <div v-if="editingMember" class="rounded-2xl bg-surface-container-lowest p-5 shadow-sm">
      <h2 class="font-button-text text-lg font-bold text-primary">Edit user</h2>
      <p class="mt-1 text-xs text-on-surface-variant">
        Update details and role for {{ editingMember.name }}. Leave password blank to keep the current one.
      </p>
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <label class="block text-xs font-semibold text-outline">
          Full name
          <input v-model="editForm.name" class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface" />
        </label>
        <label class="block text-xs font-semibold text-outline">
          Email
          <input
            v-model="editForm.email"
            type="email"
            class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface"
          />
        </label>
        <label class="block text-xs font-semibold text-outline">
          Role
          <select v-model="editForm.role" class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface">
            <optgroup label="Dashboard (HQ)">
              <option v-for="o in roleOptions.hq" :key="o.value" :value="o.value">{{ o.label }}</option>
            </optgroup>
            <optgroup v-if="roleOptions.field.length" label="Field (mobile app)">
              <option v-for="o in roleOptions.field" :key="o.value" :value="o.value">{{ o.label }}</option>
              <option v-if="editForm.role === 'field_agent'" value="field_agent">Field Agent (old)</option>
            </optgroup>
          </select>
        </label>
        <label class="block text-xs font-semibold text-outline">
          New password (optional)
          <input
            v-model="editForm.password"
            type="password"
            minlength="8"
            autocomplete="new-password"
            placeholder="Leave blank to keep current"
            class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface"
          />
        </label>
        <label v-if="editNeedsTurf" class="block text-xs font-semibold text-outline">
          LGA
          <select
            v-model="editForm.lga"
            class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface"
            @change="onEditLgaChange"
          >
            <option value="">Select LGA</option>
            <option v-for="l in lgas" :key="l" :value="l">{{ l }}</option>
          </select>
        </label>
        <label v-if="editNeedsWard" class="block text-xs font-semibold text-outline">
          Ward
          <select
            v-model="editForm.ward"
            :disabled="!editForm.lga || loadingWards"
            class="mt-1 w-full rounded-xl bg-off-white px-3 py-2.5 text-sm text-on-surface disabled:opacity-60"
          >
            <option value="">{{ loadingWards ? "Loading…" : "Select ward" }}</option>
            <option v-for="w in wards" :key="w" :value="w">{{ w }}</option>
          </select>
        </label>
        <label class="flex items-center gap-2 text-sm text-on-surface sm:col-span-2">
          <input v-model="editForm.sendLoginEmail" type="checkbox" class="h-4 w-4 accent-electric-pink" />
          Email new login details (sets the password above, or a new generated one)
        </label>
      </div>
      <p v-if="editChangesKind" class="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-on-surface">
        {{ editingIsAgent ? "This moves them from the mobile app to the dashboard." : "This moves them from the dashboard to the mobile app." }}
        Their password stays the same unless you set or email a new one. Their earlier reports stay on record.
      </p>
      <div class="mt-4 flex justify-end gap-2">
        <button type="button" class="h-10 rounded-xl bg-surface-container px-4 text-sm font-semibold" @click="cancelEdit">
          Cancel
        </button>
        <button
          type="button"
          class="h-10 rounded-xl bg-electric-pink px-4 text-sm font-semibold text-pure-white disabled:opacity-60"
          :disabled="saving"
          @click="saveEdit"
        >
          {{ saving ? "Saving…" : "Save changes" }}
        </button>
      </div>
    </div>

    <div v-if="loading" class="rounded-2xl bg-surface-container-lowest p-10 text-center text-sm text-outline">
      Loading users…
    </div>
    <div v-else class="overflow-hidden rounded-2xl bg-surface-container-lowest shadow-sm">
      <div class="divide-y divide-outline-variant/15">
        <div
          v-for="m in members"
          :key="m.id"
          class="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
          :class="editingId === m.id ? 'bg-action-green/5' : ''"
        >
          <div>
            <p class="font-button-text text-sm font-semibold text-on-surface">{{ m.name }}</p>
            <p class="text-[11px] text-outline">
              {{ m.email }} · {{ roleDisplay(m.role) }}
              <template v-if="isFieldRole(m.role) || m.member_kind === 'agent'">
                · mobile
                <template v-if="m.lga"> · {{ [m.ward, m.lga].filter(Boolean).join(", ") }}</template>
              </template>
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="rounded-full px-2 py-0.5 font-label-caps text-[10px] font-bold"
              :class="m.disabled ? 'bg-error-container/50 text-error' : 'bg-action-green/15 text-deep-navy'"
            >
              {{ m.disabled ? "disabled" : "active" }}
            </span>
            <button
              v-if="m.role !== 'org_owner'"
              type="button"
              class="rounded-lg bg-electric-pink/10 px-2.5 py-1.5 font-label-caps text-[10px] font-bold text-electric-pink"
              :disabled="saving"
              @click="openEdit(m)"
            >
              Edit
            </button>
            <button
              v-if="m.role !== 'org_owner'"
              type="button"
              class="rounded-lg bg-surface-container px-2.5 py-1.5 font-label-caps text-[10px] font-bold text-primary"
              :disabled="saving"
              @click="toggleDisabled(m)"
            >
              {{ m.disabled ? "Enable" : "Disable" }}
            </button>
          </div>
        </div>
        <p v-if="!members.length" class="px-5 py-10 text-center text-sm text-outline">No users yet.</p>
      </div>
    </div>
  </div>
</template>
