import { create } from "zustand";
import type { ToolHint } from "./send";

/** Cross-screen requests (e.g. the image viewer asks the composer to start an edit). */
interface UiState {
  prefill: { text: string; hint?: ToolHint | null; at: number } | null;
  requestPrefill: (text: string, hint?: ToolHint | null) => void;
  shared: { files: { uri: string; name: string; mime: string; size?: number }[]; text?: string; at: number } | null;
  setShared: (s: UiState["shared"]) => void;
}
export const useUi = create<UiState>((set) => ({
  prefill: null,
  requestPrefill: (text, hint) => set({ prefill: { text, hint, at: Date.now() } }),
  shared: null,
  setShared: (shared) => set({ shared }),
}));
