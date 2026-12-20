import { create } from "zustand";
import { setOnAuthLost } from "~/lib/api";
import { clearSession, loadSession, type Account } from "~/lib/session";
import { signInWithPi } from "~/lib/piAuth";
import { signOutSync } from "~/lib/sync";
import { registerPush, unregisterPush } from "~/native/notify";
import { startSync, stopSync } from "./syncController";
import { useChats } from "./chats";

interface AuthState {
  status: "loading" | "signedOut" | "signedIn";
  account: Account | null;
  busy: boolean;
  error: string | null;
  init: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  status: "loading",
  account: null,
  busy: false,
  error: null,
  init: async () => {
    const s = await loadSession();
    if (s) {
      set({ status: "signedIn", account: s.user });
      void startSync(s.user.uid);
      void registerPush();
    } else set({ status: "signedOut" });
  },
  signIn: async () => {
    if (get().busy) return;
    set({ busy: true, error: null });
    try {
      const r = await signInWithPi();
      if (r === "cancelled") {
        set({ busy: false });
        return;
      }
      set({ status: "signedIn", account: r, busy: false });
      void startSync(r.uid);
      void registerPush();
    } catch (e) {
      set({ busy: false, error: e instanceof Error ? e.message : "failed" });
    }
  },
  signOut: async () => {
    const uid = get().account?.uid;
    await unregisterPush();
    stopSync();
    if (uid) signOutSync(uid);
    await clearSession();
    // This phone drops the account's chats; signing in again pulls them back.
    useChats.getState().clearChats();
    useChats.getState().setMemories(() => []);
    useChats.getState().setProjects(() => []);
    set({ status: "signedOut", account: null });
  },
}));

// A request found the session revoked or expired: back to sign-in.
setOnAuthLost(() => {
  if (useAuth.getState().status === "signedIn") void useAuth.getState().signOut();
});
