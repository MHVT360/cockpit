import "server-only";

import type { PaymentCurrency } from "gocardless-nodejs/types";
import { env } from "@/env";
import { gocardless } from "@/lib/gocardless/client";
import type { PaymentGateway } from "./gateway";
import type { ClaudeSettings } from "./settings";

const TIMEOUT_MS = 20_000;

function withTimeout<T>(call: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([
    call,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("GoCardless did not answer in time.")),
        TIMEOUT_MS,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

const goCardlessGateway: PaymentGateway = {
  async create({ mandateId, amountCents, description, idempotencyKey }) {
    const payment = await withTimeout(
      gocardless.payments.create(
        {
          amount: String(amountCents),
          currency: "EUR" as PaymentCurrency,
          description,
          metadata: { claude_charge_id: idempotencyKey },
          links: { mandate: mandateId },
        },
        idempotencyKey,
      ),
    );
    if (!payment.id) throw new Error("GoCardless did not return a payment id");
    return { id: payment.id };
  },
  async status(paymentId) {
    const payment = await withTimeout(gocardless.payments.find(paymentId));
    return payment.status ?? null;
  },
  async refund({ paymentId, amountCents, idempotencyKey }) {
    const refund = await withTimeout(
      gocardless.refunds.create(
        {
          amount: String(amountCents),
          total_amount_confirmation: String(amountCents),
          metadata: { claude_refund: idempotencyKey },
          links: { payment: paymentId },
        },
        idempotencyKey,
      ),
    );
    if (!refund.id) throw new Error("GoCardless did not return a refund id");
    return { id: refund.id };
  },
};

/** Debits nobody. Payments move only through the buttons on the seats page. */
const simulatedGateway: PaymentGateway = {
  create: async ({ idempotencyKey }) => ({ id: `SIM_${idempotencyKey}` }),
  status: async () => null,
  refund: async ({ idempotencyKey }) => ({ id: `SIM_${idempotencyKey}` }),
};

export type PaymentMode = "simulated" | "sandbox" | "live" | "missing_key";

export function paymentMode(): PaymentMode {
  if (env.SIMULATE_CLAUDE_PAYMENTS) return "simulated";
  return env.GOCARDLESS_API_KEY ? env.GOCARDLESS_ENVIRONMENT : "missing_key";
}

export function paymentGateway(): PaymentGateway {
  return env.SIMULATE_CLAUDE_PAYMENTS ? simulatedGateway : goCardlessGateway;
}

export function bookingIsOpen(settings: ClaudeSettings) {
  return settings.debitsEnabled && paymentMode() !== "missing_key";
}
