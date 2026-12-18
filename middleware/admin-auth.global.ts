import { ADMIN_SESSION_COOKIE } from "~/composables/useAdminAuth";

/**
 * Admin pages never render for a visitor who has not signed in: the server answers with a
 * redirect to /admin/login instead of the page. (Data was already protected — every admin API
 * call needs the token — but an operations console should not render at all without sign-in.)
 */
export default defineNuxtRouteMiddleware((to) => {
  if (!to.path.startsWith("/admin") || to.path.startsWith("/admin/login")) return;
  let signedIn = Boolean(useCookie(ADMIN_SESSION_COOKIE).value);
  if (!signedIn && import.meta.client) signedIn = Boolean(localStorage.getItem("lado_admin_token"));
  if (!signedIn) return navigateTo({ path: "/admin/login", query: { next: to.fullPath } }, { redirectCode: 302 });
});
