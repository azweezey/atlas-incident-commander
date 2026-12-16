/**
 * Approval terms fingerprint, rechecked before execution.
 *
 * The hashed payload and expiry refusal follow Tessera (MIT), Copyright (c) 2026 AXRoux,
 * src/approval/approval.ts and src/canonical.ts — https://github.com/AXRoux/tessera
 * Rebuilding the record from live state and refusing on drift follows Quartermaster (MIT),
 * Copyright (c) 2026 Godswill Idolor, packages/policy/src/approval.ts —
 * https://github.com/big14way/quartermaster
 * A mismatch is refused as APPROVAL_STALE, the refusal Horos (MIT), Copyright (c) 2026 cassxbt,
 * uses when the facts an approval rested on are no longer true — https://github.com/Cassxbt/horos
 * See THIRD_PARTY_NOTICES.md.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Beneficiary, BankDetails } from "../connectors/types.js";
import type { Intent } from "../policy/engine.js";
import { canonicalHash, canonicalJson } from "./canonical.js";

export interface TermSnapshot {
  action: unknown;
  intent: Intent | null;
  evidence: string;
  /** Null when this approval was not bound to beneficiary bank details. */
  beneficiary: string | null;
  nonce: string;
  expiresAt: string;
}

export interface TermBinding {
  nonce: string;
  expiresAt: string;
  evidence: string;
  beneficiary: string | null;
  termsHash: string;
  termsMac: string;
  signed: TermSnapshot;
}

export interface LiveTerms {
  action: unknown;
  intent: Intent | null;
  evidence: string;
  beneficiary: string | null;
}

export function normalizeBank(bank: BankDetails | undefined): BankDetails | null {
  if (!bank) return null;
  const text = (value: string | undefined, upper: boolean) => {
    if (!value) return undefined;
    const cleaned = value.replace(/\s+/g, "");
    return cleaned ? (upper ? cleaned.toUpperCase() : cleaned) : undefined;
  };
  const out: BankDetails = {};
  const accountNumber = text(bank.accountNumber, false);
  const routingNumber = text(bank.routingNumber, false);
  const iban = text(bank.iban, true);
  const bic = text(bank.bic, true);
  const bankName = bank.bankName?.trim();
  if (accountNumber) out.accountNumber = accountNumber;
  if (routingNumber) out.routingNumber = routingNumber;
  if (iban) out.iban = iban;
  if (bic) out.bic = bic;
  if (bankName) out.bankName = bankName;
  return Object.keys(out).length ? out : null;
}

/** Fingerprint of the beneficiary facts a payout depends on. Contacts are not included. */
export function beneficiaryFingerprint(beneficiary: Pick<Beneficiary, "id" | "name" | "valid" | "bank"> | null | undefined): string {
  if (!beneficiary) return canonicalHash(null);
  return canonicalHash({
    id: beneficiary.id,
    name: beneficiary.name,
    valid: beneficiary.valid,
    bank: normalizeBank(beneficiary.bank),
  });
}

export function macTerms(secret: string, termsHash: string): string {
  return createHmac("sha256", secret).update(`atlas-approval-v1|${termsHash}`).digest("hex");
}

function macMatches(secret: string, termsHash: string, mac: string): boolean {
  const expected = Buffer.from(macTerms(secret, termsHash), "hex");
  const actual = Buffer.from(mac || "", "hex");
  if (expected.length !== actual.length) {
    timingSafeEqual(expected, expected);
    return false;
  }
  return timingSafeEqual(expected, actual);
}

export function bindTerms(
  snapshot: TermSnapshot,
  secret: string,
): TermBinding {
  const termsHash = canonicalHash(snapshot);
  return {
    nonce: snapshot.nonce,
    expiresAt: snapshot.expiresAt,
    evidence: snapshot.evidence,
    beneficiary: snapshot.beneficiary,
    termsHash,
    termsMac: macTerms(secret, termsHash),
    signed: JSON.parse(canonicalJson(snapshot)) as TermSnapshot,
  };
}

export interface Recheck {
  ok: boolean;
  reasons: string[];
}

/**
 * Rebuild the snapshot from live facts, using the nonce and expiry that were signed.
 * Any drift, a bad MAC, or an expiry is APPROVAL_STALE.
 */
export function recheckTerms(binding: TermBinding, live: LiveTerms, secret: string, now = Date.now()): Recheck {
  const reasons: string[] = [];
  if (!macMatches(secret, binding.termsHash, binding.termsMac)) reasons.push("approval mac does not match the signed terms");
  const expiresAt = Date.parse(binding.signed?.expiresAt || binding.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) reasons.push("approval expired");
  const rebuilt = bindTerms(
    {
      action: live.action,
      intent: live.intent,
      evidence: live.evidence,
      beneficiary: binding.beneficiary === null ? null : live.beneficiary,
      nonce: binding.signed?.nonce || binding.nonce,
      expiresAt: binding.signed?.expiresAt || binding.expiresAt,
    },
    secret,
  );
  if (rebuilt.termsHash !== binding.termsHash) {
    const signed = binding.signed;
    if (canonicalJson(live.action) !== canonicalJson(signed.action)) reasons.push("payment terms changed");
    if (canonicalJson(live.intent) !== canonicalJson(signed.intent)) reasons.push("intent changed");
    if (live.evidence !== signed.evidence) reasons.push("evidence changed");
    if (binding.beneficiary !== null && live.beneficiary !== signed.beneficiary) reasons.push("beneficiary details changed");
    if (!reasons.some((r) => r !== "approval expired" && r !== "approval mac does not match the signed terms"))
      reasons.push("terms hash does not match live state");
  }
  const unique = [...new Set(reasons)];
  return { ok: unique.length === 0, reasons: unique };
}

export function staleOutcome(reasons: string[]): string {
  return "Blocked: APPROVAL_STALE: " + reasons.join("; ");
}
