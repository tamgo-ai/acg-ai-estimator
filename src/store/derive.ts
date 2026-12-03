import { auditRo } from "../engine/audit";
import { evaluateRecall, mineSupplements, statsFromHistory, type MinedCandidate, type RecallReport, type RoPair } from "../engine/history";
import { round2 } from "../engine/normalize";
import { CORE_RULES } from "../engine/rules";
import type { AuditResult, Finding, OutcomeStats, Rule } from "../engine/types";
import type { Db, StoredRo } from "./types";

/** Seed rules with the shop's sign-offs, switches and hours applied. */
export function effectiveRules(db: Db): Rule[] {
  return CORE_RULES.filter((r) => db.ruleOverrides[r.id]?.active !== false).map((r) => {
    const o = db.ruleOverrides[r.id];
    if (!o) return r;
    const out: Rule = { ...r, verified: o.verified ?? r.verified };
    if (o.hours != null) {
      out.suggest = { ...r.suggest, hours: o.hours, hoursPerTrigger: null, pctOfTriggerPaintHours: null, maxHours: null, amount: null };
      out.hoursBasis = "shop";
    }
    return out;
  });
}

/** `scan_post` and `blend_adjacent:front_door:L` both belong to a rule; `ai:…` findings do not. */
export function ruleIdOf(findingId: string): string | null {
  const head = findingId.split(":")[0];
  return head === "ai" ? null : head;
}

export function pairsOf(db: Db): RoPair[] {
  return Object.values(db.ros)
    .filter((r) => r.versions.length >= 2)
    .map((r) => ({ estimate: r.versions[0].ro, final: r.versions.at(-1)!.ro }));
}

/**
 * What each insurer pays, from the shop's own files. Recorded outcomes win;
 * an RO with no outcomes but with a later supplement on file contributes what
 * that supplement shows was added.
 */
export function outcomeStats(db: Db, rules: Rule[]): OutcomeStats {
  const stats: OutcomeStats = {};
  const bump = (key: string, paid: number, denied: number) => {
    const s = (stats[key] ??= { paid: 0, denied: 0 });
    s.paid += paid;
    s.denied += denied;
  };
  for (const ro of Object.values(db.ros)) {
    const insurer = ro.versions.at(-1)?.ro.header.insurer?.toLowerCase();
    const recorded = Object.entries(ro.outcomes);
    if (recorded.length) {
      for (const [fid, o] of recorded) {
        const ruleId = ruleIdOf(fid);
        if (!ruleId) continue;
        const paid = o.result === "denied" ? 0 : 1;
        bump(`*|${ruleId}`, paid, 1 - paid);
        if (insurer) bump(`${insurer}|${ruleId}`, paid, 1 - paid);
      }
    } else if (ro.versions.length >= 2) {
      const s = statsFromHistory([{ estimate: ro.versions[0].ro, final: ro.versions.at(-1)!.ro }], rules);
      for (const [k, v] of Object.entries(s)) bump(k, v.paid, v.denied);
    }
  }
  return stats;
}

/** Rules + AI review for the latest version of a stored RO. */
export function auditStored(stored: StoredRo, db: Db): AuditResult {
  const rules = effectiveRules(db);
  const latest = stored.versions.at(-1)!;
  const base = auditRo(latest.ro, rules, { stats: outcomeStats(db, rules) });
  if (!stored.ai) return base;

  const docIds = new Set([...stored.documents.map((d) => d.id), ...db.library.map((l) => `lib:${l.id}`)]);
  const findings: Finding[] = base.findings.map((f) => {
    const c = stored.ai!.evidence[f.id];
    return c && docIds.has(c.documentId) ? { ...f, citation: c } : f;
  });
  for (const f of stored.ai.findings) if (f.citation && docIds.has(f.citation.documentId)) findings.push(f);
  return { ...base, findings, unpricedCount: findings.filter((f) => f.amount == null).length };
}

/** Every finding the auditor has raised on any version of the RO, by id. */
export function findingIndex(stored: StoredRo, db: Db, rules: Rule[]): Map<string, Finding> {
  const index = new Map<string, Finding>();
  for (const v of stored.versions) for (const f of auditRo(v.ro, rules).findings) if (!index.has(f.id)) index.set(f.id, f);
  for (const f of stored.ai?.findings ?? []) if (!index.has(f.id)) index.set(f.id, f);
  return index;
}

