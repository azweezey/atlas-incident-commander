export type Status = "succeeded" | "failed" | "pending" | "cancelled";
export interface PayoutRequest {
  beneficiaryId: string;
  amount: number;
  currency: string;
  reference: string;
  idempotencyKey: string;
}
export interface Payout extends PayoutRequest {
  id: string;
  status: Status;
  createdAt: string;
  failureReason?: string;
  /** Raw provider status, e.g. Airwallex SCHEDULED / PROCESSING / SENT / PAID. */
  providerStatus?: string;
  /** Provider failure code/type when the provider reports one. */
  failureCode?: string;
  /** True when the provider rejected a create as a duplicate request id and the existing transfer was returned. */
  providerDuplicate?: boolean;
}
/** Fixture or provider bank details. A change here is a payment-term change. */
export interface BankDetails {
  accountNumber?: string;
  routingNumber?: string;
  iban?: string;
  bic?: string;
  bankName?: string;
}
export interface Beneficiary {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  valid: boolean;
  /** Contacts already on file. A bank-detail change cannot replace these. */
  contacts?: { email?: string; phone?: string };
  /** Present for mock fixtures. Sandbox beneficiaries keep their details at the provider. */
  bank?: BankDetails;
}
export interface PaymentConnector {
  name: "airwallex" | "paypal";
  mode: "mock" | "sandbox";
  getPayout(id: string): Promise<Payout>;
  listPayouts(): Promise<Payout[]>;
  createPayout(req: PayoutRequest): Promise<Payout>;
  cancelPayout(id: string): Promise<Payout>;
  retryPayout(id: string): Promise<Payout>;
  getBeneficiary(id: string): Promise<Beneficiary>;
  updateBeneficiary?(
    id: string,
    patch: Partial<Beneficiary>,
  ): Promise<Beneficiary>;
  /** Mock fixtures only: store bank details a person has already confirmed. */
  applyConfirmedBank?(id: string, bank: BankDetails | undefined): Beneficiary;
}
