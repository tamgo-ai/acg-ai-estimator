import { normalize, rateFor, round2 } from "./normalize";
import { panelById } from "./panels";
import type {
  AuditResult,
  Finding,
  LineMatch,
  NormalizedLine,
  OutcomeStats,
  RepairOrder,
  RoHeader,
  Rule,
  Side,
} from "./types";

const PANEL_LABEL: Record<string, string> = {
  front_door: "front door",
  rear_door: "rear door",
  decklid: "decklid / liftgate",
  quarter: "quarter panel",
};

function label(panel: string, side: Side): string {
  const name = PANEL_LABEL[panel] ?? panel.replace(/_/g, " ");
  return side ? `${side === "L" ? "LT" : "RT"} ${name}` : name;
}

export function matchLine(l: NormalizedLine, m: LineMatch): boolean {
  if (m.ops && !m.ops.includes(l.op)) return false;
  if (m.panels && !(l.panel && m.panels.includes(l.panel))) return false;
  if (m.panelAttr) {
    const p = panelById(l.panel);
    if (!p || !p[m.panelAttr]) return false;
  }
  if (m.tags && !m.tags.some((t) => l.tags.includes(t))) return false;
  if (m.hasPaint != null && l.hasPaint !== m.hasPaint) return false;
  if (m.hasRepairHours && !((l.laborHours ?? 0) > 0)) return false;
  if (!m.includeComponents && (m.panels || m.panelAttr) && l.isComponent) return false;
  return true;
}

function headerPasses(rule: Rule, header: RoHeader, warnings: Set<string>): boolean {
  const w = rule.when;
  if (w.minYear != null) {
    if (header.year == null) warnings.add("Vehicle year missing: year-gated rules were applied without the check.");
    else if (header.year < w.minYear) return false;
  }
  if (w.makes?.length) {
    const make = (header.make ?? "").toLowerCase();
    if (!w.makes.some((m) => m.toLowerCase() === make)) return false;
  }
  if (w.flag && !header.flags?.[w.flag]) return false;
  return true;
}

/**
 * Probability that the insurer pays this operation, from the shop's own outcomes.
 * Smoothed toward the shop-wide rate for the rule (or 50%) so two data points
 * never read as 0% or 100%.
 */
export function payProbability(stats: OutcomeStats | undefined, insurer: string | null | undefined, ruleId: string) {
  const PRIOR_WEIGHT = 4;
  const all = stats?.[`*|${ruleId}`];
  const allN = all ? all.paid + all.denied : 0;
  const prior = allN > 0 ? (all!.paid + 1) / (allN + 2) : 0.5;
  const own = insurer ? stats?.[`${insurer.toLowerCase()}|${ruleId}`] : undefined;
  const n = own ? own.paid + own.denied : 0;
  const p = ((own?.paid ?? 0) + prior * PRIOR_WEIGHT) / (n + PRIOR_WEIGHT);
  return { probability: Math.round(p * 100) / 100, evidence: n };
}

function price(rule: Rule, header: RoHeader, triggers: NormalizedLine[]) {
  const s = rule.suggest;
  if (s.amount != null) return { hours: null, amount: round2(s.amount) };
  let hours: number | null = null;
  if (s.hours != null) hours = s.hours;
  else if (s.hoursPerTrigger != null) hours = s.hoursPerTrigger * Math.max(1, triggers.length);
  else if (s.pctOfTriggerPaintHours != null) {
    const paint = triggers.reduce((sum, l) => sum + (l.paintHours ?? 0), 0);
    hours = paint * s.pctOfTriggerPaintHours;
  }
  if (hours == null) return { hours: null, amount: null };
  if (s.maxHours != null) hours = Math.min(hours, s.maxHours);
  hours = Math.round(hours * 10) / 10;
  if (hours <= 0) return { hours: null, amount: null };
  // Refinish hours carry paint materials as well as labor, as on the estimate itself.
  const rate = rateFor(header, s.laborType) + (s.laborType === "paint" ? (header.paintMaterialRate ?? 0) : 0);
  return { hours, amount: rate > 0 ? round2(hours * rate) : null };
}

function build(
  rule: Rule,
  ro: RepairOrder,
  triggers: NormalizedLine[],
  stats: OutcomeStats | undefined,
  override?: { idSuffix: string; description: string },
): Finding {
  const { hours, amount } = price(rule, ro.header, triggers);
  const { probability, evidence } = payProbability(stats, ro.header.insurer, rule.id);
  return {
    id: override ? `${rule.id}:${override.idSuffix}` : rule.id,
    ruleId: rule.id,
    title: rule.title,
    category: rule.category,
    origin: "rule",
    triggerLines: triggers.map((l) => l.lineNo),
    suggestedLine: {
      op: rule.suggest.op,
      description: override?.description ?? rule.suggest.description,
      laborType: rule.suggest.laborType,
      hours,
      amount,
    },
    amount,
    hoursBasis: rule.hoursBasis,
    justification: rule.justification,
    source: rule.source,
    verified: rule.verified,
    payProbability: probability,
    payEvidence: evidence,
    priority: round2((amount ?? 0) * probability),
  };
}

