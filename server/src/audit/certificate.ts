/**
 * Signed closure certificate for a resolved incident.
 *
 * The body is canonical JSON, hashed, then HMAC-signed, and the hash is anchored
 * to the audit chain head from just before the certificate was appended.
 * Adapted from Tessera (MIT), Copyright (c) 2026 AXRoux,
 * src/closer/certificate.ts and src/closer/signing.ts — https://github.com/AXRoux/tessera
 * See THIRD_PARTY_NOTICES.md.
 *
 * Atlas does not book provider fees or reversals. Those arrays are empty on purpose.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { canonicalHash, canonicalJson } from "../approvals/canonical.js";
import type { AuditLog } from "./log.js";

export interface ClosureEffects {
  /** Payouts this incident's actions created. Empty when the incident only reconciled. */
  payouts: { id: string; beneficiaryId: string; amount: number; currency: string; status: string }[];
  /** Atlas does not record a provider fee on the incident. Always empty. */
  fees: [];
  /** Atlas does not record a reversal on the incident. Always empty. */
  reversals: [];
  /** Provider record observed while resolving, when there was one. Not a new payout. */
  observed: { id: string; beneficiaryId: string; amount: number; currency: string; status: string }[];
}

export interface ClosureBody {
  version: 1;
  incidentId: string;
  connector: string;
  scenario: string;
  status: "resolved";
  effects: ClosureEffects;
  /** Hash of the last audit entry before this certificate was appended. */
  auditHead: string;
  auditSeq: number;
  issuedAt: string;
}

export interface SignedCertificate {
  body: ClosureBody;
  hash: string;
  signature: string;
}

export function signCertificate(body: ClosureBody, secret: string): SignedCertificate {
  const hash = canonicalHash(body);
  const signature = createHmac("sha256", secret).update(`atlas-closure-v1|${hash}`).digest("hex");
  return { body: JSON.parse(canonicalJson(body)) as ClosureBody, hash, signature };
}

function signatureMatches(hash: string, signature: string, secret: string): boolean {
  const expected = Buffer.from(createHmac("sha256", secret).update(`atlas-closure-v1|${hash}`).digest("hex"), "hex");
  const actual = Buffer.from(signature || "", "hex");
  if (expected.length !== actual.length) {
    timingSafeEqual(expected, expected);
    return false;
  }
  return timingSafeEqual(expected, actual);
}

export function verifyCertificate(certificate: SignedCertificate, secret: string, audit: AuditLog): { ok: boolean; reason?: string } {
  if (!certificate?.body || typeof certificate.hash !== "string" || typeof certificate.signature !== "string")
    return { ok: false, reason: "certificate is incomplete" };
  if (canonicalHash(certificate.body) !== certificate.hash) return { ok: false, reason: "certificate hash does not match the body" };
  if (!signatureMatches(certificate.hash, certificate.signature, secret))
    return { ok: false, reason: "certificate signature does not match" };
  const chain = audit.verify();
  if (!chain.valid) return { ok: false, reason: chain.error || "audit chain is not valid" };
  const entries = audit.entries();
  const head = entries.find((e) => e.seq === certificate.body.auditSeq && e.hash === certificate.body.auditHead);
  if (!head) return { ok: false, reason: "audit head in the certificate is not in the chain" };
  const closed = entries.find((e) => {
    const data = e.data as { certificateHash?: string; incidentId?: string };
    return e.event === "incident.closed" && data?.certificateHash === certificate.hash && data?.incidentId === certificate.body.incidentId;
  });
  if (!closed) return { ok: false, reason: "audit chain has no closure entry for this certificate" };
  if (closed.prevHash !== certificate.body.auditHead) return { ok: false, reason: "closure entry is not linked to the certificate audit head" };
  if (certificate.body.status !== "resolved") return { ok: false, reason: "certificate is not a resolved closure" };
  return { ok: true };
}
