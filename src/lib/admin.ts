/** Owner dashboard: who may open it. */

/** Pi usernames allowed into /admin (server env ZAMIL_ADMIN_USERNAMES can replace the list). */
export const DEFAULT_ADMINS = ["medomohamed22"];

export function adminUsernames(env: string | undefined = process.env.ZAMIL_ADMIN_USERNAMES): string[] {
  const list = (env ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.length ? list : DEFAULT_ADMINS;
}

export function isAdminUsername(username: string | undefined | null, env?: string): boolean {
  return Boolean(username) && adminUsernames(env).includes(String(username).toLowerCase());
}

/**
 * Whether this signed-in user is the owner: the username AND the Pi uid (ZAMIL_ADMIN_UID, comma-separated).
 * A Pi uid belongs to one user in one app, so a token made for another Pi app can never pass, even with the
 * owner's name in it. Without the variable nobody is the owner. Server only; the page uses the name just to show the button.
 */
export function isAdmin(user: { uid?: string | null; username?: string | null } | null | undefined, uids: string | undefined = process.env.ZAMIL_ADMIN_UID, names?: string): boolean {
  if (!user?.uid || !isAdminUsername(user.username, names)) return false;
  return (uids ?? "").split(",").map((x) => x.trim()).filter(Boolean).includes(user.uid);
}
