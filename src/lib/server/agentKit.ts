/**
 * The tools and quotas of one run, the same for a chat reply and for a
 * background task: core tools, groups to load on demand, connected apps, the
 * expert, and the daily limits behind them.
 */
import { AGENT_LIMITS, RESEARCH_UNITS } from "@/lib/agentLimits";
import type { ChatTurn, MemoryItem, Tool, ToolContext } from "@/lib/agent/types";
import type { ToolGroup } from "@/lib/agent/loop";
import { GROUP_GUIDES } from "@/lib/agent/prompt";
import { IMAGE_MICROS } from "@/lib/ai/pricing";
import type { SpendMeter } from "@/lib/ai/spend";
import { isAdminUsername } from "@/lib/admin";
import { buildToolGroups, buildTools } from "@/lib/tools";
import { automationTools, searchChatsTool, type AutomationEnv } from "@/lib/tools/automation";
import { expertTool } from "@/lib/tools/expert";
import { loadSkillToolFor } from "@/lib/tools/loadSkill";
import { miniAppTools } from "@/lib/tools/miniApps";
import { researchTool } from "@/lib/tools/research";
import { browserCodeTool, runCodeTool, sandboxAvailable } from "@/lib/tools/runCode";
import { APP_WORDS, appTools, connectorsEnabled, refreshAppToolDefs, savedAppToolDefs, userSession } from "./connectors";
import { agentDb, appLimitsFor, piDb, piQuota, piQuotaToolError, tierLimits, type Tier } from "./pi";

export interface KitOptions {
  uid: string;
  username?: string | null;
  tier: Tier;
  signal?: AbortSignal;
  meter: SpendMeter;
  /** Where Composio sends the user back after connecting an app. */
  callbackUrl: string;
  onClaude: boolean;
  memoryOn: boolean;
  /** The user's current message, for the expert. */
  message?: ChatTurn;
  /** The words the user typed. */
  typed: string;
  /** This chat just used connected apps. */
  appsContext?: boolean;
  askedDeep?: boolean;
  chatId?: string;
  /** The user's browser can run Python for us. */
  clientPython?: boolean;
  tz: string;
  lang: "ar" | "en";
  memories: MemoryItem[];
  turns: AutomationEnv["turns"];
  kick: (id: string) => void;
  /** Run after the response. */
  later: (work: () => Promise<unknown>) => void;
  /** Background run: can't start more background work. */
  background?: boolean;
}

export interface Kit {
  tools: Tool[];
  groups: ToolGroup[];
  /** Load the apps group from the start. */
  appsReady: boolean;
  appsAllowed: boolean;
  expert: boolean;
  consumeQuota: NonNullable<ToolContext["consumeQuota"]>;
  /** The user's saved skills, for the end of the system prompt. */
  skillsNote: string;
}

