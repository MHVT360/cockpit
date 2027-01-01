export type NewPayment = {
  mandateId: string;
  amountCents: number;
  description: string;
  /** Sending the same key again returns the same payment, never a second one. */
  idempotencyKey: string;
};

export type NewRefund = {
  paymentId: string;
  /** Always the whole payment. */
  amountCents: number;
  idempotencyKey: string;
};

/** The GoCardless calls the app needs, so tests can replace them. */
export type PaymentGateway = {
  create(payment: NewPayment): Promise<{ id: string }>;
  /** The status as GoCardless names it. */
  status(paymentId: string): Promise<string | null>;
  refund(refund: NewRefund): Promise<{ id: string }>;
};

/**
 * True if GoCardless refused the payment, so it certainly does not exist. After
 * a timeout or a server error it may exist, and only a retry can tell.
 */
export function isRejected(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return (
    typeof code === "number" &&
    code >= 400 &&
    code < 500 &&
    code !== 408 &&
    code !== 429
  );
}
