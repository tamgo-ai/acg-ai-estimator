import { z } from "zod";

/** Operation codes as they appear on a CCC ONE estimate. */
export const Op = z.enum(["Repl", "R&I", "Rpr", "Refn", "Blnd", "Subl", "Algn", "Other"]);
export type Op = z.infer<typeof Op>;

export const LaborType = z.enum(["body", "paint", "mech", "frame", "struct", "glass", "diag", "sublet"]);
export type LaborType = z.infer<typeof LaborType>;

export const RoLine = z.object({
  lineNo: z.number().int(),
  /** Section header the line sits under on the estimate (FRONT BUMPER, QUARTER PANEL...). */
  section: z.string().nullish(),
  op: Op,
  description: z.string(),
  partNumber: z.string().nullish(),
  partPrice: z.number().nullish(),
  laborHours: z.number().nullish(),
  paintHours: z.number().nullish(),
  laborType: LaborType.nullish(),
  /** Flat amount for sublet / misc lines. */
  amount: z.number().nullish(),
  notes: z.string().nullish(),
});
export type RoLine = z.infer<typeof RoLine>;

export const RoFlags = z.object({
  frontRadar: z.boolean().optional(),
  windshieldCamera: z.boolean().optional(),
  blindSpot: z.boolean().optional(),
  airbagDeployed: z.boolean().optional(),
});
export type RoFlags = z.infer<typeof RoFlags>;

export const RoTotals = z.object({
  parts: z.number().nullish(),
  /** Hours by labor type as printed in the totals box. */
  laborHours: z.record(z.number()).nullish(),
  paintHours: z.number().nullish(),
  grandTotal: z.number().nullish(),
});
export type RoTotals = z.infer<typeof RoTotals>;

export const RoHeader = z.object({
  roNumber: z.string(),
  /** E01 = original estimate, S01.. = supplements. */
  version: z.string().optional(),
  vin: z.string().nullish(),
  year: z.number().int().nullish(),
  make: z.string().nullish(),
  model: z.string().nullish(),
  insurer: z.string().nullish(),
  shop: z.string().nullish(),
  /** $/hour by labor type: { body: 60, paint: 60, mech: 110, frame: 75 }. */
  laborRates: z.record(z.number()).optional(),
  /** Paint & materials $/refinish hour. */
  paintMaterialRate: z.number().nullish(),
  totals: RoTotals.nullish(),
  flags: RoFlags.optional(),
});
export type RoHeader = z.infer<typeof RoHeader>;

export const RepairOrder = z.object({ header: RoHeader, lines: z.array(RoLine) });
export type RepairOrder = z.infer<typeof RepairOrder>;

export type Side = "L" | "R" | null;

export interface NormalizedLine extends RoLine {
  panel: string | null;
  side: Side;
  /** True when the line is a part mounted on the panel (liner, molding, lamp), not the panel itself. */
  isComponent: boolean;
  tags: string[];
  hasPaint: boolean;
  /** Dollar value of the line at the RO's own rates. */
  value: number;
}

export interface RuleSource {
  title: string;
  url?: string | null;
  section?: string | null;
}

export interface LineMatch {
  ops?: Op[];
  panels?: string[];
  /** Match on panel attributes instead of ids. */
  panelAttr?: "welded" | "structural" | "plastic" | "suspension";
  tags?: string[];
  hasPaint?: boolean;
  hasRepairHours?: boolean;
  /** Default false: component lines (liner, molding) do not trigger panel rules. */
  includeComponents?: boolean;
}

export interface Rule {
  id: string;
  title: string;
  category: "diagnostics" | "adas" | "refinish" | "structural" | "mechanical" | "safety" | "materials" | "documentation";
  /** Built-in checks that need relations between lines. */
  kind?: "standard" | "blend_adjacent" | "refinish_trim_ri";
  when: {
    /** Fires on every RO that passes the header conditions. */
    always?: boolean;
    anyLine?: LineMatch[];
    flag?: keyof RoFlags;
    minYear?: number;
    makes?: string[];
  };
  /** The rule is satisfied (no finding) if any line carries one of these tags. */
  expectTags: string[];
  suggest: {
    op: Op;
    description: string;
    laborType: LaborType;
    /** Flat hours for the RO. */
    hours?: number | null;
    /** Hours multiplied by the number of trigger lines. */
    hoursPerTrigger?: number | null;
    /** Hours as a share of the trigger lines' refinish hours. */
    pctOfTriggerPaintHours?: number | null;
    maxHours?: number | null;
    /** Flat dollars (sublet, materials). */
    amount?: number | null;
  };
  /** Where the hours come from. `placeholder` values must be calibrated before use; `shop` = set by the shop's senior estimator. */
  hoursBasis: "placeholder" | "published" | "history" | "shop";
  justification: string;
  source: RuleSource;
  /** A senior estimator has signed off on this rule. */
  verified: boolean;
}

export interface Citation {
  /** Document or library source the requirement comes from. */
  documentId: string;
  documentTitle: string;
  page: number | null;
  /** Short verbatim extract, kept with the RO as evidence. */
  quote: string;
  /** True when the quote was found in the document's own text by the code, not just asserted by the model. */
  verified: boolean;
}

export interface Finding {
  id: string;
  ruleId: string;
  title: string;
  category: Rule["category"];
  origin: "rule" | "history" | "ai";
  triggerLines: number[];
  suggestedLine: {
    op: Op;
    description: string;
    laborType: LaborType;
    hours: number | null;
    amount: number | null;
  };
  /** Dollars at the RO's rates; null when the time must be looked up. */
  amount: number | null;
  hoursBasis: Rule["hoursBasis"];
  justification: string;
  source: RuleSource;
  verified: boolean;
  /** 0..1 — how often this insurer has paid this operation to the shop. */
  payProbability: number;
  /** Number of past outcomes behind payProbability. */
  payEvidence: number;
  priority: number;
  /** OEM / library evidence attached by the AI review. */
  citation?: Citation;
}

export interface AuditResult {
  roNumber: string;
  findings: Finding[];
  totalRecoverable: number;
  /** Findings whose value needs a database lookup. */
  unpricedCount: number;
  warnings: string[];
}

/** paid / denied counts keyed by `${insurer}|${ruleId}` and `*|${ruleId}`. */
export type OutcomeStats = Record<string, { paid: number; denied: number }>;
