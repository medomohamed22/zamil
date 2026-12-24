"use client";

import { createContext, useContext, useState } from "react";

/** Set when a card runs inside the Android app's web view: full screen and publishing are the app's. */
export const EmbedContext = createContext<{ inApp: boolean; full: boolean; onFull?: (full: boolean) => void }>({ inApp: false, full: false });

/** Full-screen state of a card. */
export function useFull(): [boolean, (v: boolean) => void] {
  const e = useContext(EmbedContext);
  const [full, setFull] = useState(e.full);
  return [full, e.onFull ?? setFull];
}
