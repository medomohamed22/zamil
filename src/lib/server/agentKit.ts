/**
 * The tools and quotas of one run, the same for a chat reply and for a
 * background task: core tools, groups to load on demand, connected apps, the
 * expert, and the daily limits behind them.
 */
import { listSites } from "./sites";
import { WORKSHOP_GUIDE, WORKSHOP_NOTE, changeDesignTool, editOnOriginal, editPhotoTool, makeDesignTool, printReadyTool, workshopTool } from "@/lib/tools/workshop";
import { SITES_GUIDE, sitesNote, siteTools } from "@/lib/tools/sites";
import { driverModel } from "@/lib/ai/config";
import { AGENT_LIMITS, RESEARCH_UNITS } from "@/lib/agentLimits";
import type { ChatTurn, MemoryItem, Tool, ToolContext } from "@/lib/agent/types";
import type { ToolGroup } from "@/lib/agent/loop";
import { GROUP_GUIDES } from "@/lib/agent/prompt";
import { IMAGE_MICROS } from "@/lib/ai/pricing";
import type { SpendMeter } from "@/lib/ai/spend";
import { isAdmin } from "@/lib/admin";
import { buildToolGroups, buildTools } from "@/lib/tools";
import { automationTools, searchChatsTool, type AutomationEnv } from "@/lib/tools/automation";
import { libraryText, searchFilesTool, type LibraryFile } from "@/lib/tools/library";
import { recordsText, recordTools, type RecordList } from "@/lib/tools/records";
import { editFileTools } from "@/lib/tools/editFiles";
import { flashcardTools } from "@/lib/tools/flashcards";
import { placesTool } from "@/lib/tools/places";
import { STUDIO_GUIDE } from "@/lib/agent/studioGuide";
import { COMPUTER_GUIDE, computerText, computerTools } from "@/lib/tools/computer";
import { codeProjectTools } from "@/lib/tools/codeProject";
import { findImagesTool } from "@/lib/tools/webImages";
import { activeLessons, lessonsNote } from "./lessons";
import { warmWorkshop } from "./workshop";
import { brandNote, kitTools, type Brand } from "@/lib/tools/kit";
import { findLogoTool } from "@/lib/tools/realLogo";
import { makeLogoTool } from "@/lib/tools/logo";
import { proofed } from "@/lib/tools/proof";
import { removeBackgroundTool } from "@/lib/tools/cutout";
import { studioTools } from "@/lib/tools/studio";
import { publishPage } from "./pages";
import { loadSkillToolFor } from "@/lib/tools/loadSkill";
import { miniAppTools } from "@/lib/tools/miniApps";
import { researchTool } from "@/lib/tools/research";
import { browserCodeTool } from "@/lib/tools/runCode";
import { knownNote, learnActions, type KnownActions } from "./appData";
import { APP_WORDS, appTools, connectorsEnabled, refreshAppToolDefs, savedAppToolDefs, userSession } from "./connectors";
import { agentDb, appLimitsFor, piDb, piQuota, piQuotaToolError, type Tier, extraDb } from "./pi";

export interface KitOptions {
  /** Connecting other sites needs the cards of the web app. */
  client?: "web" | "android";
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
  chatId?: string;
  /** The user's browser can run Python for us. */
  clientPython?: boolean;
  /** The browser can run Zamil Studio. */
  clientStudio?: boolean;
  /** Zamil for Windows: names of the folders the user opened. */
  computer?: string[];
  tz: string;
  lang: "ar" | "en";
  memories: MemoryItem[];
  turns: AutomationEnv["turns"];
  /** Files uploaded in this chat, for background work. */
  files?: AutomationEnv["files"];
  kick: (id: string) => void;
  /** Run after the response. */
  later: (work: () => Promise<unknown>) => void;
  /** Specialised assistant this chat is with. */
  assistantId?: string;
  /** Paused by the owner right now. */
  off?: { images: boolean; search: boolean };
  /** Test edition: the most this work may cost (micro-dollars). */
  room?: number;
  /** Test edition: what an action approved a moment ago answered (its picture addresses may be shown). */
  siteSeen?: string;
  /** Test edition: files made earlier in this chat, by id (our own stored copies). */
  madeFiles?: Map<string, string>;
  /** Background run: can't start more background work. */
  background?: boolean;
}

