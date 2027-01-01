import "server-only";

import { events, inngest } from "@/lib/inngest";

/** Sends waiting emails now. If this fails, the schedule sends them later. */
export async function requestClaudeEmails() {
  try {
    await inngest.send({ name: events.claudeEmailsDue.name, data: {} });
  } catch (error) {
    console.error("[claude] could not request emails", error);
  }
}
