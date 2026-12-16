/**
 * How many different people must approve.
 *
 * Ported from VENTHORA (MIT), Copyright (c) 2026 VENTHORA contributors,
 * src/venthora/proofcore/approvals.py — https://github.com/syehsyoh-dokling/VENTHORA
 * The tier walk and the vote check follow that module: the last matching tier wins,
 * the requester never counts, and the same person twice counts once.
 *
 * The amount threshold for two people is the idea in Purser (MIT), Copyright (c) 2026
 * Max Geurtsen, src/policy/fourEyes.ts — https://github.com/agamemnon-coder/x402-business-agents
 * See THIRD_PARTY_NOTICES.md.
 *
 * Atlas has one operator role. It does not keep a finance-role directory, so the
 * ported role gate accepts the single role "operator".
 */
import { personKey } from "./identity.js";
import { isMoneyMoving } from "../policy/money.js";

export interface ApprovalTier {
  name: string;
  minAmount?: number;
  reasons?: string[];
  approvalsRequired: number;
  roles: string[];
}

export interface ApprovalRequirement {
  tier: string;
  approvalsRequired: number;
  roles: string[];
  distinctPeople: boolean;
}

export interface CountedVote {
  approver: string;
  role: string;
  termsDigest?: string;
}

/** Last matching tier wins. No matching tier: one approver from the default roles. */
export function requirement(input: {
  tiers: ApprovalTier[];
  amount: number | null;
  reasons: string[];
  defaultRoles?: string[];
}): ApprovalRequirement {
  const reasons = new Set(input.reasons);
  const matching = input.tiers
    .map((tier, index) => ({ tier, index }))
    .filter(({ tier }) => {
      const byAmount = tier.minAmount !== undefined && input.amount !== null && input.amount >= tier.minAmount;
      const byReason = (tier.reasons ?? []).some((r) => reasons.has(r));
      return byAmount || byReason;
    });
  if (matching.length) {
    const tier = matching[matching.length - 1].tier;
    return {
      tier: tier.name,
      approvalsRequired: tier.approvalsRequired,
      roles: [...tier.roles],
      distinctPeople: tier.approvalsRequired > 1,
    };
  }
  return {
    tier: "default",
    approvalsRequired: 1,
    roles: [...(input.defaultRoles ?? ["operator"])],
    distinctPeople: false,
  };
}

export interface VoteCheck {
  ok: boolean;
  problems: string[];
  approvedBy: string[];
  required: number;
}

/**
 * Which votes count. A wrong role, a terms mismatch, the requester, or a repeat
 * person is reported and not counted. Fewer distinct people than the tier requires
 * is not ok.
 */
export function check(
  req: ApprovalRequirement | null,
  votes: CountedVote[],
  requestedBy: string | null,
  termsDigest: string | null,
  bookApprovers: { name: string; role: string }[] = [],
): VoteCheck {
  if (!req) return { ok: true, problems: [], approvedBy: [], required: 0 };
  const problems: string[] = [];
  const counted = new Map<string, string>();
  const allowed = new Set(bookApprovers.map((b) => `${personKey(b.name)}|${b.role}`));
  for (const vote of votes) {
    const who = vote.approver;
    if (!req.roles.includes(vote.role)) {
      problems.push(`role '${vote.role}' of ${who} may not approve this tier; allowed: ${req.roles.join(", ")}`);
      continue;
    }
    if (allowed.size && !allowed.has(`${personKey(who)}|${vote.role}`)) {
      problems.push(`${who} (${vote.role}) is not an approver of this book`);
      continue;
    }
    if (termsDigest && vote.termsDigest && vote.termsDigest !== termsDigest) {
      problems.push(`the approval by ${who} was given on different terms (amount, counterparty or evidence changed)`);
      continue;
    }
    if (requestedBy && personKey(who) === personKey(requestedBy)) {
      problems.push(`${who} requested this action and may not approve it`);
      continue;
    }
    if (counted.has(personKey(who))) {
      problems.push(`${who} approved twice; one person counts once`);
      continue;
    }
    counted.set(personKey(who), String(who));
  }
  const need = req.approvalsRequired;
  if (counted.size < need) {
    problems.push(
      `tier '${req.tier}' needs ${need} approval(s) from ${need} different ${need > 1 ? "people" : "person"} (${req.roles.join(", ")}); ${counted.size} valid`,
    );
  }
  return { ok: counted.size >= need, problems, approvedBy: [...counted.values()], required: need };
}

export function atlasTiers(fourEyesLimit: number): ApprovalTier[] {
  return [
    { name: "standard", minAmount: 0, approvalsRequired: 1, roles: ["operator"] },
    { name: "high-value", minAmount: fourEyesLimit, approvalsRequired: 2, roles: ["operator"] },
    { name: "payee-change", reasons: ["payee_change"], approvalsRequired: 2, roles: ["operator"] },
  ];
}

/** Requirement stored on an Atlas approval when it is queued. */
export function requirementForAction(
  action: { type?: string; amount?: number },
  fourEyesLimit: number,
): ApprovalRequirement {
  if (action.type === "payee_change") {
    return requirement({
      tiers: atlasTiers(fourEyesLimit),
      amount: typeof action.amount === "number" ? action.amount : 0,
      reasons: ["payee_change"],
    });
  }
  if (!isMoneyMoving(action)) {
    return { tier: "not-money", approvalsRequired: 1, roles: ["operator"], distinctPeople: false };
  }
  return requirement({
    tiers: atlasTiers(fourEyesLimit),
    amount: typeof action.amount === "number" ? action.amount : null,
    reasons: ["payment"],
  });
}
