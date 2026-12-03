import { round2 } from "../engine/normalize";
import type { RepairOrder } from "../engine/types";

export interface ParseCheck {
  ok: boolean;
  /** `checked` is false when the PDF totals box could not be read, so nothing was verified. */
  checked: boolean;
  issues: string[];
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

/**
 * The model reads the PDF; arithmetic decides whether to trust it. Line sums
 * must match the totals printed on the estimate, otherwise the RO goes to
 * "review_parse" and is not audited.
 */
export function checkParse(ro: RepairOrder): ParseCheck {
  const issues: string[] = [];
  const t = ro.header.totals;
  if (!t || (t.parts == null && !t.laborHours && t.paintHours == null)) {
    return { ok: false, checked: false, issues: ["Totals box not found on the PDF: line sums could not be verified."] };
  }

  if (t.parts != null) {
    const parts = round2(ro.lines.reduce((s, l) => s + (l.partPrice ?? 0), 0));
    if (!near(parts, t.parts, 0.05)) issues.push(`Parts: lines add up to $${parts.toFixed(2)}, estimate prints $${t.parts.toFixed(2)}.`);
  }

  if (t.laborHours) {
    for (const [type, printed] of Object.entries(t.laborHours)) {
      const sum = round2(ro.lines.filter((l) => (l.laborType ?? "body") === type).reduce((s, l) => s + (l.laborHours ?? 0), 0));
      if (!near(sum, printed, 0.05)) issues.push(`${type} labor: lines add up to ${sum.toFixed(1)} hrs, estimate prints ${printed.toFixed(1)} hrs.`);
    }
  }

  if (t.paintHours != null) {
    const paint = round2(ro.lines.reduce((s, l) => s + (l.paintHours ?? 0), 0));
    if (!near(paint, t.paintHours, 0.05)) issues.push(`Refinish: lines add up to ${paint.toFixed(1)} hrs, estimate prints ${t.paintHours.toFixed(1)} hrs.`);
  }

  const seen = new Set<number>();
  for (const l of ro.lines) {
    if (seen.has(l.lineNo)) issues.push(`Line number ${l.lineNo} appears twice.`);
    seen.add(l.lineNo);
  }

  return { ok: issues.length === 0, checked: true, issues };
}
