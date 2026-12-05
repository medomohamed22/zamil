import type { AgentId } from "../agents";
import type { AgentReply } from "./meta";

const DRAFT_WORDS = ["draft", "reply", "email", "write", "apolog", "client", "letter", "message to"];

/**
 * Deterministic local demo generator.
 * Used when no Meta API key is configured, or when the live call fails.
 * Replies are canned per agent — they never pretend to be live.
 */
export function generateLocalDemo(agentId: AgentId, userText: string): AgentReply {
  const lower = userText.toLowerCase();
  const wantsDraft = DRAFT_WORDS.some((w) => lower.includes(w));

  if (wantsDraft) {
    return draftFor(agentId, userText);
  }
  return checklistFor(agentId);
}

function checklistFor(agentId: AgentId): AgentReply {
  switch (agentId) {
    case "sales":
      return {
        text: "Got it. I'm on it — here's the plan for your request:",
        checklist: [
          { label: "Collect recent sales data", status: "completed" },
          { label: "Analyze revenue by region", status: "in-progress" },
          { label: "Identify top customers", status: "pending" },
          { label: "Draft insights & key trends", status: "pending" },
        ],
      };
    case "support":
      return {
        text: "On it. I've started working on this ticket — here's where it stands:",
        checklist: [
          { label: "Reproduce the reported issue", status: "completed" },
          { label: "Apply the fix", status: "in-progress" },
          { label: "Reply to the customer", status: "pending" },
          { label: "Confirm the customer is unblocked", status: "pending" },
        ],
      };
    case "research":
      return {
        text: "Looking into it. Here's the research plan:",
        checklist: [
          { label: "Scan the latest market sources", status: "completed" },
          { label: "Compare trends across regions", status: "in-progress" },
          { label: "Summarize the key findings", status: "pending" },
          { label: "Draft the insights doc", status: "pending" },
        ],
      };
    case "coder":
      return {
        text: "Working on it. Here's the run for this change:",
        checklist: [
          { label: "Write the change", status: "completed" },
          { label: "Run unit tests", status: "in-progress" },
          { label: "Run integration tests", status: "pending" },
          { label: "Deploy to staging", status: "pending" },
        ],
      };
  }
}

function draftFor(agentId: AgentId, userText: string): AgentReply {
  const topic = userText.length > 80 ? `${userText.slice(0, 77)}…` : userText;
  switch (agentId) {
    case "sales":
      return {
        text: "Here's a draft reply for you:",
        draft: {
          subject: "Your sales report is on the way",
          body:
            "Hi [Client Name],\n\nThank you for your message. We're preparing the latest sales figures for you and will share the full report shortly, including revenue by region and the top-performing products.\n\nIf there's a specific metric you'd like us to highlight, just let us know.\n\nBest regards,\nThe Zamil Team",
        },
      };
    case "support":
      return {
        text: "Here's a draft reply for you:",
        draft: {
          subject: "Re: Your support request",
          body:
            "Hi [Customer Name],\n\nThank you for reaching out, and I'm sorry for the trouble. We've identified the issue and are working on a fix now.\n\nWe'll update you as soon as it's resolved. If anything is still blocked in the meantime, reply to this email and we'll pick it up right away.\n\nBest regards,\nThe Zamil Support Team",
        },
      };
    case "research":
      return {
        text: "Here's a draft reply for you:",
        draft: {
          subject: "Update on Project Timeline",
          body:
            "Hi [Client Name],\n\nThank you for your patience regarding the current project. We want to sincerely apologize for the delay in the timeline. After reassessing our remaining deliverables, we will need to adjust the delivery date to ensure we meet the quality and thoroughness you expect.\n\nWe are now targeting Friday for the new delivery. Our team is finalizing the final review and we will share the completed package with you by end of day on Friday.\n\nWe appreciate your understanding and we're committed to delivering a thorough result. Please let me know if this revised date works for you or if you would like to discuss further.\n\nBest regards,\nThe Zamil Team",
        },
      };
    case "coder":
      return {
        text: "Here's a draft update for the team:",
        draft: {
          subject: "Deploy update: patch in progress",
          body:
            "Hi team,\n\nA quick update on the deploy: the patch is being prepared and tested now. The test suite is running, and we'll deploy to staging once it's green.\n\nTopic: " +
            topic +
            "\n\nI'll share the staging link as soon as the deploy completes.\n\nBest regards,\nCoder Bot",
        },
      };
  }
}
