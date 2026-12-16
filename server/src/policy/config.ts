export const policyConfig = {
  autoLimit: 500,
  approvalLimit: 5000,
  hardCap: 10000,
  /** At or above this amount, money movement needs two different approvers. */
  fourEyesLimit: 2500,
  /** Queued approvals expire after this long and are refused as stale. */
  approvalTtlMs: 24 * 60 * 60 * 1000,
  windowMs: 24 * 60 * 60 * 1000,
  allowedBeneficiaries: ["vendor-acme", "vendor-bad"],
  currency: "USD",
};
