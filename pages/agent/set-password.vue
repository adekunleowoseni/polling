<template>
  <div class="flex min-h-screen flex-col bg-background font-body-md text-on-surface">
    <header class="flex items-center justify-between px-margin-mobile py-4 lg:px-gutter">
      <NuxtLink
        to="/"
        class="inline-flex min-h-[44px] items-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-electric-pink"
        aria-label="e-mobilize home"
      >
        <BrandMark size="sm" />
      </NuxtLink>
      <button type="button" :class="[linkClass, 'text-sm']" @click="signOut">Sign out</button>
    </header>

    <main class="flex flex-1 items-start justify-center px-margin-mobile pb-8 pt-4 sm:items-center sm:pt-0">
      <div class="w-full max-w-md rounded-2xl border border-outline-variant/60 bg-surface-container-lowest p-6 sm:p-8">
        <h1 class="font-headline-md text-2xl font-bold tracking-tight text-on-surface">Set your password</h1>
        <p class="mt-2 text-sm text-on-surface-variant">
          Welcome<span v-if="firstName">, {{ firstName }}</span>. You signed in with your first name. Choose your own
          password to keep your account safe; you'll use it from now on.
        </p>

        <form class="mt-6 space-y-4" @submit.prevent="onSubmit">
          <div v-if="!knownPassword">
            <label :class="labelClass" for="current-password">Current password (your first name)</label>
            <input id="current-password" v-model="current" type="password" autocomplete="current-password" :class="fieldClass" />
          </div>
          <div>
            <label :class="labelClass" for="new-password">New password (at least 8 characters)</label>
            <input id="new-password" v-model="next" type="password" required minlength="8" autocomplete="new-password" :class="fieldClass" />
          </div>
          <div>
            <label :class="labelClass" for="confirm-password">Type the new password again</label>
            <input id="confirm-password" v-model="confirm" type="password" required minlength="8" autocomplete="new-password" :class="fieldClass" />
          </div>

          <p v-if="error" role="alert" class="rounded-xl bg-error-container px-4 py-3 text-sm text-on-error-container">
            {{ error }}
          </p>

          <button
            type="submit"
            class="!mt-6 h-12 w-full rounded-xl bg-secondary-container font-button-text text-button-text text-pure-white transition-colors hover:bg-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-electric-pink focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container-lowest disabled:cursor-not-allowed disabled:opacity-60"
            :disabled="saving"
          >
            {{ saving ? "Saving…" : "Save password" }}
          </button>
        </form>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ layout: "blank" });

// The password just signed in with, in memory only (lost on reload, when we ask for it instead).
const loginPassword = useState<string | null>("agentLoginPassword", () => null);

const router = useRouter();
const { agent, requireAgent, fetchMe, changePassword, clear } = useAgentAuth();

// The password just signed in with (this tab only); after a reload it isn't known, so ask for it.
const knownPassword = ref<string | null>(null);
const current = ref("");
const next = ref("");
const confirm = ref("");
const saving = ref(false);
const error = ref("");

const firstName = computed(() => (agent.value?.name || "").split(" ")[0]);

const labelClass = "mb-1.5 block text-sm font-medium text-on-surface";
const fieldClass =
  "h-12 w-full rounded-xl border border-outline bg-surface-container-lowest px-4 text-base text-on-surface transition-colors focus:border-electric-pink focus:outline-none focus:ring-2 focus:ring-electric-pink/40 disabled:cursor-not-allowed disabled:opacity-60";
const linkClass =
  "inline-flex min-h-[44px] items-center rounded font-semibold text-on-surface underline underline-offset-4 hover:no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-electric-pink";

onMounted(async () => {
  if (!requireAgent()) return;
  knownPassword.value = loginPassword.value;
  const me = await fetchMe();
  if (!me) {
    await router.replace("/agent/login");
    return;
  }
  if (!me.must_change_password) {
    loginPassword.value = null;
    await router.replace("/agent/dashboard");
  }
});

async function onSubmit() {
  error.value = "";
  const currentPassword = knownPassword.value ?? current.value;
  if (!currentPassword) {
    error.value = "Enter your first name (the password you signed in with).";
    return;
  }
  if (next.value.length < 8) {
    error.value = "Your new password needs at least 8 characters.";
    return;
  }
  if (next.value !== confirm.value) {
    error.value = "The two new passwords don't match.";
    return;
  }
  saving.value = true;
  try {
    await changePassword(currentPassword, next.value);
    loginPassword.value = null;
    await router.replace("/agent/dashboard");
  } catch (err: unknown) {
    const detail = (err as { data?: { detail?: unknown } })?.data?.detail;
    error.value = typeof detail === "string" ? detail : "Could not set your password. Try again.";
  } finally {
    saving.value = false;
  }
}

function signOut() {
  loginPassword.value = null;
  clear();
  void router.replace("/agent/login");
}
</script>
