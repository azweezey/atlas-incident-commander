import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Local signing secret for approval MACs and closure certificates.
 * Never written to the audit log. `ATLAS_SIGNING_SECRET` overrides the file.
 * The file lives beside the audit log (gitignored under server/data/).
 */
export function signingSecret(auditLogPath: string): string {
  const fromEnv = process.env.ATLAS_SIGNING_SECRET?.trim();
  if (fromEnv) {
    if (fromEnv.length < 16) throw new Error("ATLAS_SIGNING_SECRET must be at least 16 characters");
    return fromEnv;
  }
  const path = join(dirname(auditLogPath), "atlas.secret");
  if (existsSync(path)) {
    const existing = readFileSync(path, "utf8").trim();
    if (existing.length >= 16) return existing;
  }
  const secret = randomBytes(32).toString("hex");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, secret + "\n", { mode: 0o600 });
  return secret;
}
