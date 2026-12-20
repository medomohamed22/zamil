import { useEffect } from "react";
import { useShareIntent } from "expo-share-intent";
import { useAuth } from "~/store/auth";
import { useUi } from "~/store/ui";

/** Text, links, photos and files shared into Zamil from other apps start a new chat with them attached. */
export function useShareIntake() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({ resetOnBackground: true });
  const signedIn = useAuth((s) => s.status === "signedIn");
  useEffect(() => {
    if (!hasShareIntent || !signedIn) return;
    const files = (shareIntent.files ?? []).map((f) => ({
      uri: f.path.startsWith("file:") || f.path.startsWith("content:") ? f.path : `file://${f.path}`,
      name: f.fileName,
      mime: f.mimeType,
      size: f.size ?? undefined,
    }));
    const text = [shareIntent.text, shareIntent.webUrl].filter(Boolean).join("\n").trim();
    useUi.getState().setShared({ files, text: text || undefined, at: Date.now() });
    resetShareIntent();
  }, [hasShareIntent, shareIntent, signedIn, resetShareIntent]);
}
