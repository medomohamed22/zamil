import { useEffect } from "react";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useChats } from "~/store/chats";

/** Tapping a notification opens its chat. */
export function useNotificationRouting() {
  useEffect(() => {
    const open = (data: Record<string, unknown> | undefined) => {
      const chatId = typeof data?.chatId === "string" ? data.chatId : null;
      if (chatId && useChats.getState().chats.some((c) => c.id === chatId)) {
        useChats.getState().setActive(chatId);
        // Back to the chat that is already there: "navigate" would put a second one on top of it.
        router.dismissTo("/");
      }
    };
    const last = Notifications.getLastNotificationResponse();
    if (last) open(last.notification.request.content.data as Record<string, unknown>);
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data as Record<string, unknown>));
    return () => sub.remove();
  }, []);
}
