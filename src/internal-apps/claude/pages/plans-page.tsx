import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentUser } from "@/db/user";
import { createMetadata } from "@/lib/metadata";
import { BookingNotice } from "../components/booking-notice";
import { MyPlanView } from "../components/my-plan";
import { PageTitle } from "../components/page-title";
import { getMyPlan, getPrices, getSettings } from "../db/queries";
import {
  berlinToday,
  formatPeriod,
  ordinal,
  quoteBooking,
  quoteUpgrade,
} from "../lib/billing";
import { bookingBlocker, upgradeBlocker } from "../lib/eligibility";
import { bookingIsOpen } from "../lib/gocardless-gateway";
import { formatEuro } from "../lib/money";
import { claudeTiers, TIER_INFO } from "../lib/plans";

export const metadata = createMetadata({
  title: "Claude plan",
  description: "Book Claude at START Berlin’s nonprofit price.",
});

export default async function PlansPage() {
  const [user, prices, settings] = await Promise.all([
    getCurrentUser(),
    getPrices(),
    getSettings(),
  ]);
  if (!user) redirect("/auth");
  const plan = await getMyPlan(user.id);
  const today = berlinToday();
  if (plan && plan.status !== "ended")
    return (
      <MyPlanView
        plan={plan}
        today={today}
        accountEmail={user.email}
        upgrade={
          bookingIsOpen(settings) && upgradeBlocker(user, plan, today) === null
            ? quoteUpgrade(today, plan.term, settings, prices)
            : null
        }
      />
    );
  const quote = quoteBooking(today, settings, prices);
  const blocker = bookingBlocker(user);
  const steps = [
    {
      title: "Pay by direct debit",
      text: "We use the direct debit you already set up for your membership.",
    },
    {
      title: "Get access",
      text: "Once your bank confirms the payment, we set up your seat and email you.",
    },
    {
      title: "Change or cancel",
      text: `Upgrades start once your payment is confirmed. Downgrades and cancellations take effect on the ${ordinal(settings.billingDay)}.`,
    },
  ];

  return (
    <div className="space-y-6">
      <PageTitle
        title="Get Claude through START"
        description="As a member or Supporting Alumni you can book Claude at START Berlin’s nonprofit price. START makes no profit on it."
      />
      {plan?.endReason === "payment_failed" ? (
        <Alert>
          <AlertTitle>Your last payment did not go through</AlertTitle>
          <AlertDescription>
            Your bank did not pay it, so the plan did not start. You can book
            again. Please check first that your account has enough money.
          </AlertDescription>
        </Alert>
      ) : null}
      {blocker ? <BookingNotice blocker={blocker} /> : null}
      <section aria-label="Plans" className="grid gap-4 md:grid-cols-2">
        {claudeTiers.map((tier) => {
          const info = TIER_INFO[tier];
          return (
            <Card key={tier}>
              <CardContent className="flex h-full flex-col gap-5">
                <div>
                  <h2 className="text-lg font-bold">{info.name}</h2>
                  <p className="text-sm text-muted-foreground">
                    {info.summary}
                  </p>
                </div>
                {quote ? (
                  <p className="flex items-baseline gap-2">
                    <span className="text-4xl font-bold tabular-nums">
                      {formatEuro(quote.prices[tier].monthlyCents)}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      per month
                    </span>
                  </p>
                ) : (
                  <p className="text-sm font-medium">Price not set yet</p>
                )}
                <ul className="list-disc space-y-2 pl-5 text-sm">
                  {info.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
                {quote ? (
                  <div className="mt-auto space-y-2.5">
                    <Button
                      asChild
                      variant={tier === "standard" ? "default" : "outline"}
                      className="h-11 w-full"
                    >
                      <Link href={`/claude/confirm?plan=${tier}`}>
                        Choose {info.name}
                      </Link>
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      First payment {formatEuro(quote.prices[tier].firstCents)},
                      covers {formatPeriod(quote.covers)}
                    </p>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </section>
      <section className="space-y-4 border-t pt-6">
        <h2 className="text-sm font-bold">How it works</h2>
        <div className="grid gap-6 md:grid-cols-3">
          {steps.map((step) => (
            <div key={step.title}>
              <h3 className="text-sm font-semibold">{step.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
