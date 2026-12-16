import { randomUUID } from "node:crypto";
import type { Action, Intent } from "../policy/engine.js";
import { policyConfig } from "../policy/config.js";
import type { Beneficiary } from "../connectors/types.js";
import type { Approval } from "./types.js";
import { SafeguardStore } from "./store.js";
import { bindTerms, recheckTerms, staleOutcome, beneficiaryFingerprint, type LiveTerms } from "./terms.js";
import { resolveApprover } from "./identity.js";
import { check, type ApprovalRequirement } from "./fourEyes.js";
import { requirementForAction } from "./fourEyes.js";
import type { Block } from "../policy/guards.js";

export type { Approval } from "./types.js";

export interface EnqueueOptions {
  evidence?: string;
  beneficiary?: Beneficiary | null;
  requestedBy?: string;
  now?: number;
  ttlMs?: number;
}

export interface DecideContext {
  token?: string;
  now?: number;
  live?: LiveTerms;
  blockReason?: (approval: Approval) => Promise<Block | null> | Block | null;
}

export class ApprovalQueue {
  /** Set by Commander so a new approval cannot skip an active bank-detail hold. */
  isBeneficiaryHeld?: (beneficiaryId: string | undefined) => boolean;
  /** Money-movement gate used when a caller does not pass its own, including Kit 11. */
  defaultBlockReason?: DecideContext["blockReason"];
  constructor(
    private store: SafeguardStore,
    private secret: string,
  ) {}
  get items(): Approval[] {
    return this.store.data.approvals;
  }
  set items(next: Approval[]) {
    this.store.data.approvals = next;
    this.store.save();
  }
  private save() {
    this.store.save();
  }
  enqueue(
    incidentId: string,
    connector: string,
    action: Action,
    intent?: Intent,
    options: EnqueueOptions = {},
  ) {
    const existing = this.items.find(
      (a) =>
        a.incidentId === incidentId &&
        a.action.idempotencyKey === action.idempotencyKey &&
        a.action.type === action.type,
    );
    if (existing) return existing;
    const now = options.now ?? Date.now();
    const ttl = options.ttlMs ?? policyConfig.approvalTtlMs;
    const req = requirementForAction(action, policyConfig.fourEyesLimit);
    const evidence = options.evidence ?? "";
    const beneficiary =
      options.beneficiary === undefined || options.beneficiary === null
        ? null
        : beneficiaryFingerprint(options.beneficiary);
    const binding = bindTerms(
      {
        action,
        intent: intent ?? null,
        evidence,
        beneficiary,
        nonce: randomUUID(),
        expiresAt: new Date(now + ttl).toISOString(),
      },
      this.secret,
    );
    const approval: Approval = {
      id: randomUUID(),
      incidentId,
      connector,
      action: { ...action },
      intent,
      status: "pending",
      createdAt: new Date(now).toISOString(),
      requestedBy: options.requestedBy?.trim() || "atlas-agent",
      requiredApprovals: req.approvalsRequired,
      tier: req.tier,
      votes: [],
      binding,
    };
    if (this.isBeneficiaryHeld?.(approval.action.beneficiaryId)) {
      approval.status = "held";
      approval.outcome = "Held: beneficiary bank details are unconfirmed";
    }
    this.items.push(approval);
    this.save();
    return approval;
  }
  holdBeneficiary(beneficiaryId: string, reason: string) {
    let changed = false;
    for (const approval of this.items) {
      if (approval.status === "pending" && approval.action.beneficiaryId === beneficiaryId) {
        approval.status = "held";
        approval.outcome = "Held: " + reason;
        changed = true;
      }
    }
    if (changed) this.save();
  }
  async decide(
    id: string,
    approve: boolean,
    approver: string,
    note: string,
    execute: (a: Approval) => Promise<string>,
    record: (a: Approval) => void,
    ctx: DecideContext = {},
  ) {
    const approval = this.items.find((a) => a.id === id);
    if (!approval) throw new Error("Approval not found");
    if (approval.status === "held") throw new Error("Approval is held pending beneficiary confirmation");
    if (approval.status !== "pending") throw new Error("Approval already decided");
    const identity = resolveApprover(approver, ctx.token);
    approval.note = note;
    if (!approve) {
      approval.approver = identity.display;
      approval.status = "denied";
      approval.outcome = "Denied by operator";
      this.save();
      record(approval);
      return approval;
    }
    const live: LiveTerms = ctx.live ?? {
      action: approval.action,
      intent: approval.intent ?? null,
      evidence: approval.binding.evidence,
      beneficiary: approval.binding.beneficiary,
    };
    const fresh = recheckTerms(approval.binding, live, this.secret, ctx.now ?? Date.now());
    if (!fresh.ok) {
      approval.approver = identity.display;
      approval.status = "denied";
      approval.outcome = staleOutcome(fresh.reasons);
      this.save();
      record(approval);
      return approval;
    }
    const requirement: ApprovalRequirement = {
      tier: approval.tier,
      approvalsRequired: approval.requiredApprovals,
      roles: ["operator"],
      distinctPeople: approval.requiredApprovals > 1,
    };
    const trial = check(
      requirement,
      [
        ...approval.votes.map((v) => ({ approver: v.display, role: v.role, termsDigest: v.termsHash })),
        { approver: identity.display, role: "operator", termsDigest: approval.binding.termsHash },
      ],
      approval.requestedBy,
      approval.binding.termsHash,
    );
    const rejected = trial.problems.filter((p) => !p.startsWith("tier "));
    if (rejected.length) throw new Error(rejected[0]);
    approval.votes.push({
      id: identity.id,
      display: identity.display,
      method: identity.method,
      role: "operator",
      note,
      at: new Date(ctx.now ?? Date.now()).toISOString(),
      termsHash: approval.binding.termsHash,
    });
    approval.approver = approval.votes.map((v) => v.display).join(" + ");
    if (!trial.ok) {
      approval.outcome = `Awaiting approver ${approval.votes.length + 1} of ${approval.requiredApprovals}`;
      this.save();
      return approval;
    }
    const blockReason = ctx.blockReason ?? this.defaultBlockReason;
    const block = blockReason ? await blockReason(approval) : null;
    if (block) {
      approval.status = "denied";
      approval.outcome = `Blocked: ${block.code}: ${block.detail}`;
      this.save();
      record(approval);
      return approval;
    }
    approval.outcome = await execute(approval);
    approval.status = approval.outcome.startsWith("Blocked") || approval.outcome.startsWith("Held:") ? "denied" : "approved";
    this.save();
    record(approval);
    return approval;
  }
}