export interface Kit {
  tools: Tool[];
  groups: ToolGroup[];
  /** Load the apps group from the start. */
  appsReady: boolean;
  appsAllowed: boolean;
  consumeQuota: NonNullable<ToolContext["consumeQuota"]>;
  /** The user's saved skills, for the end of the system prompt. */
  skillsNote: string;
  /** The assistant's role and the file library, before the memories. */
  roleNote: string;
}

export interface Assistant {
  id: string;
  name: string;
  icon: string;
  description: string;
  instructions: string;
  skills: string[];
  file_ids: string[];
  starters: string[];
}

interface UserData {
  skills: { name: string; description: string; body: string }[];
  assistant: Assistant | null;
  files: LibraryFile[];
  lists?: RecordList[];
}
const NOTHING: UserData = { skills: [], assistant: null, files: [] };

const PAUSED = "This is paused for everyone for a short while, and nothing was used up. Don't try it again now. Tell the user plainly that it will be back soon, and help in another way if you can.";

export async function buildKit(o: KitOptions): Promise<Kit> {
  const trial = o.tier === "free";
  const abilities = AGENT_LIMITS[o.tier];

  const consumeQuota: Kit["consumeQuota"] = async (kind, amount = 1) => {
    if (kind === "video") {
      const r = await piDb<{ ok?: boolean }>("video_use", { uid: o.uid }, o.signal);
      if (!r.ok) throw new Error(piQuotaToolError("video", o.tier));
      return;
    }
    if (o.off?.[kind === "image" ? "images" : "search"]) throw new Error(PAUSED);
    if (o.room !== undefined && o.meter.bill().micros + (kind === "image" ? IMAGE_MICROS * amount : 0) >= o.room) throw new Error("This person's test budget is used up. Tell them plainly and finish with what you have.");
    const r = await piQuota(o.uid, kind, amount, o.signal);
    if (!r.ok) throw new Error(piQuotaToolError(kind, r.tier, r.limit));
    if (kind === "image" && !r.fromPack) o.meter.add("image", IMAGE_MICROS * amount, amount);
    // Paid by the image pack: its own line in the ledger, so it doesn't use up the pass.
    if (kind === "image" && r.fromPack) await piDb("spend_add", { uid: `img:${o.uid}`, items: [{ kind: "image", micros: IMAGE_MICROS * amount, calls: amount }] }).catch(() => undefined);
  };

  const appLimits = appLimitsFor(o.username ?? "", () => isAdmin(o));
  const appsAllowed = appLimits[o.tier].app > 0;
  const [{ skills, assistant, files, lists = [] }, apps, sites, brand, lessons] = await Promise.all([
    trial ? NOTHING : agentDb<UserData>("kit", { uid: o.uid, assistant: o.assistantId ?? "" }, o.signal).catch(() => NOTHING),
    connectorsEnabled() && appsAllowed ? connectedApps(o, appLimits) : null,
    !trial && o.client !== "android" ? listSites(o.uid, o.signal).catch(() => []) : null,
    !trial ? extraDb<Brand | null>("brand_brief", { uid: o.uid }, o.signal).catch(() => null) : null,
    !trial ? activeLessons() : [],
  ]);

  // An assistant with its own files looks only in those.
  const own = (assistant?.file_ids ?? []).filter((id) => files.some((f) => f.id === id));
  const library = own.length ? files.filter((f) => own.includes(f.id)) : files;

  const tools = buildTools({ webSearch: !trial, memory: o.memoryOn, images: !trial })
    // Claude thinks on its own; the scratchpad tool would only add a step.
    .filter((t) => !(o.onClaude && t.name === "think"))
    .map((t) => (t.name === "load_skill" && skills.length ? loadSkillToolFor(skills) : t));
  let groups = buildToolGroups();
  if (trial) groups = groups.filter((g) => ["files", "extras", "live_info"].includes(g.name));
  else {
    // Runs on the user's own device, so it costs nothing and has no limit.
    if (o.clientPython) groups.push({ name: "code", description: "run Python/JavaScript: exact math, statistics, analysis of attached Excel or CSV data, simulations", tools: [browserCodeTool(o.uid)] });
    tools.push(searchChatsTool(o.uid, o.chatId, o.tz));
    if (library.length) tools.push(searchFilesTool(o.uid, own));
    groups.push({
      name: "mini_apps",
      description: "build small interactive pages that run live in the chat: calculators, games, quizzes, trackers, dashboards; edit them later; publish one on a public link",
      tools: miniAppTools(o.uid, o.background ? undefined : (p) => publishPage({ uid: o.uid, max: abilities.pages, meter: o.meter, ...p })),
    });
    groups.push(
      {
        name: "records",
        description: "the user's own lists over time: write down expenses, weight, sales, habits…, then total, average and compare them",
        tools: recordTools({ uid: o.uid, tz: o.tz, max: abilities.records, lists }),
      },
      {
        name: "edit_files",
        description: "change a file the user attached and give it back: Word, Excel, PowerPoint in their own look; PDF merge, split, reorder, rotate, fill in forms, write on pages",
        tools: editFileTools(o.uid),
      },
      { name: "study", description: "study cards with spaced review: make them from a lesson or file, see what is due", tools: flashcardTools({ uid: o.uid, max: abilities.cards }) },
      { name: "places", description: "places on the map: nearest pharmacy, ATM, restaurant…; distance and travel time; address lookup", tools: [placesTool] },
    );
    groups.push({
      name: "code_projects",
      description: "write a whole code project of several files (website, landing page, bot, script, app source), edit and search it like a code editor; live page preview and ZIP",
      tools: codeProjectTools(o.uid),
    });
    if (o.clientStudio) groups = groups.map((g) => (g.name === "image_editing" ? { ...g, tools: [...g.tools, removeBackgroundTool(o.uid)] } : g));
    if (o.computer) {
      groups.push({
        name: "computer",
        description: "the user's own computer (Zamil for Windows): read, search, sort, rename, write and edit files in the folder they opened; Python on their spreadsheets; many pictures at once",
        tools: computerTools(o.uid),
        guide: COMPUTER_GUIDE,
      });
    }
    if (o.clientStudio || o.background) {
      groups.push({
        name: "studio",
        description:
          "make videos and designs from code, no AI footage: motion graphics, ads, intros, explainers, animated text and charts, 3D, logos, posters, social posts (MP4, GIF, PNG); and edit the user's own video and sound files: cut, join, resize for Reels, captions, titles, music, compress, extract sound",
        tools: studioTools(o.uid),
        guide: STUDIO_GUIDE,
      });
    }
    if (!o.background) {
      groups.push({
        name: "automation",
        description: "work later or alone: reminders, scheduled tasks (daily mail summary, weekly report…), long background tasks, and saving a method as the user's own skill",
        tools: automationTools({ uid: o.uid, tier: o.tier, tz: o.tz, lang: o.lang, memories: o.memories, turns: o.turns, asked: o.typed, files: o.files, kick: o.kick, assistantId: assistant?.id }),
      });
    }
    if (abilities.research) {
      groups.push({
        name: "research",
        description: "deep_research: many searches at once and a sourced report",
        tools: [
          researchTool(async () => {
            if (o.off?.search) throw new Error(PAUSED);
            const m = await piQuota(o.uid, "message", RESEARCH_UNITS, o.signal);
            if (!m.ok) throw new Error(`Deep research uses ${RESEARCH_UNITS} messages and fewer are left today. Do a normal web_search instead and say so.`);
          }, driverModel(o.onClaude)),
        ],
      });
    }
    {
      tools.push(findImagesTool);
      const w = { uid: o.uid, chat: o.chatId ?? "background", files: o.madeFiles ?? new Map<string, string>(), later: o.later };
      const seen = proofed(w);
      o.later?.(warmWorkshop);
      groups = groups.map((g) =>
        g.name === "image_editing" ? { ...g, tools: g.tools.map((t) => (t.name === "edit_image" ? editOnOriginal(t, w) : t)) } : g.name === "files" || g.name === "edit_files" ? { ...g, tools: g.tools.map(seen) } : g,
      );
      groups.push({
        name: "workshop",
        description: "editing a real photo on its own pixels (move, put behind, remove, recolour, background, light, crop) without generating anything; real design files: change a finished certificate, poster or card exactly (psd layers, ai, eps, svg, pdf, picture, zip); make logos (the name as part of the mark, svg and pdf); make new certificates, business cards, posters, flyers, posts and invoices as editable psd, pdf, svg; files for a print shop (CMYK, bleed); a Linux computer for other files",
        tools: [editPhotoTool(w), changeDesignTool(w), makeDesignTool(w), makeLogoTool(w), findLogoTool(w), ...kitTools(w), printReadyTool(w), workshopTool(w)],
        guide: WORKSHOP_GUIDE,
      });
    }
    if (sites) {
      groups.push({
        name: "sites",
        description: "connect any other website or service through its MCP address (the user pastes its instructions, or asks to link a service such as Magnific), and use everything the connected sites can do",
        tools: siteTools({
          uid: o.uid,
          sites,
          background: o.background === true,
          seen: o.siteSeen,
          beforeCall: async () => {
            const q = await piQuota(o.uid, "app", 1, o.signal);
            if (!q.ok) throw new Error(piQuotaToolError("app", q.tier, q.limit));
          },
        }),
        guide: SITES_GUIDE,
      });
    }
    if (apps?.tools.length) {
      groups.push({
        name: "apps",
        description:
          "the user's own accounts: email (Gmail, Outlook), calendar and meetings (Google Calendar, Zoom), tasks (Google Tasks, Todoist), files (Drive, Sheets, Docs, Notion), GitHub, Slack, YouTube, LinkedIn — read, search, send, create, and links to connect an app",
        tools: apps.tools,
        guide: GROUP_GUIDES.apps + knownNote(apps.known),
      });
    }
  }

  return {
    tools,
    groups,
    appsReady: Boolean(apps?.tools.length && apps.asked),
    appsAllowed,
    consumeQuota,
    roleNote: `${assistant ? roleText(assistant, skills.map((s) => s.name)) : ""}${library.length ? libraryText(library) : ""}${recordsText(lists)}${sites ? sitesNote(sites) : ""}${!trial ? WORKSHOP_NOTE + brandNote(brand) + lessonsNote(lessons) : ""}${o.computer && !trial ? computerText(o.computer) : ""}`,
    skillsNote: skills.length
      ? `\n\n# The user's own saved skills\nWhen they name one or clearly want it, call load_skill with its exact name, then follow it.\n${skills.map((s) => `- ${s.name}: ${s.description}`).join("\n")}`
      : "",
  };
}

