import { describe, expect, it } from "vitest";
import estimateJson from "../fixtures/sample-estimate.json";
import finalJson from "../fixtures/sample-final.json";
import {
  CORE_RULES,
  RepairOrder,
  addedLines,
  auditRo,
  evaluateRecall,
  mineSupplements,
  normalize,
  payProbability,
  statsFromHistory,
  supplementText,
  validateRules,
} from "../src/engine";
import { checkParse } from "../src/parser/validate";

const estimate = RepairOrder.parse(estimateJson);
const final = RepairOrder.parse(finalJson);
const ids = (ro: RepairOrder) => auditRo(ro, CORE_RULES).findings.map((f) => f.id);

describe("rule pack", () => {
  it("is well formed", () => {
    expect(validateRules(CORE_RULES)).toEqual([]);
  });
  it("every rule carries a source and a justification", () => {
    for (const r of CORE_RULES) {
      expect(r.source.title.length).toBeGreaterThan(5);
      expect(r.justification.length).toBeGreaterThan(20);
    }
  });
});

describe("normalize", () => {
  const lines = normalize(estimate);
  it("resolves panels from the section when the description is bare", () => {
    expect(lines[0].panel).toBe("rear_bumper");
    expect(lines[0].isComponent).toBe(false);
  });
  it("separates panels from the parts mounted on them", () => {
    expect(lines[2]).toMatchObject({ panel: "quarter", side: "L", isComponent: false });
    expect(lines[3]).toMatchObject({ panel: "quarter", isComponent: true });
  });
  it("values a line at the RO's own rates", () => {
    // 1450 part + 18.5 h x $68 + 3.4 h x ($68 + $46)
    expect(lines[2].value).toBe(3095.6);
  });
});

describe("audit", () => {
  const found = ids(estimate);

  it("flags what the estimate is missing", () => {
    for (const id of [
      "scan_post",
      "adas_blind_spot",
      "corrosion_protection",
      "seam_sealer",
      "weld_through_primer",
      "test_welds",
      "battery_disconnect",
      "oem_research",
      "denib_buff",
      "tint_color",
      "mask_openings",
      "feather_prime_block",
      "blend_adjacent:front_door:L",
      "blend_adjacent:decklid:-",
      "refinish_trim_ri:rear_door:L",
    ]) {
      expect(found, id).toContain(id);
    }
  });

  it("does not flag what is already there or does not apply", () => {
    expect(found).not.toContain("scan_pre"); // line 6
    expect(found).not.toContain("refinish_trim_ri:quarter:L"); // quarter glass R&I is on the estimate
    expect(found).not.toContain("blend_adjacent:rear_door:L"); // already refinished
    expect(found).not.toContain("adas_front_radar"); // flag not set
    expect(found).not.toContain("wheel_alignment");
    expect(found).not.toContain("structural_measure"); // a quarter panel is welded, not structural
  });

  it("needs the ADAS flag confirmed by the estimator", () => {
    const noFlag = RepairOrder.parse({ ...estimateJson, header: { ...estimateJson.header, flags: {} } });
    expect(ids(noFlag)).not.toContain("adas_blind_spot");
  });

  it("skips year-gated rules on older vehicles", () => {
    const old = RepairOrder.parse({ ...estimateJson, header: { ...estimateJson.header, year: 2009 } });
    expect(ids(old)).not.toContain("scan_post");
  });

  it("goes quiet once the lines are added", () => {
    const after = ids(final);
    for (const id of ["scan_post", "adas_blind_spot", "corrosion_protection", "seam_sealer", "blend_adjacent:front_door:L"]) {
      expect(after, id).not.toContain(id);
    }
  });

  it("prices in code, from the RO's rates", () => {
    const res = auditRo(estimate, CORE_RULES);
    const post = res.findings.find((f) => f.id === "scan_post")!;
    expect(post.suggestedLine.hours).toBe(0.5);
    expect(post.amount).toBe(67.5); // 0.5 h x $135 mech
    const blend = res.findings.find((f) => f.id === "blend_adjacent:decklid:-")!;
    expect(blend.amount).toBeNull(); // time comes from the estimating database
    const priced = res.findings.reduce((s, f) => s + (f.amount ?? 0), 0);
    expect(res.totalRecoverable).toBeCloseTo(priced, 2);
    expect(res.unpricedCount).toBeGreaterThan(0);
  });

  it("every finding cites a source", () => {
    for (const f of auditRo(estimate, CORE_RULES).findings) expect(f.source.title).toBeTruthy();
  });
});

