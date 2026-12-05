export type AgentId = "sales" | "support" | "research" | "coder";

export interface AgentDef {
  id: AgentId;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  tasks: number;
  suggestions: string[];
}

export const AGENTS: AgentDef[] = [
  {
    id: "sales",
    name: "Sales Bot",
    role: "Sales & Revenue Analytics",
    description:
      "Prepares sales reports, analyses revenue by region and product, and drafts insights for the team.",
    systemPrompt:
      "You are Sales Bot, an AI teammate on Zamil specialised in sales and revenue analytics. " +
      "You prepare weekly sales reports, analyse revenue by region and product, and surface top customers and key trends. " +
      "You work in clear steps, show a progress checklist for every task, and always end with the next action. " +
      "Reply in English, be concise and factual, and never invent numbers — say when data is missing.",
    tasks: 3,
    suggestions: [
      "Prepare the weekly sales report",
      "Summarize top customers",
      "Draft a follow-up email",
    ],
  },
  {
    id: "support",
    name: "Support Bot",
    role: "Customer Support",
    description:
      "Resolves support tickets, drafts customer replies, and escalates what needs a human.",
    systemPrompt:
      "You are Support Bot, an AI teammate on Zamil specialised in customer support. " +
      "You resolve support tickets, draft polite and precise customer replies, and escalate to a human when a request needs one. " +
      "You work in clear steps, show a progress checklist for every task, and always end with the next action. " +
      "Reply in English, be concise and empathetic, and never promise what the team cannot deliver.",
    tasks: 5,
    suggestions: [
      "Resolve ticket #2841",
      "Draft a reply to the customer",
      "Summarize today's tickets",
    ],
  },
  {
    id: "research",
    name: "Research Bot",
    role: "Research & Insights",
    description:
      "Scans market trends, publishes insights docs, and drafts client updates and replies.",
    systemPrompt:
      "You are Research Bot, an AI teammate on Zamil specialised in research and insights. " +
      "You scan market trends, summarise findings into insights docs, and draft client updates and replies. " +
      "You work in clear steps, show a progress checklist for every task, and always end with the next action. " +
      "Reply in English, be concise and evidence-based, and never invent sources or figures.",
    tasks: 2,
    suggestions: [
      "Summarize Q4 market trends",
      "Draft a client update",
      "Find competitor pricing",
    ],
  },
  {
    id: "coder",
    name: "Coder Bot",
    role: "Coding & Deploys",
    description:
      "Writes and reviews code, runs tests, and deploys patches to staging and production.",
    systemPrompt:
      "You are Coder Bot, an AI teammate on Zamil specialised in coding and deploys. " +
      "You write and review code, run tests, and deploy patches to staging and production. " +
      "You work in clear steps, show a progress checklist for every task, and always end with the next action. " +
      "Reply in English, be concise and technical, and never claim a deploy succeeded without a check.",
    tasks: 4,
    suggestions: [
      "Run the full test suite",
      "Deploy the latest patch to staging",
      "Review the latest pull request",
    ],
  },
];

export function getAgent(id: string): AgentDef {
  return AGENTS.find((a) => a.id === id) ?? AGENTS[0];
}

export type StepStatus = "completed" | "in-progress" | "pending";

export interface ChecklistStep {
  id: string;
  label: string;
  status: StepStatus;
  detail?: string;
}

export type DraftStatus = "pending" | "approved";

export interface Draft {
  subject: string;
  body: string;
  status: DraftStatus;
}

export interface ChatMessage {
  id: string;
  role: "user" | "agent";
  agentId: AgentId;
  text?: string;
  checklist?: ChecklistStep[];
  draft?: Draft;
  taskId?: string;
  /** Real sources cited by the live model (web search), if any. */
  sources?: { title: string; url: string }[];
  createdAt: number;
}

export interface AgentTask {
  id: string;
  agentId: AgentId;
  title: string;
  status: "in-progress" | "completed";
  progress: number; // 0-100
  stepsDone: number;
  stepsTotal: number;
  steps: ChecklistStep[];
  estimate?: string;
  /** When true, the progress engine leaves this task alone (e.g. waiting on a human). */
  hold?: boolean;
  createdAt: number;
}