export interface RulePerformance {
  ruleId: string;
  title: string;
  fired: number;
  approved: number;
  dismissed: number;
  paid: number;
  denied: number;
  dollarsPaid: number;
}

export interface Learning {
  roCount: number;
  pairCount: number;
  recall: RecallReport | null;
  /** Supplement lines no rule covers yet: the next rules to write. */
  candidates: MinedCandidate[];
  rules: RulePerformance[];
  totals: { proposed: number; approved: number; paid: number };
  byInsurer: Array<{ insurer: string; ros: number; approved: number; paid: number }>;
}

export function learning(db: Db): Learning {
  const rules = effectiveRules(db);
  const pairs = pairsOf(db);
  const perf = new Map<string, RulePerformance>();
  const row = (r: Rule) => {
    let p = perf.get(r.id);
    if (!p) perf.set(r.id, (p = { ruleId: r.id, title: r.title, fired: 0, approved: 0, dismissed: 0, paid: 0, denied: 0, dollarsPaid: 0 }));
    return p;
  };
  const byRule = new Map(rules.map((r) => [r.id, r]));
  const insurers = new Map<string, { insurer: string; ros: number; approved: number; paid: number }>();
  const totals = { proposed: 0, approved: 0, paid: 0 };

  for (const ro of Object.values(db.ros)) {
    const index = findingIndex(ro, db, rules);
    const first = auditRo(ro.versions[0].ro, rules);
    totals.proposed += first.totalRecoverable;
    for (const id of new Set(first.findings.map((f) => f.ruleId))) {
      const r = byRule.get(id);
      if (r) row(r).fired += 1;
    }

    const name = ro.versions.at(-1)!.ro.header.insurer ?? "Unknown";
    const ins = insurers.get(name) ?? { insurer: name, ros: 0, approved: 0, paid: 0 };
    ins.ros += 1;

    for (const [fid, d] of Object.entries(ro.decisions)) {
      const rule = byRule.get(ruleIdOf(fid) ?? "");
      if (rule) row(rule)[d.status] += 1;
      if (d.status === "approved") {
        const amount = index.get(fid)?.amount ?? 0;
        totals.approved += amount;
        ins.approved += amount;
      }
    }
    for (const [fid, o] of Object.entries(ro.outcomes)) {
      const rule = byRule.get(ruleIdOf(fid) ?? "");
      const paid = o.amountPaid ?? 0;
      if (rule) {
        const p = row(rule);
        if (o.result === "denied") p.denied += 1;
        else p.paid += 1;
        p.dollarsPaid += paid;
      }
      totals.paid += paid;
      ins.paid += paid;
    }
    insurers.set(name, ins);
  }

  return {
    roCount: Object.keys(db.ros).length,
    pairCount: pairs.length,
    recall: pairs.length ? evaluateRecall(pairs, rules) : null,
    candidates: pairs.length ? mineSupplements(pairs, rules).filter((c) => c.coveredBy.length === 0) : [],
    rules: [...perf.values()].map((p) => ({ ...p, dollarsPaid: round2(p.dollarsPaid) })).sort((a, b) => b.dollarsPaid - a.dollarsPaid || b.fired - a.fired),
    totals: { proposed: round2(totals.proposed), approved: round2(totals.approved), paid: round2(totals.paid) },
    byInsurer: [...insurers.values()]
      .map((i) => ({ ...i, approved: round2(i.approved), paid: round2(i.paid) }))
      .sort((a, b) => b.paid - a.paid || b.approved - a.approved),
  };
}

/** Dollars of every approved line on this RO, including lines a later supplement already added. */
export function approvedDollars(stored: StoredRo, db: Db): number {
  const index = findingIndex(stored, db, effectiveRules(db));
  return round2(
    Object.entries(stored.decisions).reduce((s, [id, d]) => s + (d.status === "approved" ? (index.get(id)?.amount ?? 0) : 0), 0),
  );
}
