/**
 * Canonical JSON and SHA-256.
 *
 * Adapted from Quartermaster (MIT), Copyright (c) 2026 Godswill Idolor,
 * packages/core/src/canonical.ts — https://github.com/big14way/quartermaster
 * See THIRD_PARTY_NOTICES.md.
 */
import { createHash } from "node:crypto";

/** Object keys sorted, undefined dropped, so two equal values hash the same. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : normalize(v)));
  if (value instanceof Date) return value.toISOString();
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) out[key] = normalize(v);
  }
  return out;
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export function canonicalHash(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}