describe("history", () => {
  const pairs = [{ estimate, final }];

  it("finds what the supplement added", () => {
    expect(addedLines(pairs[0]).map((l) => l.lineNo)).toEqual([7, 8, 9, 10, 11, 12]);
  });

  it("surfaces supplement lines no rule covers yet", () => {
    const mined = mineSupplements(pairs, CORE_RULES);
    const uncovered = mined.filter((m) => m.coveredBy.length === 0);
    expect(uncovered).toHaveLength(1);
    expect(uncovered[0].examples[0]).toMatch(/retainer kit/);
    expect(mined.find((m) => m.signature === "scan_post")!.coveredBy).toEqual(["scan_post"]);
  });

  it("scores recall against the real supplement", () => {
    const rep = evaluateRecall(pairs, CORE_RULES);
    expect(rep.catchable).toBe(5);
    expect(rep.caught).toBe(5);
    expect(rep.recall).toBe(1);
    expect(rep.uncoveredDollars).toBe(22.4);
  });

  it("turns history into pay probabilities, smoothed", () => {
    const stats = statsFromHistory(pairs, CORE_RULES);
    expect(stats["demo mutual|scan_post"]).toEqual({ paid: 1, denied: 0 });
    expect(stats["demo mutual|tint_color"]).toEqual({ paid: 0, denied: 1 });
    const paid = payProbability(stats, "Demo Mutual", "scan_post");
    const denied = payProbability(stats, "Demo Mutual", "tint_color");
    expect(paid.probability).toBeGreaterThan(0.5);
    expect(paid.probability).toBeLessThan(1);
    expect(denied.probability).toBeLessThan(0.5);
    expect(denied.probability).toBeGreaterThan(0);
    expect(payProbability(undefined, "Anyone", "scan_post")).toEqual({ probability: 0.5, evidence: 0 });
  });

  it("ranks by dollars times pay probability", () => {
    const stats = statsFromHistory(pairs, CORE_RULES);
    const res = auditRo(estimate, CORE_RULES, { stats });
    const pr = res.findings.map((f) => f.priority);
    expect([...pr].sort((a, b) => b - a)).toEqual(pr);
  });
});

describe("supplement text", () => {
  it("lists approved lines with justification and reference", () => {
    const res = auditRo(estimate, CORE_RULES);
    const text = supplementText(estimate.header, res.findings.slice(0, 2));
    expect(text).toContain("RO DEMO-1001");
    expect(text).toContain("Reference:");
    expect(text).toContain("Priced total: $");
  });
});

describe("parse check", () => {
  it("accepts an estimate whose lines match the printed totals", () => {
    expect(checkParse(estimate)).toEqual({ ok: true, checked: true, issues: [] });
  });
  it("rejects a misread number", () => {
    const bad = RepairOrder.parse({
      ...estimateJson,
      lines: estimateJson.lines.map((l) => (l.lineNo === 3 ? { ...l, partPrice: 1540 } : l)),
    });
    const check = checkParse(bad);
    expect(check.ok).toBe(false);
    expect(check.issues[0]).toMatch(/Parts/);
  });
  it("does not vouch for an estimate with no totals", () => {
    expect(checkParse(final)).toMatchObject({ ok: false, checked: false });
  });
});
