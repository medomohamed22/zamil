import { AGENT_LIMITS } from "./agentLimits";
import { t, type UILang } from "./i18n";

export type Pass = "weekly" | "plus" | "pro";
export const PASSES: Pass[] = ["weekly", "plus", "pro"];
export type Limits = Record<"message" | "image" | "code" | "smart" | "app" | "search" | "deep", number>;

/** What a pass gives, one line each: the same words on the first page and in Settings. */
export function passFeatures(lang: UILang, pass: Pass, lim: Limits): string[] {
  const a = AGENT_LIMITS[pass];
  const n = (v: number) => v.toLocaleString("en-US");
  return [
    t(lang, "featMessages").replace("{n}", String(lim.message)),
    t(lang, "featImages").replace("{n}", String(lim.image)),
    t(lang, "featSearch").replace("{n}", String(lim.search)),
    ...(lim.smart > 0 ? [t(lang, "featSmart").replace("{n}", String(lim.smart))] : []),
    t(lang, "featMake"),
    ...(lim.app > 0 ? [t(lang, "featApps").replace("{n}", String(lim.app))] : []),
    t(lang, "featAgent").replace("{s}", String(a.schedules)).replace("{r}", String(a.reminders)),
    t(lang, "featStudio").replace("{a}", String(a.assistants)).replace("{f}", String(a.files)),
    t(lang, "featSpace").replace("{r}", n(a.records)).replace("{c}", n(a.cards)).replace("{p}", String(a.pages)),
    ...(a.research ? [t(lang, "featResearch")] : []),
  ];
}
