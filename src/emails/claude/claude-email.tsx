import { Heading, Text } from "react-email";
import { EmailCta } from "@/emails/components/email-cta";
import { EmailDetailBlock } from "@/emails/components/email-detail-block";
import { EmailShell } from "@/emails/components/email-shell";

interface ClaudeEmailProps {
  title: string;
  greeting: string;
  paragraphs: string[];
  rows?: { label: string; value: string }[];
  cta: { label: string; href: string };
}

/** Layout of all emails from the Claude app. */
export const ClaudeEmail = ({
  title,
  greeting,
  paragraphs,
  rows,
  cta,
}: ClaudeEmailProps) => (
  <EmailShell preview={title} eyebrow="Claude" campaign="claude">
    <Heading className="mt-0 mb-[24px] p-0 font-bold text-[24px] text-[#1C1917]">
      {title}
    </Heading>
    {[greeting, ...paragraphs].map((text) => (
      <Text
        key={text}
        className="mt-0 mb-[16px] text-[15px] text-[#78716C] leading-[1.65]"
      >
        {text}
      </Text>
    ))}
    {rows ? <EmailDetailBlock rows={rows} /> : null}
    <EmailCta href={cta.href} label={cta.label} campaign="claude" />
  </EmailShell>
);

ClaudeEmail.PreviewProps = {
  title: "You booked Claude Standard",
  greeting: "Hi Sönke,",
  paragraphs: [
    "We debit the amount below through the direct debit you already use for your membership.",
    "Your bank usually needs about a week to confirm it. Then we set up your access and email you.",
  ],
  rows: [
    { label: "Amount", value: "11,00 €" },
    { label: "For", value: "1 to 28 February 2027" },
  ],
  cta: {
    label: "See my plan",
    href: "https://cockpit.start-berlin.com/claude",
  },
} satisfies ClaudeEmailProps;

export default ClaudeEmail;
