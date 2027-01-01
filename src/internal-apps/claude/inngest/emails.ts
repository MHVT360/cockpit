import "server-only";

import { getAllUserAuthorities } from "@/db/authority";
import { env } from "@/env";
import { sendEmail } from "@/lib/email";
import { events, inngest } from "@/lib/inngest";
import { claudeStore } from "../db/live-store";
import { getUsersEmails } from "../db/queries";
import { composeEmail } from "../lib/compose-email";
import { taskRecipients } from "../lib/recipients";

export const claudeEmails = inngest.createFunction(
  {
    id: "claude-emails",
    name: "Claude emails",
    triggers: [
      { event: events.claudeEmailsDue.name },
      // Reminders for a later day, and anything an earlier run missed.
      { cron: "TZ=Europe/Berlin 0 8,16 * * *" },
    ],
    // Two runs at once could send the same email twice.
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const due = await step.run("find-due-emails", () =>
      claudeStore().dueEmails(),
    );
    if (due.length === 0) return { sent: 0 };
    const admins = await step.run("find-admins", async () =>
      getUsersEmails(taskRecipients(await getAllUserAuthorities())),
    );
    let sent = 0;
    for (const email of due) {
      const message = composeEmail(email, env.NEXT_PUBLIC_COCKPIT_URL);
      const to = message?.toAdmins
        ? admins
        : email.member?.email
          ? [email.member.email]
          : [];
      if (message && to.length > 0) {
        await step.run(`send-${email.id}`, () =>
          sendEmail({
            from: "START Berlin <no-reply@notification.cockpit.start-berlin.com>",
            to,
            subject:
              (process.env.VERCEL_ENV === "preview" ? "[Staging] " : "") +
              message.subject,
            react: message.react,
            userId: message.toAdmins ? undefined : email.member?.id,
            emailType: `claude_${email.kind}`,
          }),
        );
        sent++;
      } else if (message) {
        // Keep it for the next run: nobody can receive it yet.
        console.error(`[claude] no recipient for email ${email.id}`);
        continue;
      }
      await step.run(`mark-${email.id}`, async () => {
        await claudeStore().markEmailSent(email.id);
      });
    }
    return { sent };
  },
);
