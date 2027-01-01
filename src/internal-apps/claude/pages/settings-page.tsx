import { redirect } from "next/navigation";
import { createMetadata } from "@/lib/metadata";
import { can } from "@/lib/permissions/server";
import { PageTitle } from "../components/page-title";
import { SettingsForm } from "../components/settings-form";
import { getSettings } from "../db/queries";
import { currentDay } from "../lib/clock";
import { paymentMode } from "../lib/gocardless-gateway";
import { decimalInput } from "../lib/money";

export const metadata = createMetadata({
  title: "Claude settings",
  description: "Billing day and deadlines for Claude plans.",
});

export default async function SettingsPage() {
  if (!(await can("apps.claude.manage"))) redirect("/claude");
  const [canEdit, settings] = await Promise.all([
    can("apps.claude.prices.manage"),
    getSettings(),
  ]);
  return (
    <div className="space-y-6">
      <PageTitle
        title="Settings"
        description="Billing day and deadlines for all Claude plans."
      />
      <SettingsForm
        canEdit={canEdit}
        today={currentDay()}
        mode={paymentMode()}
        defaults={{
          billingDay: String(settings.billingDay),
          changeCutoffDays: String(settings.changeCutoffDays),
          debitLeadDays: String(settings.debitLeadDays),
          failedDebitFee: decimalInput(settings.failedDebitFeeCents / 100, 2),
          noticeDays: String(settings.noticeDays),
          reviewDays: String(settings.reviewDays),
          keepAfterLeaving: settings.keepAfterLeaving,
          debitsEnabled: settings.debitsEnabled,
          openToMembers: settings.openToMembers,
        }}
      />
    </div>
  );
}
