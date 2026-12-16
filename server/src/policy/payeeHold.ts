/**
 * Beneficiary bank-detail change hold.
 *
 * A new account is not paid until a person confirms it through a contact that was
 * already on file. Untrusted text can add a hold and cannot release one or edit
 * the payee. That split follows Horos (MIT), Copyright (c) 2026 cassxbt,
 * src/email.ts and src/policy.ts — https://github.com/Cassxbt/horos
 * and Purser (MIT), Copyright (c) 2026 Max Geurtsen, src/policy/payeeChange.ts
 * (request, then confirmation on a contact already held, before the account is used) —
 * https://github.com/agamemnon-coder/x402-business-agents
 * See THIRD_PARTY_NOTICES.md.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { BankDetails, Beneficiary } from "../connectors/types.js";
import { beneficiaryFingerprint, normalizeBank } from "../approvals/terms.js";
import { canonicalJson } from "../approvals/canonical.js";

export interface OnFileContacts {
  email?: string;
  phone?: string;
}

export interface HoldRecord {
  beneficiaryId: string;
  reason: "bank_details_changed" | "untrusted_redirect";
  status: "held" | "cleared";
  contactsOnFile: OnFileContacts;
  proposedBank?: BankDetails | null;
  previousFingerprint: string;
  /** Stand-in for the message sent to the contact on file. Not returned by the HTTP API. */
  code: string;
  requestedBy: string;
  at: string;
  signals?: string[];
}

export function contactsOnFile(beneficiary: Beneficiary): OnFileContacts {
  const email = (beneficiary.contacts?.email || beneficiary.email || "").trim().toLowerCase();
  const phone = (beneficiary.contacts?.phone || beneficiary.phone || "").replace(/[^\d+]/g, "");
  const out: OnFileContacts = {};
  if (email) out.email = email;
  if (phone) out.phone = phone;
  return out;
}

export function sameContact(supplied: string, contacts: OnFileContacts): boolean {
  const raw = supplied.normalize("NFKC").trim();
  if (!raw) return false;
  const email = raw.toLowerCase();
  const phone = raw.replace(/[^\d+]/g, "");
  if (contacts.email && email === contacts.email) return true;
  if (contacts.phone && phone && phone === contacts.phone) return true;
  return false;
}

function codesMatch(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

export function newConfirmationCode(): string {
  return randomBytes(4).toString("hex");
}

export class PayeeHolds {
  constructor(private holds: { get: () => HoldRecord[]; set: (next: HoldRecord[]) => void }) {}
  list() {
    return this.holds.get();
  }
  active(beneficiaryId: string): HoldRecord | undefined {
    return this.holds.get().find((h) => h.beneficiaryId === beneficiaryId && h.status === "held");
  }
  isHeld(beneficiaryId: string | undefined): boolean {
    return Boolean(beneficiaryId && this.active(beneficiaryId));
  }
  /**
   * Record a proposed bank-detail change and hold the beneficiary.
   * Does not write the new details onto the beneficiary.
   */
  requestChange(beneficiary: Beneficiary, proposed: BankDetails, requestedBy: string, now = new Date()): HoldRecord {
    const contacts = contactsOnFile(beneficiary);
    if (!contacts.email && !contacts.phone)
      throw new Error("No contact on file for this beneficiary; refusing the bank-detail change");
    const next = normalizeBank(proposed);
    const previous = normalizeBank(beneficiary.bank);
    if (!next) throw new Error("Bank details are empty");
    if (canonicalJson(next) === canonicalJson(previous))
      throw new Error("These bank details are already on file");
    const hold: HoldRecord = {
      beneficiaryId: beneficiary.id,
      reason: "bank_details_changed",
      status: "held",
      contactsOnFile: contacts,
      proposedBank: next,
      previousFingerprint: beneficiaryFingerprint(beneficiary),
      code: newConfirmationCode(),
      requestedBy,
      at: now.toISOString(),
    };
    this.put(hold);
    return hold;
  }
  /** Untrusted text may only create a hold. It cannot replace a hold or attach new bank details. */
  holdFromUntrusted(beneficiary: Beneficiary, signals: string[], now = new Date()): HoldRecord {
    const existing = this.active(beneficiary.id);
    if (existing) return existing;
    const hold: HoldRecord = {
      beneficiaryId: beneficiary.id,
      reason: "untrusted_redirect",
      status: "held",
      contactsOnFile: contactsOnFile(beneficiary),
      proposedBank: null,
      previousFingerprint: beneficiaryFingerprint(beneficiary),
      code: newConfirmationCode(),
      requestedBy: "untrusted-text",
      at: now.toISOString(),
      signals,
    };
    this.put(hold);
    return hold;
  }
  /** Checks the contact and code. Does not clear the hold and does not change bank details. */
  checkConfirmation(beneficiaryId: string, contact: string, code: string): HoldRecord {
    const hold = this.active(beneficiaryId);
    if (!hold) throw new Error("No bank-detail hold is waiting for this beneficiary");
    if (!sameContact(contact, hold.contactsOnFile))
      throw new Error("Confirmation contact is not a contact that was already on file");
    if (!codesMatch(code, hold.code)) throw new Error("Confirmation code does not match the code for the contact on file");
    return hold;
  }
  confirm(beneficiaryId: string, contact: string, code: string): HoldRecord {
    const hold = this.checkConfirmation(beneficiaryId, contact, code);
    hold.status = "cleared";
    this.holds.set(this.holds.get());
    return hold;
  }
  /** Safe direction: discard a proposed change and clear the hold. Does not apply new details. */
  decline(beneficiaryId: string): HoldRecord {
    const hold = this.active(beneficiaryId);
    if (!hold) throw new Error("No bank-detail hold is waiting for this beneficiary");
    hold.proposedBank = null;
    hold.status = "cleared";
    this.holds.set(this.holds.get());
    return hold;
  }
  private put(hold: HoldRecord) {
    const rest = this.holds.get().filter((h) => h.beneficiaryId !== hold.beneficiaryId);
    rest.push(hold);
    this.holds.set(rest);
  }
}

/** Public view. The confirmation code stays on the server. */
export function holdView(hold: HoldRecord | undefined) {
  if (!hold || hold.status !== "held") return { held: false as const };
  return {
    held: true as const,
    beneficiaryId: hold.beneficiaryId,
    reason: hold.reason,
    contactsOnFile: hold.contactsOnFile,
    proposedLast4: hold.proposedBank?.accountNumber?.slice(-4) || hold.proposedBank?.iban?.slice(-4) || null,
    signals: hold.signals ?? [],
    at: hold.at,
  };
}
