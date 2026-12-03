import core from "../../rules/core.json";
import type { Rule } from "./types";

/** Seed rule pack. Every rule ships `verified: false` until a senior estimator signs it off. */
export const CORE_RULES: Rule[] = core as unknown as Rule[];

export function validateRules(rules: Rule[]): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const r of rules) {
    if (ids.has(r.id)) errors.push(`duplicate rule id: ${r.id}`);
    ids.add(r.id);
    if (!r.justification?.trim()) errors.push(`${r.id}: missing justification`);
    if (!r.source?.title?.trim()) errors.push(`${r.id}: missing source`);
    const builtin = r.kind === "blend_adjacent" || r.kind === "refinish_trim_ri";
    if (!builtin && !r.when.always && !r.when.anyLine?.length && !r.when.flag) errors.push(`${r.id}: no trigger`);
    if (!builtin && r.expectTags.length === 0) errors.push(`${r.id}: no expected tags`);
  }
  return errors;
}
