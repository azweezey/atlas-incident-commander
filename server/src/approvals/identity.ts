/**
 * Approver identity.
 *
 * The distinct-person key follows VENTHORA (MIT), Copyright (c) 2026 VENTHORA contributors,
 * proofcore/approvals.py `_person` — https://github.com/syehsyoh-dokling/VENTHORA
 * See THIRD_PARTY_NOTICES.md.
 *
 * Limits, stated honestly:
 * - With `ATLAS_OPERATORS` unset, identity is an asserted name. Atlas folds case and
 *   whitespace (and NFKC) so "Alex" and " alex " count as one person. Nothing here
 *   proves that two different names are two different people. This is not a passkey,
 *   WebAuthn credential, or organization directory.
 * - With `ATLAS_OPERATORS` set to `id:secret,id2:secret2`, the caller must present
 *   that id and a matching secret. The secret is compared in constant time and is
 *   never written to the audit log. It is a shared environment secret, not a
 *   hardware-backed key.
 */
import { timingSafeEqual } from "node:crypto";

export type IdentityMethod = "asserted-name" | "operator-secret";

export interface ApproverIdentity {
  id: string;
  display: string;
  method: IdentityMethod;
}

export function personKey(name: string | null | undefined): string {
  return String(name ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function parseOperators(raw: string | undefined): Map<string, string> | null {
  if (!raw?.trim()) return null;
  const book = new Map<string, string>();
  for (const part of raw.split(",")) {
    const idx = part.indexOf(":");
    if (idx <= 0) continue;
    const id = personKey(part.slice(0, idx));
    const secret = part.slice(idx + 1).trim();
    if (!id || !secret) continue;
    book.set(id, secret);
  }
  return book.size ? book : null;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

export function resolveApprover(name: string, token?: string): ApproverIdentity {
  const display = String(name ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ");
  if (!display) throw new Error("Approver name is required");
  const book = parseOperators(process.env.ATLAS_OPERATORS);
  const id = personKey(display);
  if (!book) return { id, display, method: "asserted-name" };
  const secret = book.get(id);
  if (!secret) throw new Error("Approver is not in ATLAS_OPERATORS");
  if (!token || !safeEqual(token, secret)) throw new Error("Operator secret does not match");
  return { id, display, method: "operator-secret" };
}