export async function buildKit(o: KitOptions): Promise<Kit> {
  const trial = o.tier === "free";
  const limits = tierLimits()[o.tier];
  const abilities = AGENT_LIMITS[o.tier];

  const consumeQuota: Kit["consumeQuota"] = async (kind, amount = 1) => {
    if (kind === "video") {
      const r = await piDb<{ ok?: boolean }>("video_use", { uid: o.uid }, o.signal);
      if (!r.ok) throw new Error(piQuotaToolError("video", o.tier));
      return;
    }
    const r = await piQuota(o.uid, kind, amount, o.signal);
    if (!r.ok) throw new Error(piQuotaToolError(kind, r.tier, r.limit));
    if (kind === "image" && !r.fromPack) o.meter.add("image", IMAGE_MICROS * amount, amount);
  };

  const appLimits = appLimitsFor(o.username ?? "", (u) => isAdminUsername(u));
  const appsAllowed = appLimits[o.tier].app > 0;
  const [skills, apps] = await Promise.all([
    trial ? [] : agentDb<{ name: string; description: string; body: string }[]>("skills", { uid: o.uid }, o.signal).catch(() => []),
    connectorsEnabled() && appsAllowed ? connectedApps(o, appLimits) : null,
  ]);

  const tools = buildTools({ webSearch: !trial, memory: o.memoryOn, images: !trial })
    // Claude thinks on its own; the scratchpad tool would only add a step.
    .filter((t) => !(o.onClaude && t.name === "think"))
    .map((t) => (t.name === "load_skill" && skills.length ? loadSkillToolFor(skills) : t));
  let groups = buildToolGroups();
  if (trial) groups = groups.filter((g) => ["files", "extras", "live_info"].includes(g.name));
  else {
    if (o.clientPython && sandboxAvailable()) groups = groups.map((g) => (g.name === "code" ? { ...g, tools: g.tools.map((t) => (t === runCodeTool ? browserCodeTool(o.uid) : t)) } : g));
    tools.push(searchChatsTool(o.uid, o.chatId, o.tz));
    groups.push({
      name: "mini_apps",
      description: "build small interactive pages that run live in the chat: calculators, games, quizzes, trackers, dashboards; edit them later",
      tools: miniAppTools(o.uid),
    });
    if (!o.background) {
      groups.push({
        name: "automation",
        description: "work later or alone: reminders, scheduled tasks (daily mail summary, weekly report…), long background tasks, and saving a method as the user's own skill",
        tools: automationTools({ uid: o.uid, tier: o.tier, tz: o.tz, lang: o.lang, memories: o.memories, turns: o.turns, kick: o.kick }),
      });
    }
    if (abilities.research && o.onClaude) {
      groups.push({
        name: "research",
        description: "deep_research: many searches at once and a sourced report",
        tools: [
          researchTool(async () => {
            const deep = await piQuota(o.uid, "deep", 1, o.signal);
            if (!deep.ok) throw new Error("Today's deep answer is already used (deep research shares it). Do a normal web_search instead and say so.");
            const m = await piQuota(o.uid, "message", RESEARCH_UNITS, o.signal);
            if (!m.ok) throw new Error(`Deep research uses ${RESEARCH_UNITS} messages and fewer are left today. Do a normal web_search instead and say so.`);
          }),
        ],
      });
    }
    if (apps?.tools.length) {
      groups.push({
        name: "apps",
        description:
          "the user's own accounts: email (Gmail, Outlook), calendar and meetings (Google Calendar, Zoom), tasks (Google Tasks, Todoist), files (Drive, Sheets, Docs, Notion), GitHub, Slack, YouTube, LinkedIn — read, search, send, create, and links to connect an app",
        tools: apps.tools,
        guide: GROUP_GUIDES.apps,
      });
    }
  }

  const expert = o.onClaude && !trial && limits.smart + limits.deep > 0;
  if (expert) {
    tools.push(
      expertTool({
        deep: Boolean(o.askedDeep) && limits.deep > 0,
        use: async (kind) => (await piQuota(o.uid, kind, 1, o.signal)).ok,
        message: o.message,
      }),
    );
  }

  return {
    tools,
    groups,
    appsReady: Boolean(apps?.tools.length && apps.asked),
    appsAllowed,
    expert,
    consumeQuota,
    skillsNote: skills.length
      ? `\n\n# The user's own saved skills\nWhen they name one or clearly want it, call load_skill with its exact name, then follow it.\n${skills.map((s) => `- ${s.name}: ${s.description}`).join("\n")}`
      : "",
  };
}

/**
 * Connected apps (Composio): always offered, and the model switches them on
 * when the request needs them, whatever words the user used. The definitions
 * are saved, so Composio itself is called only when a tool runs.
 */
async function connectedApps(o: KitOptions, appLimits: ReturnType<typeof appLimitsFor>): Promise<{ tools: Tool[]; asked: boolean }> {
  // Obvious requests, or a follow-up ("send it") in a chat that just used apps: loaded from the start.
  const asked = APP_WORDS.test(o.typed) || o.appsContext === true;
  try {
    const saved = await savedAppToolDefs(o.uid);
    const refresh = () => refreshAppToolDefs(o.uid, o.callbackUrl);
    const defs = saved?.defs ?? (asked || o.background ? await refresh() : []);
    if (saved ? saved.stale : !asked) o.later(() => refresh().catch(() => undefined));
    return {
      asked,
      tools: appTools(
        defs,
        () => userSession(o.uid, o.callbackUrl),
        async () => {
          const q = await piQuota(o.uid, "app", 1, o.signal, appLimits);
          if (!q.ok) throw new Error(piQuotaToolError("app", q.tier, q.limit));
        },
        o.uid,
      ),
    };
  } catch (err) {
    console.error(JSON.stringify({ event: "apps_unavailable", message: err instanceof Error ? err.message : String(err) }));
    return { tools: [], asked };
  }
}
