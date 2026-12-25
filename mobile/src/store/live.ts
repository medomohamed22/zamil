import { create } from "zustand";

/**
 * The words of the reply being written right now. They change many times a second, so they live apart
 * from the chats: only the text on screen listens here, and nothing else in the app is drawn again.
 * The finished text goes into the chat once.
 */
export const useLive = create<{ id: string; text: string }>(() => ({ id: "", text: "" }));

export const setLive = (id: string, text: string) => useLive.setState({ id, text });
export const endLive = () => useLive.setState({ id: "", text: "" });
