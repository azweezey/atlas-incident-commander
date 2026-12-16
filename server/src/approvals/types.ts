import type { Intent } from "../policy/engine.js";
import type { Action } from "../policy/engine.js";
import type { TermBinding } from "./terms.js";
import type { IdentityMethod } from "./identity.js";

export interface ApprovalVote {
  id: string;
  display: string;
  method: IdentityMethod;
  role: string;
  note: string;
  at: string;
  termsHash: string;
}

export interface Approval {
  id: string;
  incidentId: string;
  connector: string;
  action: Action;
  intent?: Intent;
  status: "pending" | "approved" | "denied" | "held";
  createdAt: string;
  approver?: string;
  note?: string;
  outcome?: string;
  requestedBy: string;
  requiredApprovals: number;
  tier: string;
  votes: ApprovalVote[];
  binding: TermBinding;
}
