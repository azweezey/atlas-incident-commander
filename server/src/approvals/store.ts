import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import type { Approval } from "./types.js";
import type { HoldRecord } from "../policy/payeeHold.js";

export interface EmergencyRecord {
  engaged: boolean;
  by?: string;
  reason?: string;
  at?: string;
}

export interface SafeguardState {
  version: 1;
  approvals: Approval[];
  emergency: EmergencyRecord;
  holds: HoldRecord[];
}

export function emptyState(): SafeguardState {
  return { version: 1, approvals: [], emergency: { engaged: false }, holds: [] };
}

/** JSON file beside the audit log. Holds confirmation codes; do not commit it. */
export class SafeguardStore {
  data: SafeguardState;
  constructor(public path: string) {
    this.data = this.load();
  }
  private load(): SafeguardState {
    if (!existsSync(this.path)) return emptyState();
    const text = readFileSync(this.path, "utf8").trim();
    if (!text) return emptyState();
    let parsed: SafeguardState;
    try {
      parsed = JSON.parse(text) as SafeguardState;
    } catch {
      throw new Error("Safeguard state is unreadable; refusing to start");
    }
    if (parsed.version !== 1 || !Array.isArray(parsed.approvals) || !Array.isArray(parsed.holds))
      throw new Error("Safeguard state version is not supported; refusing to start");
    if (!parsed.emergency) parsed.emergency = { engaged: false };
    return parsed;
  }
  save() {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = this.path + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.data));
    renameSync(tmp, this.path);
  }
}