const BLENDABLE = new Set(["hood", "fender", "front_door", "rear_door", "quarter", "decklid"]);

/** Full refinish on a panel with an adjacent exterior panel that carries no paint at all. */
function blendAdjacent(rule: Rule, ro: RepairOrder, lines: NormalizedLine[], stats?: OutcomeStats): Finding[] {
  const out = new Map<string, Finding>();
  const painted = lines.filter((l) => l.hasPaint && !l.isComponent && l.panel);
  for (const l of painted) {
    if (l.op === "Blnd" || !BLENDABLE.has(l.panel!)) continue;
    const def = panelById(l.panel)!;
    for (const adjId of def.adjacent ?? []) {
      if (!BLENDABLE.has(adjId)) continue;
      const adj = panelById(adjId)!;
      // A sided neighbour of an unsided panel (hood -> fenders) exists on both sides.
      const sides: Side[] = adj.sided ? (l.side ? [l.side] : ["L", "R"]) : [null];
      for (const side of sides) {
        const covered = painted.some((p) => p.panel === adjId && (side === null || p.side === side || p.side === null));
        if (covered) continue;
        const key = `${adjId}:${side ?? "-"}`;
        const existing = out.get(key);
        if (existing) {
          if (!existing.triggerLines.includes(l.lineNo)) existing.triggerLines.push(l.lineNo);
          continue;
        }
        out.set(key, build(rule, ro, [l], stats, { idSuffix: key, description: `Blend ${label(adjId, side)}` }));
      }
    }
  }
  return [...out.values()];
}

const TRIM_PANELS = new Set(["hood", "fender", "front_door", "rear_door", "quarter", "decklid"]);

/** Painted panel with no R&I of anything mounted on it: handles, moldings, lamps, mirrors. */
function refinishTrimRi(rule: Rule, ro: RepairOrder, lines: NormalizedLine[], stats?: OutcomeStats): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const l of lines) {
    if (!l.hasPaint || l.isComponent || !l.panel || !TRIM_PANELS.has(l.panel)) continue;
    const key = `${l.panel}:${l.side ?? "-"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const hasRi = lines.some(
      (o) =>
        o !== l &&
        (o.op === "R&I" || o.op === "Repl") &&
        o.isComponent &&
        o.panel === l.panel &&
        (o.side === l.side || o.side === null || l.side === null),
    );
    if (hasRi) continue;
    out.push(
      build(rule, ro, [l], stats, {
        idSuffix: key,
        description: `R&I trim, handles, moldings and lamps for refinish — ${label(l.panel, l.side)}`,
      }),
    );
  }
  return out;
}

export interface AuditOptions {
  stats?: OutcomeStats;
  /** Run unverified rules too (default true: they are shown with a badge). */
  includeUnverified?: boolean;
}

export function auditRo(ro: RepairOrder, rules: Rule[], opts: AuditOptions = {}): AuditResult {
  const lines = normalize(ro);
  const warnings = new Set<string>();
  const findings: Finding[] = [];
  const allTags = new Set(lines.flatMap((l) => l.tags));

  if (!ro.header.laborRates || Object.keys(ro.header.laborRates).length === 0) {
    warnings.add("No labor rates on the RO: findings carry hours but no dollars.");
  }

  for (const rule of rules) {
    if (opts.includeUnverified === false && !rule.verified) continue;
    if (!headerPasses(rule, ro.header, warnings)) continue;

    if (rule.kind === "blend_adjacent") {
      findings.push(...blendAdjacent(rule, ro, lines, opts.stats));
      continue;
    }
    if (rule.kind === "refinish_trim_ri") {
      findings.push(...refinishTrimRi(rule, ro, lines, opts.stats));
      continue;
    }

    let triggers: NormalizedLine[] = [];
    if (rule.when.anyLine?.length) {
      triggers = lines.filter((l) => rule.when.anyLine!.some((m) => matchLine(l, m)));
      if (triggers.length === 0) continue;
    } else if (!rule.when.always && !rule.when.flag) {
      continue;
    }
    if (rule.expectTags.some((t) => allTags.has(t))) continue;
    findings.push(build(rule, ro, triggers, opts.stats));
  }

  findings.sort((a, b) => b.priority - a.priority || (b.amount ?? 0) - (a.amount ?? 0) || a.id.localeCompare(b.id));

  return {
    roNumber: ro.header.roNumber,
    findings,
    totalRecoverable: round2(findings.reduce((s, f) => s + (f.amount ?? 0), 0)),
    unpricedCount: findings.filter((f) => f.amount == null).length,
    warnings: [...warnings],
  };
}