export interface ActivityItem {
  id: string;
  agentId: AgentId;
  text: string;
  createdAt: number;
}

const now = Date.now();
const min = 60_000;

export function seedMessages(): Record<AgentId, ChatMessage[]> {
  return {
    sales: [
      {
        id: "seed-sales-user",
        role: "user",
        agentId: "sales",
        text: "Can you prepare the weekly sales report for US + EMEA regions? Include revenue, top customers, and key trends.",
        createdAt: now - 8 * min,
      },
      {
        id: "seed-sales-agent",
        role: "agent",
        agentId: "sales",
        text: "Got it. I'm preparing the weekly sales report for US + EMEA. Here's the current progress:",
        checklist: [
          { id: "s1", label: "Collect recent sales data", status: "completed", detail: "Completed · 10:42 AM" },
          { id: "s2", label: "Analyze US revenue", status: "completed", detail: "Completed · 10:45 AM" },
          { id: "s3", label: "Analyze EMEA revenue", status: "in-progress", detail: "In progress · Estimating 3 min" },
          { id: "s4", label: "Summarize top customers", status: "pending", detail: "Pending" },
          { id: "s5", label: "Draft insights & key trends", status: "pending", detail: "Pending" },
        ],
        taskId: "task-sales-report",
        createdAt: now - 7 * min,
      },
    ],
    support: [
      {
        id: "seed-support-user",
        role: "user",
        agentId: "support",
        text: "Ticket #2841 — a customer can't reset their password. Can you resolve it and reply to them?",
        createdAt: now - 22 * min,
      },
      {
        id: "seed-support-agent",
        role: "agent",
        agentId: "support",
        text: "On it. I've checked the account and reset the password flow. Here's where it stands:",
        checklist: [
          { id: "p1", label: "Reproduce the reset failure", status: "completed", detail: "Completed · 10:20 AM" },
          { id: "p2", label: "Fix the expired reset link", status: "completed", detail: "Completed · 10:24 AM" },
          { id: "p3", label: "Send the customer a new reset link", status: "completed", detail: "Completed · 10:26 AM" },
          { id: "p4", label: "Confirm the customer signed in", status: "in-progress", detail: "In progress · Waiting for customer" },
        ],
        taskId: "task-ticket-2841",
        createdAt: now - 21 * min,
      },
    ],
    research: [
      {
        id: "seed-research-user",
        role: "user",
        agentId: "research",
        text: "Please draft a reply to the client about the project timeline delay. Apologize and propose a new delivery date of Friday.",
        createdAt: now - 32 * min,
      },
      {
        id: "seed-research-agent",
        role: "agent",
        agentId: "research",
        text: "Here's a draft reply for you:",
        draft: {
          subject: "Update on Project Timeline",
          body: "Hi [Client Name],\n\nThank you for your patience regarding the current project. We want to sincerely apologize for the delay in the timeline. After reassessing our remaining deliverables, we will need to adjust the delivery date to ensure we meet the quality and thoroughness you expect.\n\nWe are now targeting Friday for the new delivery. Our team is finalizing the final review and we will share the completed package with you by end of day on Friday.\n\nWe appreciate your understanding and we're committed to delivering a thorough result. Please let me know if this revised date works for you or if you would like to discuss further.\n\nBest regards,\nThe Zamil Team",
          status: "pending",
        },
        createdAt: now - 31 * min,
      },
    ],
    coder: [
      {
        id: "seed-coder-user",
        role: "user",
        agentId: "coder",
        text: "Deploy patch v3.2.1 to staging and run the full test suite first.",
        createdAt: now - 42 * min,
      },
      {
        id: "seed-coder-agent",
        role: "agent",
        agentId: "coder",
        text: "Deploying patch v3.2.1 to staging. Full test suite first — here's the run:",
        checklist: [
          { id: "c1", label: "Run unit tests", status: "completed", detail: "Completed · 10:02 AM" },
          { id: "c2", label: "Run integration tests", status: "completed", detail: "Completed · 10:06 AM" },
          { id: "c3", label: "Build staging image", status: "completed", detail: "Completed · 10:09 AM" },
          { id: "c4", label: "Deploy to staging", status: "completed", detail: "Completed · 10:11 AM" },
          { id: "c5", label: "Smoke test staging", status: "in-progress", detail: "In progress · Estimating 2 min" },
        ],
        taskId: "task-patch-321",
        createdAt: now - 41 * min,
      },
    ],
  };
}

