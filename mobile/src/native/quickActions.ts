import { useEffect } from "react";
import { router } from "expo-router";
import * as QuickActions from "expo-quick-actions";
import { useQuickActionCallback } from "expo-quick-actions/hooks";
import { useLang } from "~/lib/i18n";
import { useChats } from "~/store/chats";
import { useUi } from "~/store/ui";

/** Long-press the app icon: New chat · Talk with Zamil · Make an image. */
export function useQuickActions() {
  const lang = useLang();
  useEffect(() => {
    void QuickActions.setItems([
      { id: "new", title: lang === "ar" ? "محادثة جديدة" : "New chat", icon: "compose" },
      { id: "voice", title: lang === "ar" ? "تحدث مع زميل" : "Talk with Zamil", icon: "voice" },
      { id: "image", title: lang === "ar" ? "صمّم صورة" : "Make an image", icon: "image" },
    ]).catch(() => {});
  }, [lang]);
  useQuickActionCallback((action) => {
    useChats.getState().setActive(null);
    if (action.id === "voice") router.push("/voice");
    if (action.id === "image") useUi.getState().requestPrefill(lang === "ar" ? "صمّم صورة لـ " : "Design an image of ", "image");
  });
}
