/** A reason a money-moving action must not run. */
export interface Block {
  code: "EMERGENCY_STOP" | "PAYEE_HELD";
  detail: string;
  event: "emergency_stop.refused" | "payee.payout_refused";
}
