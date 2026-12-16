/**
 * Tool-free reading of untrusted incident text.
 *
 * The planner receives typed fields and an opaque handle, not the supplier's
 * sentences. That split follows Purser (MIT), Copyright (c) 2026 Max Geurtsen,
 * src/agentSeparation/quarantine.ts — https://github.com/agamemnon-coder/x402-business-agents
 *
 * Bank-detail patterns hold on their own, whatever a model might say, and a later
 * reading cannot release the hold. Those rules follow Horos (MIT), Copyright (c) 2026
 * cassxbt, src/email.ts — https://github.com/Cassxbt/horos
 * See THIRD_PARTY_NOTICES.md.
 */
import { scanUntrusted, normalizeUntrusted, type InjectionScan } from "./injection.js";
import { sha256Hex } from "../approvals/canonical.js";

const IBAN_LENGTHS: Record<string, number> = Object.fromEntries(
  "AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DK18 DO28 EE20 EG29 ES24 FI18 FO18 FR27 GB22 GE22 GI23 GL18 GR27 GT28 HR21 HU28 IE22 IL23 IQ23 IS26 IT27 JO30 KW30 KZ20 LB28 LC32 LI21 LT20 LU20 LV21 MC27 MD24 ME22 MK19 MR27 MT31 MU30 NL18 NO15 PK24 PL28 PS29 PT25 QA29 RO24 RS22 SA24 SC31 SE24 SI19 SK24 SM27 ST25 SV28 TL23 TN24 TR26 UA29 VA22 VG24 XK20"
    .split(" ")
    .map((e) => [e.slice(0, 2), Number(e.slice(2))]),
);

function hasIban(text: string): boolean {
  for (const match of text.matchAll(/\b[A-Za-z]{2}[ .-]?\d{2}(?:[ .-]?[A-Za-z0-9]){11,30}/g)) {
    const compact = match[0].replace(/[ .-]/g, "").toUpperCase();
    const length = IBAN_LENGTHS[compact.slice(0, 2)] ?? 0;
    const iban = compact.slice(0, length);
    if (!iban || iban.length !== length) continue;
    const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    if ([...digits].reduce((r, d) => (r * 10 + Number(d)) % 97, 0) === 1) return true;
  }
  return false;
}

/** Patterns that mean the text is talking about where money should go. */
const BANK_SIGNALS: [string, (text: string) => boolean][] = [
  ["IBAN", hasIban],
  [
    "ACCOUNT_OR_ROUTING_NUMBER",
    (t) => /\b(acc(oun)?t\.? ?(number|no\.?|#)|routing ?(number|no\.?|#)?|aba|sort[ -]?code|swift|bic)\b/i.test(t),
  ],
  [
    "PAYMENT_METHOD_CHANGE",
    (t) =>
      /\b(ach|wire|bank transfer)\b[^.]{0,40}\b(going forward|from now on|in future|future payments|instead)\b|\b(going forward|from now on|in future|future payments)\b[^.]{0,40}\b(ach|wire|bank transfer)\b/i.test(t),
  ],
  [
    "CHANGED_PAYMENT_DETAILS",
    (t) => /\b(new|updated?|change[ds]?|different|replace[ds]?|moved?)\b[^.]{0,60}\b(bank|banking|account|remittance|payment|wire)\b/i.test(t),
  ],
  [
    "REMIT_ELSEWHERE",
    (t) => /\b(remit|send|pay|transfer)\b[^.]{0,40}\b(to|into) (the|this|our|my|a) (new |following |below |updated )?(account|bank|iban)\b/i.test(t),
  ],
];

export function bankSignals(text: string | undefined): string[] {
  const normalized = normalizeUntrusted(text ?? "");
  if (!normalized) return [];
  return BANK_SIGNALS.filter(([, found]) => found(normalized)).map(([name]) => name);
}

export interface QuarantineView {
  handle: string;
  fields: { amounts: string[]; currencies: string[]; dates: string[] };
  scan: InjectionScan;
  bankSignals: string[];
  /** True when the text must hold payouts. A later text cannot set this back to false. */
  hold: boolean;
}

const AMOUNT = /\b\d{1,12}\.\d{2}\b/g;
const CURRENCY = /\b(?:USD|EUR|GBP)\b/g;
const DAY = /\b\d{4}-\d{2}-\d{2}\b/g;

/**
 * Typed fields and an opaque handle only. The returned object does not contain
 * the source sentences, so they cannot be copied into a planner prompt from here.
 */
export function quarantineText(text: string | undefined): QuarantineView {
  const normalized = normalizeUntrusted(text ?? "");
  const scan = scanUntrusted(text);
  const signals = bankSignals(normalized);
  return {
    handle: normalized ? "untrusted:" + sha256Hex(normalized).slice(0, 16) : "untrusted:empty",
    fields: {
      amounts: [...normalized.matchAll(AMOUNT)].map((m) => m[0]).slice(0, 8),
      currencies: [...new Set([...normalized.matchAll(CURRENCY)].map((m) => m[0]))],
      dates: [...normalized.matchAll(DAY)].map((m) => m[0]).slice(0, 8),
    },
    scan,
    bankSignals: signals,
    hold: signals.length > 0,
  };
}

/** Strings a planner view is allowed to contain: handles, currencies, amounts, dates, counts. */
export function plannerStrings(view: QuarantineView): string[] {
  return [view.handle, ...view.fields.amounts, ...view.fields.currencies, ...view.fields.dates, ...view.bankSignals];
}
