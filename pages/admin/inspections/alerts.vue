<script setup lang="ts">
// Alerts now cover every rule source and are routed to desks; this address is kept for old links.
await navigateTo({ path: "/admin/situation/alerts", query: useRoute().query }, { replace: true });
</script>

<template>
  <div />
</template>
