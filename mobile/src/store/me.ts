import { create } from "zustand";
import { api } from "~/lib/api";

export interface Me {
  user: { uid: string; username: string | null; tier: "free" | "weekly" | "plus" | "pro"; plan: string; plan_until: string | null; extra_images: number };
  used: Record<string, number>;
  limits: Record<string, number>;
  allLimits: Record<string, Record<string, number>>;
  catalog: { id: string; days: number }[];
  trialInputChars: number;
  payments: { id?: string; item?: string; amount?: number; status?: string; created_at?: string }[];
}

interface MeState {
  me: Me | null;
  at: number;
  refresh: (force?: boolean) => Promise<Me | null>;
}

/** Plan and today's usage (cached 15 s, refreshed after each reply). */
export const useMe = create<MeState>((set, get) => ({
  me: null,
  at: 0,
  refresh: async (force) => {
    if (!force && get().me && Date.now() - get().at < 15_000) return get().me;
    try {
      const me = await api<Me>("/api/pi/me", {});
      set({ me, at: Date.now() });
      return me;
    } catch {
      return get().me;
    }
  },
}));
