import { redirect } from "next/navigation";
import { getCurrentUser } from "@/db/user";
import { createMetadata } from "@/lib/metadata";
import { BookingNotice } from "../components/booking-notice";
import { ConfirmPlan } from "../components/confirm-plan";
import { PageTitle } from "../components/page-title";
import { getPrices, getSettings } from "../db/queries";
import { berlinToday, quoteBooking } from "../lib/billing";
import { bookingBlocker } from "../lib/eligibility";

export const metadata = createMetadata({
  title: "Confirm your Claude plan",
  description: "Check the price and terms of your Claude plan.",
});

export default async function ConfirmPage() {
  const [user, prices, settings] = await Promise.all([
    getCurrentUser(),
    getPrices(),
    getSettings(),
  ]);
  if (!user) redirect("/auth");
  const quote = quoteBooking(berlinToday(), settings, prices);
  if (!quote) redirect("/claude");
  const blocker = bookingBlocker(user);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageTitle title="Confirm your plan" />
      {blocker ? (
        <BookingNotice blocker={blocker} />
      ) : (
        <ConfirmPlan
          quote={quote}
          failedDebitFeeCents={settings.failedDebitFeeCents}
        />
      )}
    </div>
  );
}
