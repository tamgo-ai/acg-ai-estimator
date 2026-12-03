import { auditRo } from "./audit";
import { normalize, round2 } from "./normalize";
import type { NormalizedLine, OutcomeStats, RepairOrder, Rule } from "./types";

/** An RO as first written and as finally paid (last supplement). */
export interface RoPair {
  estimate: RepairOrder;
  final: RepairOrder;
}

function lineKey(l: NormalizedLine): string {
  return `${l.op}|${l.description.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
}

/** Lines present in the final version and absent from the original estimate. */
export function addedLines(pair: RoPair): NormalizedLine[] {
  const before = new Set(normalize(pair.estimate).map(lineKey));
  return normalize(pair.final).filter((l) => !before.has(lineKey(l)));
}

function signature(l: NormalizedLine): string {
  const tags = l.tags.filter((t) => t !== "blend").sort();
  if (tags.length) return tags.join("+");
  if (l.op === "Blnd") return "blend";
  if (l.panel) return `${l.op}:${l.panel}${l.isComponent ? ":component" : ""}`;
  return `${l.op}:${l.description.toLowerCase().replace(/[^a-z]+/g, " ").trim().split(" ").slice(0, 3).join(" ")}`;
}

function coveringRules(l: NormalizedLine, rules: Rule[]): Rule[] {
  return rules.filter((r) => {
    if (r.kind === "blend_adjacent") return l.op === "Blnd";
    if (r.kind === "refinish_trim_ri") return l.op === "R&I" && l.isComponent;
    return r.expectTags.some((t) => l.tags.includes(t));
  });
}

export interface MinedCandidate {
  signature: string;
  /** ROs where this kind of line was added after the first estimate. */
  roCount: number;
  shareOfRos: number;
  totalDollars: number;
  avgDollars: number;
  examples: string[];
  /** Rule ids that already catch it. Empty = write a new rule. */
  coveredBy: string[];
}

/**
 * Learn from the shop's own files: what do supplements keep adding that the
 * first estimate missed? Uncovered, frequent, expensive signatures are the
 * next rules to write.
 */
export function mineSupplements(pairs: RoPair[], rules: Rule[]): MinedCandidate[] {
  const acc = new Map<string, { ros: Set<string>; dollars: number; n: number; examples: Set<string>; covered: Set<string> }>();
  for (const pair of pairs) {
    for (const l of addedLines(pair)) {
      const sig = signature(l);
      const e = acc.get(sig) ?? { ros: new Set(), dollars: 0, n: 0, examples: new Set(), covered: new Set() };
      e.ros.add(pair.estimate.header.roNumber);
      e.dollars += l.value;
      e.n += 1;
      if (e.examples.size < 3) e.examples.add(`${l.op} ${l.description}`);
      for (const r of coveringRules(l, rules)) e.covered.add(r.id);
      acc.set(sig, e);
    }
  }
  return [...acc.entries()]
    .map(([sig, e]) => ({
      signature: sig,
      roCount: e.ros.size,
      shareOfRos: pairs.length ? Math.round((e.ros.size / pairs.length) * 100) / 100 : 0,
      totalDollars: round2(e.dollars),
      avgDollars: round2(e.dollars / Math.max(1, e.n)),
      examples: [...e.examples],
      coveredBy: [...e.covered],
    }))
    .sort((a, b) => b.totalDollars - a.totalDollars);
}

/**
 * Bootstrap pay statistics before real outcomes exist: if the audit flags a
 * rule on the first estimate and the final version contains a line that
 * satisfies it, the insurer paid it; if not, count it as not paid.
 */
export function statsFromHistory(pairs: RoPair[], rules: Rule[]): OutcomeStats {
  const stats: OutcomeStats = {};
  const bump = (key: string, paid: boolean) => {
    const s = (stats[key] ??= { paid: 0, denied: 0 });
    if (paid) s.paid += 1;
    else s.denied += 1;
  };
  for (const pair of pairs) {
    const insurer = pair.estimate.header.insurer?.toLowerCase();
    const flagged = new Set(auditRo(pair.estimate, rules).findings.map((f) => f.ruleId));
    const added = addedLines(pair);
    for (const ruleId of flagged) {
      const rule = rules.find((r) => r.id === ruleId)!;
      const paid = added.some((l) => coveringRules(l, [rule]).length > 0);
      bump(`*|${ruleId}`, paid);
      if (insurer) bump(`${insurer}|${ruleId}`, paid);
    }
  }
  return stats;
}

export interface RecallReport {
  pairs: number;
  /** Supplement lines a rule could have caught (lines covered by some rule). */
  catchable: number;
  caught: number;
  recall: number;
  /** Supplement dollars the audit flagged on the first estimate. */
  caughtDollars: number;
  /** Supplement dollars no rule covers yet. */
  uncoveredDollars: number;
  byRule: Record<string, { fired: number; confirmed: number }>;
}

/** Acceptance test: run the audit on first estimates and score it against what supplements really added. */
export function evaluateRecall(pairs: RoPair[], rules: Rule[]): RecallReport {
  const rep: RecallReport = { pairs: pairs.length, catchable: 0, caught: 0, recall: 0, caughtDollars: 0, uncoveredDollars: 0, byRule: {} };
  for (const pair of pairs) {
    const fired = new Set(auditRo(pair.estimate, rules).findings.map((f) => f.ruleId));
    const confirmed = new Set<string>();
    for (const l of addedLines(pair)) {
      const covering = coveringRules(l, rules).map((r) => r.id);
      if (covering.length === 0) {
        rep.uncoveredDollars += l.value;
        continue;
      }
      rep.catchable += 1;
      const hit = covering.filter((id) => fired.has(id));
      if (hit.length) {
        rep.caught += 1;
        rep.caughtDollars += l.value;
        hit.forEach((id) => confirmed.add(id));
      }
    }
    for (const id of fired) {
      const r = (rep.byRule[id] ??= { fired: 0, confirmed: 0 });
      r.fired += 1;
      if (confirmed.has(id)) r.confirmed += 1;
    }
  }
  rep.recall = rep.catchable ? Math.round((rep.caught / rep.catchable) * 100) / 100 : 0;
  rep.caughtDollars = round2(rep.caughtDollars);
  rep.uncoveredDollars = round2(rep.uncoveredDollars);
  return rep;
}
