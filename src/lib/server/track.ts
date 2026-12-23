import { agentDb } from "./pi";

/** Count events for a user. Never throws and never holds anything up for long. */
export async function track(uid: string, events: string[]): Promise<void> {
  if (!events.length) return;
  try {
    await agentDb("track", { uid, events: events.slice(0, 20) }, AbortSignal.timeout(3_000));
  } catch {
    // Numbers for the dashboard are never worth an error.
  }
}
