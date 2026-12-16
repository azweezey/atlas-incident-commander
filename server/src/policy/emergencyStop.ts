/**
 * Global emergency stop. Money-moving actions are refused while it is engaged.
 * Read-only inspection is not a money-moving action.
 *
 * The placement — ask at the start of execution and again immediately before the
 * provider create — follows Purser (MIT), Copyright (c) 2026 Max Geurtsen,
 * src/policy/emergencyStop.ts — https://github.com/agamemnon-coder/x402-business-agents
 * See THIRD_PARTY_NOTICES.md.
 *
 * A global stop that refuses payments is also the shape of Warrant's kill switch.
 * Warrant has no license, so none of its code is copied. This file is original.
 */
import type { EmergencyRecord, SafeguardStore } from "../approvals/store.js";

export const STOP_CODE = "EMERGENCY_STOP";
export const STOP_DETAIL = "emergency stop is engaged; no money moves until it is released";

export class EmergencyStop {
  constructor(private store: SafeguardStore) {}
  get engaged() {
    return this.store.data.emergency.engaged === true;
  }
  state(): EmergencyRecord {
    return { ...this.store.data.emergency };
  }
  /** Why a money-moving action must not run, or null when the stop is off. */
  blockDetail(): string | null {
    return this.engaged ? STOP_DETAIL : null;
  }
  mark(engaged: boolean, by: string, reason: string, at: string) {
    this.store.data.emergency = { engaged, by, reason, at };
    this.store.save();
    return this.state();
  }
}
