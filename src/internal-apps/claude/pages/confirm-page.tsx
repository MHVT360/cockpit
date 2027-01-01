import { redirect } from "next/navigation";
import { getCurrentUser } from "@/db/user";
import { createMetadata } from "@/lib/metadata";
import { BookingNotice } from "../components/booking-notice";
import { ConfirmPlan } from "../components/confirm-plan";
import { PageTitle } from "../components/page-title";
import { getMyPlan, getPrices, getSettings } from "../db/queries";
import { quoteBooking } from "../lib/billing";
import { currentDay } from "../lib/clock";
import { bookingBlocker } from "../lib/eligibility";
import { bookingIsOpen } from "../lib/gocardless-gateway";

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
  const quote = quoteBooking(currentDay(), settings, prices);
  if (!quote) redirect("/claude");
  const plan = await getMyPlan(user.id);
  if (plan && plan.status !== "ended") redirect("/claude");
  const blocker = bookingBlocker(user);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageTitle title="Confirm your plan" />
      {blocker ? (
        <BookingNotice blocker={blocker} />
      ) : (
        <ConfirmPlan
          quote={quote}
          bookingOpen={bookingIsOpen(settings)}
          failedDebitFeeCents={settings.failedDebitFeeCents}
        />
      )}
    </div>
  );
}
