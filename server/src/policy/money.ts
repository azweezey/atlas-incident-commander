/** Actions that move money. Inspect and repair record a task; they do not pay. */
export function isMoneyMoving(action: { type?: string } | undefined): boolean {
  switch (action?.type) {
    case "create":
    case "retry":
    case "purchase":
    case "x402.pay_licence":
    case "x402.refund":
    case "x402.move_earnings":
    case "x402.purchase":
      return true;
    default:
      return false;
  }
}
