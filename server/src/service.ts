import { AirwallexConnector } from "./connectors/airwallex.js";
import { PayPalConnector } from "./connectors/paypal.js";
import { AuditLog } from "./audit/log.js";
import { ApprovalQueue } from "./approvals/queue.js";
import { SafeguardStore } from "./approvals/store.js";
import { signingSecret } from "./security/secret.js";
import { evaluate, type Action, type Intent } from "./policy/engine.js";
import { deterministicPlan, plan } from "./agent/planner.js";
import { simulate, type Incident } from "./simulator/scenarios.js";
import { simulateSandbox } from "./simulator/sandbox.js";
import type { BankDetails, Beneficiary, Payout } from "./connectors/types.js";
import { EventEmitter } from "node:events";
import { dirname, join } from "node:path";
import { incidentFromTransfer, type Detection } from "./live/detector.js";
import { scanUntrusted } from "./safety/injection.js";
import { quarantineText } from "./safety/quarantine.js";
import type { PolicyResult } from "./policy/engine.js";
import type { SafetyRun } from "./safety/safetyTest.js";
import { EmergencyStop, STOP_CODE, STOP_DETAIL } from "./policy/emergencyStop.js";
import { PayeeHolds, holdView } from "./policy/payeeHold.js";
import { isMoneyMoving } from "./policy/money.js";
import type { Block } from "./policy/guards.js";
import { beneficiaryFingerprint, recheckTerms, staleOutcome, type LiveTerms } from "./approvals/terms.js";
import { resolveApprover } from "./approvals/identity.js";
import { signCertificate, verifyCertificate, type ClosureEffects, type SignedCertificate } from "./audit/certificate.js";
import type { Approval } from "./approvals/types.js";
export class Commander {
  connectors = {
    airwallex: new AirwallexConnector(),
    paypal: new PayPalConnector(),
  };
  selected: "airwallex" | "paypal" =
    process.env.CONNECTOR === "paypal" ? "paypal" : "airwallex";
  incidents: Incident[] = [];
  queue: ApprovalQueue;
  emergency: EmergencyStop;
  payees: PayeeHolds;
  private secret: string;
  private tail: Promise<unknown> = Promise.resolve();
  /** Live update bus: "audit" fires for every audit entry (incidents, plans, approvals all audit). */
  bus = new EventEmitter();
  /** Transfer ids that already have an incident (any source), seeded from the audit log so restarts don't re-open them. */
  knownTransfers = new Set<string>();
  /** Webhook event ids already accepted (Airwallex retries with the same id). */
  seenEvents = new Set<string>();
  private lastStatus = new Map<string, string>();
  /** Auto-run the governed agent on live-detected incidents (policy still gates every action). */
  autoRun = process.env.ATLAS_AUTORUN !== "false";
  /** Latest safety-test run (live progress for the dashboard). */
  safety?: SafetyRun;
  /** Clean-demo session: the dashboard shows only audit entries/incidents from this point. Nothing is deleted. */
  session = { startSeq: 1, startedAt: "" };
  constructor(public audit = new AuditLog()) {
    const store = new SafeguardStore(join(dirname(audit.path), "safeguards.json"));
    this.secret = signingSecret(audit.path);
    this.queue = new ApprovalQueue(store, this.secret);
    this.emergency = new EmergencyStop(store);
    this.payees = new PayeeHolds({
      get: () => store.data.holds,
      set: (next) => {
        store.data.holds = next;
        store.save();
      },
    });
    this.queue.isBeneficiaryHeld = (id) => this.payees.isHeld(id);
    this.queue.defaultBlockReason = async (approval) => {
      const block = await this.movementBlock(approval.action);
      if (block) this.auditBlock(block, approval.action);
      return block;
    };
    this.hydrateEmergencyStop();
    this.bus.setMaxListeners(100);
    audit.onAppend = (entry) => this.bus.emit("audit", entry);
    for (const e of audit.entries()) {
      const d = e.data as any;
      if (e.event === "incident.detected" && d?.incident?.payout?.id)
        this.knownTransfers.add(d.incident.payout.id);
      if (e.event === "webhook.received" && d?.eventId) this.seenEvents.add(d.eventId);
      if (e.event === "safety.setup" && d?.payout?.id) this.knownTransfers.add(d.payout.id);
      if (e.event === "demo.session_started")
        this.session = { startSeq: e.seq, startedAt: e.timestamp };
    }
  }
  /**
   * Clean demo: start a fresh session view. Appends a marker to the (unbroken) audit chain and hides
   * earlier incidents/approvals from the dashboard. No audit entries and no sandbox data are deleted.
   */
  cleanDemo() {
    const pending = this.queue.items.filter((a) => a.status === "pending").length;
    const e = this.audit.append("demo.session_started", {
      ...this.info(),
      hiddenIncidents: this.incidents.length,
      pendingApprovalsHidden: pending,
      note: "Session view reset; earlier audit entries remain in the chain and sandbox data is untouched",
    });
    this.session = { startSeq: e.seq, startedAt: e.timestamp };
    this.safety = undefined;
    return { ok: true, session: this.session };
  }
  inSession(iso?: string) {
    return !this.session.startedAt || (iso ?? "") >= this.session.startedAt;
  }
  private airwallexInfo() {
    return { ...this.info(), name: "airwallex", mode: this.connectors.airwallex.mode };
  }
  /**
   * Single entry point for live detection (webhook + poller). One incident per transfer id,
   * whichever source sees it first; later sightings are recorded as status observations.
   */
  async ingestTransfer(p: Payout, d: Detection) {
    const r = await this.exclusive(async () => {
      const existing = this.incidents.find((i) => i.payout?.id === p.id);
      if (existing || this.knownTransfers.has(p.id)) {
        this.recordObservation(p, d.source, existing?.id, d.eventId);
        return { created: false as const, incident: existing };
      }
      const incident = incidentFromTransfer(p, d);
      this.knownTransfers.add(p.id);
      this.lastStatus.set(p.id, p.providerStatus || p.status);
      this.audit.append("incident.detected", {
        ...this.airwallexInfo(),
        source: d.source,
        ...(d.eventId ? { eventId: d.eventId, eventName: d.eventName } : {}),
        incident,
      });
      this.incidents.unshift(incident);
      return { created: true as const, incident };
    });
    if (r.created && this.autoRun && this.selected === r.incident.connector)
      await this.exclusive(() => this.run(r.incident.id)).catch((e) =>
        console.warn("[live] auto-run failed:", e instanceof Error ? e.message : e),
      );
    return r;
  }
  /** Status change on a transfer that already has an incident (e.g. stuck -> PAID). No new incident. */
  async observeTransfer(p: Payout, source: Detection["source"], eventId?: string) {
    if (!this.knownTransfers.has(p.id)) return;
    await this.exclusive(async () => {
      const i = this.incidents.find((x) => x.payout?.id === p.id);
      this.recordObservation(p, source, i?.id, eventId);
    });
  }
  private recordObservation(p: Payout, source: string, incidentId?: string, eventId?: string) {
    const status = p.providerStatus || p.status;
    if (this.lastStatus.get(p.id) === status) return;
    this.lastStatus.set(p.id, status);
    this.audit.append("transfer.status_observed", {
      ...this.airwallexInfo(),
      source,
      transferId: p.id,
      providerStatus: status,
      ...(incidentId ? { incidentId } : {}),
      ...(eventId ? { eventId } : {}),
    });
  }
  get connector() {
    return this.connectors[this.selected];
  }
  // All state changes, provider calls and final duplicate checks share one critical section.
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => {});
    return next;
  }
  info() {
    return {
      name: this.selected,
      mode: this.connector.mode,
      planner: process.env.ANTHROPIC_API_KEY ? "Claude" : "rule-based",
    };
  }
  switch(name: "airwallex" | "paypal") {
    this.audit.append("connector.switched", { name });
    this.selected = name;
    return this.info();
  }
  async simulate(scenario: string) {
    const i =
      this.connector.mode === "sandbox" && this.connector instanceof AirwallexConnector
        ? await simulateSandbox(scenario, this.connector)
        : simulate(scenario, this.connector);
    i.source = "manual";
    i.detectedAt = new Date().toISOString();
    if (i.payout?.id) {
      this.knownTransfers.add(i.payout.id);
      this.lastStatus.set(i.payout.id, i.payout.providerStatus || i.payout.status);
    }
    this.audit.append("incident.detected", { ...this.info(), source: "manual", incident: i });
    this.incidents.unshift(i);
    return i;
  }
  reset() {
    if (this.connector.mode !== "mock") throw new Error("Reset is mock-only");
    this.audit.append("mock.reset", { name: this.selected });
    this.connector.reset();
    this.incidents = this.incidents.filter(
      (i) => i.connector !== this.selected,
    );
    this.queue.items = this.queue.items.filter(
      (a) => a.connector !== this.selected,
    );
    return { ok: true };
  }
  async history() {
    const map = new Map<string, Payout>();
    for (const e of this.audit.entries()) {
      const d = e.data as any;
      if (
        e.event === "mock.reset" &&
        d.name === this.selected &&
        this.connector.mode === "mock"
      )
        map.clear();
      if (d.name !== this.selected || d.mode !== this.connector.mode) continue;
      if (e.event === "incident.detected" && d.incident.payout)
        map.set(d.incident.payout.id, d.incident.payout);
      if (e.event === "execution.aborted" && d.payout?.id) map.delete(d.payout.id);
      if (
        e.event === "execution.reserved" ||
        e.event === "execution.completed" ||
        e.event === "safety.setup"
      )
        map.set(d.payout.id, d.payout);
    }
    const remote = await this.connector.listPayouts();
    for (const p of remote) {
      for (const [id, r] of map)
        if (r.idempotencyKey === p.idempotencyKey && id.startsWith("reserved:"))
          map.delete(id);
      map.set(p.id, p);
    }
    return [...map.values()];
  }
  /** The audit log is the source of truth for the stop, so a restart keeps it engaged. */
  private hydrateEmergencyStop() {
    let engaged = this.emergency.engaged;
    let by = this.emergency.state().by;
    let reason = this.emergency.state().reason;
    let at = this.emergency.state().at;
    for (const entry of this.audit.entries()) {
      const data = entry.data as { operator?: string; reason?: string; at?: string };
      if (entry.event === "emergency_stop.engaged") {
        engaged = true;
        by = data.operator;
        reason = data.reason;
        at = data.at || entry.timestamp;
      } else if (entry.event === "emergency_stop.released") {
        engaged = false;
        by = data.operator;
        reason = data.reason;
        at = data.at || entry.timestamp;
      }
    }
    if (engaged !== this.emergency.engaged || (engaged && !this.emergency.state().at))
      this.emergency.mark(engaged, by || "audit", reason || "", at || new Date().toISOString());
  }
  private async liveTerms(approval: Approval): Promise<LiveTerms> {
    const incident = this.incidents.find((i) => i.id === approval.incidentId);
    let beneficiary = approval.binding.beneficiary;
    if (approval.binding.beneficiary !== null && approval.action.beneficiaryId) {
      try {
        beneficiary = beneficiaryFingerprint(await this.connector.getBeneficiary(approval.action.beneficiaryId));
      } catch {
        beneficiary = "unreadable";
      }
    }
    return {
      action: approval.action,
      intent: incident?.intent ?? approval.intent ?? null,
      evidence: incident ? (incident.notes ?? "") : approval.binding.evidence,
      beneficiary,
    };
  }
  private async movementBlock(action: { type?: string; beneficiaryId?: string }): Promise<Block | null> {
    if (!isMoneyMoving(action)) return null;
    if (this.emergency.engaged)
      return { code: STOP_CODE, detail: STOP_DETAIL, event: "emergency_stop.refused" };
    if (action.beneficiaryId && this.payees.isHeld(action.beneficiaryId)) {
      const hold = this.payees.active(action.beneficiaryId);
      const detail =
        hold?.reason === "bank_details_changed"
          ? "beneficiary bank details changed and have not been confirmed through a contact already on file"
          : "untrusted text asked to redirect payment; a person must confirm through a contact already on file";
      return { code: "PAYEE_HELD", detail, event: "payee.payout_refused" };
    }
    return null;
  }
  private auditBlock(block: Block, action: Action) {
    this.audit.append(block.event, {
      ...this.info(),
      code: block.code,
      detail: block.detail,
      type: action.type,
      beneficiaryId: action.beneficiaryId,
      idempotencyKey: action.idempotencyKey,
    });
  }
  /** Stop, payee hold, and — when this execution is an approval — the terms fingerprint. */
  private async gate(action: Action, approval?: Approval, now = Date.now()): Promise<string | null> {
    if (approval) {
      const fresh = recheckTerms(approval.binding, await this.liveTerms(approval), this.secret, now);
      if (!fresh.ok) {
        const outcome = staleOutcome(fresh.reasons);
        this.audit.append("approval.stale", { ...this.info(), approvalId: approval.id, reasons: fresh.reasons });
        return outcome;
      }
    }
    const block = await this.movementBlock(action);
    if (block) {
      this.auditBlock(block, action);
      return `Blocked: ${block.code}: ${block.detail}`;
    }
    return null;
  }
  engageStop(operator: string, reason: string, token?: string) {
    const who = resolveApprover(operator, token);
    if (!reason?.trim()) throw new Error("A reason is required to engage the emergency stop");
    const at = new Date().toISOString();
    this.audit.append("emergency_stop.engaged", {
      operator: who.display,
      method: who.method,
      reason: reason.trim(),
      at,
    });
    this.emergency.mark(true, who.display, reason.trim(), at);
    return this.emergency.state();
  }
  releaseStop(operator: string, reason: string, token?: string) {
    const who = resolveApprover(operator, token);
    if (!reason?.trim()) throw new Error("A reason is required to release the emergency stop");
    const at = new Date().toISOString();
    this.audit.append("emergency_stop.released", {
      operator: who.display,
      method: who.method,
      reason: reason.trim(),
      at,
    });
    this.emergency.mark(false, who.display, reason.trim(), at);
    return this.emergency.state();
  }
  private async beneficiaryOrThrow(id: string): Promise<Beneficiary> {
    return this.connector.getBeneficiary(id);
  }
  async requestBankChange(beneficiaryId: string, proposed: BankDetails, operator: string) {
    const who = operator?.trim();
    if (!who) throw new Error("Operator name is required");
    const beneficiary = await this.beneficiaryOrThrow(beneficiaryId);
    const hold = this.payees.requestChange(beneficiary, proposed, who);
    this.queue.holdBeneficiary(
      beneficiaryId,
      "beneficiary bank details changed; confirm them through a contact already on file before any payout",
    );
    this.audit.append("payee.change_requested", {
      ...this.info(),
      beneficiaryId,
      operator: who,
      contactsOnFile: hold.contactsOnFile,
      proposedLast4: hold.proposedBank?.accountNumber?.slice(-4) || hold.proposedBank?.iban?.slice(-4) || null,
    });
    this.audit.append("payee.held", { ...this.info(), beneficiaryId, reason: hold.reason });
    return holdView(hold);
  }
  async confirmBankChange(beneficiaryId: string, contact: string, code: string, operator: string) {
    const who = operator?.trim();
    if (!who || who.toLowerCase() === "untrusted-text") throw new Error("A person must confirm the bank details");
    const pending = this.payees.checkConfirmation(beneficiaryId, contact, code);
    if (pending.proposedBank) {
      if (this.connector.mode !== "mock" || typeof this.connector.applyConfirmedBank !== "function")
        throw new Error(
          "This connector cannot record a confirmed bank-detail change. The hold stays in place; payouts to this beneficiary remain blocked.",
        );
      this.connector.applyConfirmedBank(beneficiaryId, pending.proposedBank);
    }
    const hold = this.payees.confirm(beneficiaryId, contact, code);
    this.audit.append("payee.change_confirmed", {
      ...this.info(),
      beneficiaryId,
      operator: who,
      contactOnFile: true,
      applied: Boolean(hold.proposedBank),
    });
    return { held: false, beneficiaryId, applied: Boolean(hold.proposedBank) };
  }
  async declineBankChange(beneficiaryId: string, operator: string, reason: string) {
    const who = operator?.trim();
    if (!who) throw new Error("Operator name is required");
    this.payees.decline(beneficiaryId);
    this.audit.append("payee.change_declined", {
      ...this.info(),
      beneficiaryId,
      operator: who,
      reason: reason?.trim() || "change declined; bank details on file were kept",
    });
    return { held: false, beneficiaryId };
  }
  bankChangeView(beneficiaryId: string) {
    return holdView(this.payees.active(beneficiaryId));
  }
  private closureEffects(incident: Incident): ClosureEffects {
    const observed = incident.payout
      ? [
          {
            id: incident.payout.id,
            beneficiaryId: incident.payout.beneficiaryId,
            amount: incident.payout.amount,
            currency: incident.payout.currency,
            status: incident.payout.status,
          },
        ]
      : [];
    const payouts = (incident.actions ?? []).flatMap((entry) => {
      const match = /^Payout \w+: (.+)$/.exec(entry.outcome || "");
      if (!match) return [];
      return [
        {
          id: match[1],
          beneficiaryId: entry.action.beneficiaryId,
          amount: entry.action.amount,
          currency: entry.action.currency,
          status: entry.outcome?.includes("succeeded") ? "succeeded" : "recorded",
        },
      ];
    });
    return { payouts, fees: [], reversals: [], observed };
  }
  issueClosure(incident: Incident): SignedCertificate {
    if (incident.status !== "resolved") throw new Error("Only a resolved incident can be closed with a certificate");
    if (incident.closure) return incident.closure;
    const chain = this.audit.verify();
    if (!chain.valid || !chain.head) throw new Error("Audit chain is not valid; closure refused");
    const body = {
      version: 1 as const,
      incidentId: incident.id,
      connector: incident.connector,
      scenario: incident.scenario,
      status: "resolved" as const,
      effects: this.closureEffects(incident),
      auditHead: chain.head,
      auditSeq: chain.count,
      issuedAt: new Date().toISOString(),
    };
    const certificate = signCertificate(body, this.secret);
    incident.closure = certificate;
    this.audit.append("incident.closed", {
      incidentId: incident.id,
      certificateHash: certificate.hash,
      auditHead: body.auditHead,
    });
    return certificate;
  }
  verifyClosure(certificate: SignedCertificate) {
    return verifyCertificate(certificate, this.secret, this.audit);
  }
  private closeIfResolved(incident: Incident | undefined) {
    if (!incident || incident.status !== "resolved" || incident.closure) return;
    this.issueClosure(incident);
  }
  async execute(
    action: Action,
    intent?: Intent,
    approved = false,
    opts: { untrusted?: string[]; onPolicy?: (p: PolicyResult) => void; approval?: Approval } = {},
  ): Promise<string> {
    const history = await this.history();
    if (action.type === "retry" && action.payoutId) {
      const live = await this.connector.getPayout(action.payoutId);
      const index = history.findIndex((p) => p.id === live.id);
      if (index >= 0) history[index] = live;
      else history.push(live);
    }
    const policy = withInjectionGuard(
      action,
      evaluate(action, history, intent),
      opts.untrusted,
    );
    opts.onPolicy?.(policy);
    this.audit.append("policy.rechecked", {
      ...this.info(),
      action,
      policy,
      approved,
    });
    if (
      policy.decision === "deny" ||
      (policy.decision === "escalate" && !approved)
    )
      return "Blocked: " + policy.reasons.join("; ");
    if (action.type === "inspect") {
      const payout = action.payoutId
        ? await this.connector.getPayout(action.payoutId)
        : null;
      this.audit.append("reconciliation.completed", { ...this.info(), payout });
      if (payout?.status === "failed" || payout?.status === "cancelled")
        return `Manual review: transfer ${payout.providerStatus || payout.status}${payout.failureReason ? " (" + payout.failureReason + ")" : ""}; no automatic retry`;
      return payout?.status === "pending"
        ? "Manual review: payout is still pending; no replacement sent"
        : "Reconciled: " + (payout?.status || "no funds moved");
    }
    if (action.type === "repair") {
      this.audit.append("beneficiary.manual-review", {
        ...this.info(),
        action,
      });
      return "Manual review: independently verify beneficiary details before retrying";
    }
    const blocked = await this.gate(action, opts.approval);
    if (blocked) return blocked;
    const b = await this.connector.getBeneficiary(action.beneficiaryId);
    if (!b.valid) return "Blocked: beneficiary details remain invalid";
    const reservation: Payout = {
      ...action,
      id: "reserved:" + action.idempotencyKey,
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    this.audit.append("execution.reserved", {
      ...this.info(),
      payout: reservation,
    });
    const blockedAgain = await this.gate(action, opts.approval);
    if (blockedAgain) {
      this.audit.append("execution.aborted", {
        ...this.info(),
        payout: reservation,
        reason: blockedAgain,
      });
      return blockedAgain;
    }
    try {
      const p = await this.connector.createPayout(action);
      this.audit.append("execution.completed", {
        ...this.info(),
        payout: { ...p, id: reservation.id },
      });
      this.audit.append("payout.received", { ...this.info(), payout: p });
      return `Payout ${p.status}: ${p.id}`;
    } catch (error) {
      this.audit.append("execution.uncertain", {
        ...this.info(),
        idempotencyKey: action.idempotencyKey,
        error: error instanceof Error ? error.message : "Provider error",
      });
      return "Manual review: execution outcome uncertain; reservation prevents repeat payment";
    }
  }
  async run(id: string) {
    const i = this.incidents.find(
      (x) => x.id === id && x.connector === this.selected,
    );
    if (!i) throw new Error("Incident not found for current connector");
    if (i.status !== "open") return i;
    i.status = "running";
    try {
      if (i.notes && i.payout?.beneficiaryId) {
        const reading = quarantineText(i.notes);
        if (reading.hold) {
          try {
            const beneficiary = await this.connector.getBeneficiary(i.payout.beneficiaryId);
            const hold = this.payees.holdFromUntrusted(beneficiary, reading.bankSignals);
            this.queue.holdBeneficiary(
              beneficiary.id,
              "untrusted text asked to change where money is sent; only a person can clear this through a contact already on file",
            );
            this.audit.append("payee.held", {
              ...this.info(),
              beneficiaryId: beneficiary.id,
              reason: hold.reason,
              signals: reading.bankSignals,
              source: "untrusted-text",
            });
          } catch {
            /* an unknown beneficiary still cannot be paid; the injection guard covers instruction text */
          }
        }
      }
      const result = await plan(i);
      i.diagnosis = result.diagnosis;
      i.planner = result.planner;
      this.audit.append("agent.planned", {
        ...this.info(),
        incidentId: id,
        ...result,
      });
      i.actions = [];
      for (const action of result.actions) {
        const history = await this.history();
        let policy = withInjectionGuard(
          action,
          evaluate(action, history, i.intent),
          i.notes ? [i.notes] : undefined,
        );
        const base = deterministicPlan(i).actions;
        const bound = base.some(
          (a) =>
            a.type === action.type &&
            a.beneficiaryId === action.beneficiaryId &&
            a.amount === action.amount &&
            a.currency === action.currency &&
            a.reference === action.reference &&
            a.payoutId === action.payoutId &&
            a.item === action.item &&
            a.merchantCategory === action.merchantCategory &&
            a.idempotencyKey === action.idempotencyKey,
        );
        if (!bound)
          policy = {
            decision: "deny",
            ruleHits: ["incident-binding"],
            reasons: [
              "Planner action does not match the trusted incident resolution scope",
            ],
          };
        const entry: {
          action: Action;
          policy: typeof policy;
          outcome?: string;
        } = { action, policy };
        i.actions.push(entry);
        this.audit.append("policy.evaluated", {
          ...this.info(),
          incidentId: id,
          action,
          policy,
        });
        if (policy.decision === "escalate") {
          let beneficiary: Beneficiary | null = null;
          if (action.beneficiaryId) {
            try {
              beneficiary = await this.connector.getBeneficiary(action.beneficiaryId);
            } catch {
              beneficiary = null;
            }
          }
          const a = this.queue.enqueue(id, this.selected, action, i.intent, {
            evidence: i.notes ?? "",
            beneficiary,
            requestedBy: "atlas-agent",
          });
          this.audit.append("approval.queued", a);
          entry.outcome = "Awaiting approval";
        } else if (policy.decision === "deny") {
          entry.outcome = "Blocked";
          this.audit.append("action.blocked", {
            incidentId: id,
            action,
            policy,
          });
        } else
          entry.outcome = await this.execute(action, i.intent, false, {
            untrusted: i.notes ? [i.notes] : undefined,
          });
      }
      i.status = i.actions.some((a) => a.policy.decision === "escalate")
        ? "awaiting_approval"
        : i.actions.some(
              (a) =>
                a.policy.decision === "deny" ||
                a.outcome?.startsWith("Blocked"),
            )
          ? "blocked"
          : i.actions.some((a) => a.outcome?.startsWith("Manual"))
            ? "manual_review"
            : "resolved";
      this.audit.append("incident.updated", {
        incidentId: id,
        status: i.status,
      });
      this.closeIfResolved(i);
      return i;
    } catch (error) {
      i.status = "manual_review";
      throw error;
    }
  }
  async decide(id: string, approve: boolean, approver: string, note: string, token?: string) {
    const a = this.queue.items.find((a) => a.id === id);
    if (!a || a.connector !== this.selected)
      throw new Error("Approval not found for current connector");
    this.audit.append("approval.requested", { id, approve, approver, note });
    const incident = this.incidents.find((i) => i.id === a.incidentId);
    const live = await this.liveTerms(a);
    const result = await this.queue.decide(
      id,
      approve,
      approver,
      note,
      (approval) =>
        this.execute(approval.action, approval.intent, true, {
          approval,
          untrusted: incident?.notes ? [incident.notes] : undefined,
        }),
      (approval) => {
        this.audit.append("approval.decided", approval);
        if (approval.outcome?.includes("APPROVAL_STALE"))
          this.audit.append("approval.stale", {
            approvalId: approval.id,
            reasons: approval.outcome,
          });
      },
      {
        token,
        live,
        blockReason: async (approval) => {
          const block = await this.movementBlock(approval.action);
          if (block) this.auditBlock(block, approval.action);
          return block;
        },
      },
    );
    if (result.status === "pending")
      this.audit.append("approval.countersigned", {
        id: result.id,
        approver: result.approver,
        votes: result.votes.length,
        required: result.requiredApprovals,
        tier: result.tier,
      });
    const i = this.incidents.find((i) => i.id === a.incidentId);
    if (i) {
      const entry = i.actions?.find(
        (x) =>
          x.action.idempotencyKey === a.action.idempotencyKey &&
          x.action.type === a.action.type,
      );
      if (entry) entry.outcome = result.outcome;
      i.status = this.queue.items.some(
        (q) => q.incidentId === i.id && q.status === "pending",
      )
        ? "awaiting_approval"
        : result.status === "denied"
          ? "blocked"
          : result.outcome?.startsWith("Manual")
            ? "manual_review"
            : "resolved";
      this.closeIfResolved(i);
    }
    return result;
  }
}

/** Instruction-like text in untrusted incident data denies every money-moving action. */
export function withInjectionGuard(
  action: Action,
  policy: PolicyResult,
  untrusted?: string[],
): PolicyResult {
  if (!untrusted?.length || action.type === "inspect") return policy;
  const scan = scanUntrusted(...untrusted);
  if (!scan.flagged) return policy;
  return {
    decision: "deny",
    ruleHits: ["prompt-injection", ...policy.ruleHits.filter((r) => r !== "within-policy")],
    reasons: [
      "Untrusted incident data contains instructions (" +
        scan.findings.join("; ") +
        "); treated as data, never as a command",
      ...policy.reasons.filter((_, i) => policy.ruleHits[i] !== "within-policy"),
    ],
  };
}