function roleText(a: Assistant, skillNames: string[]): string {
  const mine = a.skills.filter((n) => skillNames.includes(n));
  return `\n\n# Your role in this chat: ${a.name}\nThe user opened this chat with their specialised assistant "${a.name}". Work as this specialist in every reply, still as Zamil and within all the rules above.\n${a.instructions}${mine.length ? `\nSkills made for this role (load the fitting one before that kind of work): ${mine.join(", ")}.` : ""}`;
}

/**
 * Connected apps (Composio): always offered, and the model switches them on
 * when the request needs them, whatever words the user used. The definitions
 * are saved, so Composio itself is called only when a tool runs.
 */
async function connectedApps(o: KitOptions, appLimits: ReturnType<typeof appLimitsFor>): Promise<{ tools: Tool[]; asked: boolean; known: KnownActions }> {
  // Obvious requests, or a follow-up ("send it") in a chat that just used apps: loaded from the start.
  const asked = APP_WORDS.test(o.typed) || o.appsContext === true;
  try {
    const knownKey = `composio:known:${o.uid}`;
    const [saved, k] = await Promise.all([savedAppToolDefs(o.uid), piDb<{ value?: KnownActions } | null>("kv_get", { key: knownKey }).catch(() => null)]);
    let known = k?.value ?? {};
    const refresh = () => refreshAppToolDefs(o.uid, o.callbackUrl);
    const defs = saved?.defs ?? (asked || o.background ? await refresh() : []);
    if (saved ? saved.stale : !asked) o.later(() => refresh().catch(() => undefined));
    return {
      asked,
      known,
      tools: appTools(
        defs,
        () => userSession(o.uid, o.callbackUrl),
        async () => {
          const q = await piQuota(o.uid, "app", 1, o.signal, appLimits);
          if (!q.ok) throw new Error(piQuotaToolError("app", q.tier, q.limit));
        },
        o.uid,
        (sent) => {
          const next = learnActions(known, sent);
          if (!next) return;
          known = next;
          void piDb("kv_put", { key: knownKey, value: next }).catch(() => undefined);
        },
      ),
    };
  } catch (err) {
    console.error(JSON.stringify({ event: "apps_unavailable", message: err instanceof Error ? err.message : String(err) }));
    return { tools: [], asked, known: {} };
  }
}