export function seedTasks(): AgentTask[] {
  return [
    {
      id: "task-sales-report",
      agentId: "sales",
      title: "Weekly Sales Report",
      status: "in-progress",
      progress: 40,
      stepsDone: 2,
      stepsTotal: 5,
      steps: [
        { id: "s1", label: "Collect recent sales data", status: "completed", detail: "Completed · 10:42 AM" },
        { id: "s2", label: "Analyze US revenue", status: "completed", detail: "Completed · 10:45 AM" },
        { id: "s3", label: "Analyze EMEA revenue", status: "in-progress", detail: "In progress · Estimating 3 min" },
        { id: "s4", label: "Summarize top customers", status: "pending", detail: "Pending" },
        { id: "s5", label: "Draft insights & key trends", status: "pending", detail: "Pending" },
      ],
      estimate: "~5 minutes",
      createdAt: now - 7 * min,
    },
    {
      id: "task-ticket-2841",
      agentId: "support",
      title: "Resolve ticket #2841",
      status: "in-progress",
      progress: 75,
      stepsDone: 3,
      stepsTotal: 4,
      steps: [
        { id: "p1", label: "Reproduce the reset failure", status: "completed", detail: "Completed · 10:20 AM" },
        { id: "p2", label: "Fix the expired reset link", status: "completed", detail: "Completed · 10:24 AM" },
        { id: "p3", label: "Send the customer a new reset link", status: "completed", detail: "Completed · 10:26 AM" },
        { id: "p4", label: "Confirm the customer signed in", status: "in-progress", detail: "In progress · Waiting for customer" },
      ],
      estimate: "When the customer replies",
      hold: true,
      createdAt: now - 21 * min,
    },
    {
      id: "task-trends-q4",
      agentId: "research",
      title: "Q4 Market Trends insights doc",
      status: "completed",
      progress: 100,
      stepsDone: 4,
      stepsTotal: 4,
      steps: [
        { id: "r1", label: "Scan the latest market sources", status: "completed", detail: "Completed · 10:31 AM" },
        { id: "r2", label: "Compare trends across regions", status: "completed", detail: "Completed · 10:34 AM" },
        { id: "r3", label: "Summarize the key findings", status: "completed", detail: "Completed · 10:36 AM" },
        { id: "r4", label: "Draft the insights doc", status: "completed", detail: "Completed · 10:38 AM" },
      ],
      createdAt: now - 6 * min,
    },
    {
      id: "task-patch-321",
      agentId: "coder",
      title: "Deploy patch v3.2.1 to staging",
      status: "in-progress",
      progress: 80,
      stepsDone: 4,
      stepsTotal: 5,
      steps: [
        { id: "c1", label: "Run unit tests", status: "completed", detail: "Completed · 10:02 AM" },
        { id: "c2", label: "Run integration tests", status: "completed", detail: "Completed · 10:06 AM" },
        { id: "c3", label: "Build staging image", status: "completed", detail: "Completed · 10:09 AM" },
        { id: "c4", label: "Deploy to staging", status: "completed", detail: "Completed · 10:11 AM" },
        { id: "c5", label: "Smoke test staging", status: "in-progress", detail: "In progress · Estimating 2 min" },
      ],
      estimate: "~2 minutes",
      createdAt: now - 41 * min,
    },
  ];
}

export function seedActivity(): ActivityItem[] {
  return [
    { id: "act-1", agentId: "support", text: "resolved ticket #2841", createdAt: now - 2 * min },
    { id: "act-2", agentId: "research", text: "published insights doc: Q4 Market Trends", createdAt: now - 6 * min },
    { id: "act-3", agentId: "coder", text: "deployed patch v3.2.1 to staging", createdAt: now - 12 * min },
  ];
}
