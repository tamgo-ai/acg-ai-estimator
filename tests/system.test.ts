import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import estimateJson from "../fixtures/sample-estimate.json";
import finalJson from "../fixtures/sample-final.json";
import { hasUsableText, locateQuote, pdfPages } from "../src/ai/pdf-text";
import { acceptSuggestions, type ReviewDoc, type Suggestion } from "../src/ai/review";
import { CORE_RULES, RepairOrder, auditRo } from "../src/engine";
import { auditStored, effectiveRules, learning, outcomeStats } from "../src/store/derive";
import { FileStore, versionRank } from "../src/store/file-store";

const estimate = RepairOrder.parse(estimateJson);
const final = RepairOrder.parse(finalJson);

/** Smallest valid one-page PDF with a text layer. */
function makePdf(lines: string[]): Uint8Array {
  const esc = (s: string) => s.replace(/[()\\]/g, "\\$&");
  const content = `BT /F1 12 Tf 72 720 Td ${lines.map((l, i) => `${i ? "0 -16 Td " : ""}(${esc(l)}) Tj`).join(" ")} ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

const PROCEDURE = [
  "Quarter panel replacement - demo procedure",
  "Rivet bonding is required at the wheel arch flange. Use the specified structural adhesive.",
  "Apply seam sealer to all joints after welding to restore factory sealing.",
  "Perform a pre-repair scan before disassembly.",
];

let dir: string;
let fs: FileStore;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "acg-"));
  fs = new FileStore(dir);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("pdf text", () => {
  it("reads the text layer and finds quotes by itself", async () => {
    const pages = await pdfPages(makePdf(PROCEDURE));
    expect(pages).toHaveLength(1);
    expect(hasUsableText(pages)).toBe(true);
    expect(locateQuote(pages, "Rivet bonding is required at the wheel arch flange")).toBe(1);
    expect(locateQuote(pages, "RIVET  bonding is required, at the wheel-arch flange.")).toBe(1); // spacing and punctuation do not matter
    expect(locateQuote(pages, "Replace the roof panel with adhesive only")).toBeNull();
    expect(locateQuote(pages, "seam sealer")).toBeNull(); // two words prove nothing
  });
  it("uses the page hint but does not trust it", () => {
    const pages = ["nothing here at all", "torque the hinge bolts to forty newton metres", "nothing"];
    expect(locateQuote(pages, "torque the hinge bolts to forty newton metres", 3)).toBe(2);
  });
});

describe("AI review gate", () => {
  const doc: ReviewDoc = { id: "d1", title: "Quarter panel replacement", pages: [PROCEDURE.join(" ")] };
  const scanned: ReviewDoc = { id: "d2", title: "Scanned bulletin", pages: null };
  const ruleFindings = auditRo(estimate, CORE_RULES).findings;
  const run = (s: Suggestion[]) => acceptSuggestions(s, { ro: estimate, ruleFindings, rules: CORE_RULES, docs: [doc, scanned] });
  const base = { op: "Other" as const, laborType: "body" as const, justification: "Required by the OEM procedure for this panel." };

  it("keeps a new operation whose quote is really in the document", () => {
    const out = run([
      { ...base, title: "Rivet bonding", description: "Rivet bond wheel arch flange with structural adhesive", citation: { documentId: "d1", page: 7, quote: "Rivet bonding is required at the wheel arch flange." } },
    ]);
    expect(out.findings).toHaveLength(1);
    const f = out.findings[0];
    expect(f.origin).toBe("ai");
    expect(f.citation).toMatchObject({ documentId: "d1", page: 1, verified: true }); // page corrected by code
    expect(f.amount).toBeNull(); // the model never prices
    expect(f.suggestedLine.hours).toBeNull();
    expect(f.verified).toBe(false);
  });

  it("throws away an invented quote", () => {
    const out = run([{ ...base, title: "Made up", description: "Replace roof rail reinforcement", citation: { documentId: "d1", page: 1, quote: "The roof rail reinforcement must always be replaced after any collision." } }]);
    expect(out.findings).toHaveLength(0);
    expect(out.rejected[0].reason).toMatch(/not in the cited document/);
  });

  it("throws away a finding with no citation or an unknown document", () => {
    const out = run([
      { ...base, title: "No cite", description: "Something useful", citation: null },
      { ...base, title: "Ghost doc", description: "Something else", citation: { documentId: "zzz", quote: "Rivet bonding is required at the wheel arch flange." } },
    ]);
    expect(out.findings).toHaveLength(0);
    expect(out.rejected).toHaveLength(2);
  });

  it("attaches OEM evidence to a rule finding instead of duplicating it", () => {
    const out = run([{ ...base, title: "Seam sealer", description: "Apply seam sealer to joints", citation: { documentId: "d1", page: 1, quote: "Apply seam sealer to all joints after welding to restore factory sealing." } }]);
    expect(out.findings).toHaveLength(0);
    expect(out.evidence.seam_sealer).toMatchObject({ documentId: "d1", verified: true });
  });

  it("drops what is already on the estimate", () => {
    const out = run([{ ...base, op: "Subl", title: "Pre scan", description: "Pre-repair scan", citation: { documentId: "d1", page: 1, quote: "Perform a pre-repair scan before disassembly." } }]);
    expect(out.findings).toHaveLength(0);
    expect(out.rejected[0].reason).toMatch(/Already on the estimate/);
  });

  it("keeps a scanned-document finding but marks the quote unverified", () => {
    const out = run([{ ...base, title: "Bulletin item", description: "Replace bumper energy absorber after impact", citation: { documentId: "d2", page: 2, quote: "The energy absorber is a one impact part." } }]);
    expect(out.findings[0].citation).toMatchObject({ verified: false, page: 2 });
  });
});

describe("store", () => {
  it("orders versions", () => {
    expect(versionRank("E01")).toBeLessThan(versionRank("S01"));
    expect(versionRank("S01")).toBeLessThan(versionRank("S02"));
  });

  it("keeps versions of the same RO together and carries confirmed equipment forward", async () => {
    const noFlags = RepairOrder.parse({ ...finalJson, header: { ...finalJson.header, flags: undefined } });
    await fs.saveRo(estimate, null);
    const stored = await fs.saveRo(noFlags, null);
    expect(stored.id).toBe("demo-1001");
    expect(stored.versions.map((v) => v.version)).toEqual(["E01", "S02"]);
    expect(stored.versions[1].ro.header.flags?.blindSpot).toBe(true);
  });

  it("stores a procedure with its page text and removes it cleanly", async () => {
    const pdf = makePdf(PROCEDURE);
    const doc = await fs.addDocument("demo-1001", { title: "Quarter panel", origin: "demo", fileName: "q.pdf", pages: 1, hasText: true }, pdf, await pdfPages(pdf));
    expect(fs.read().ros["demo-1001"].documents).toHaveLength(1);
    expect(fs.readDocument("demo-1001", doc.id).pages[0]).toMatch(/Rivet bonding/);
    await fs.removeDocument("demo-1001", doc.id);
    expect(fs.read().ros["demo-1001"].documents).toHaveLength(0);
  });

  it("does not lose writes made at the same time", async () => {
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        fs.update((db) => {
          db.ros["demo-1001"].decisions[`k${i}`] = { status: "approved", at: "t" };
        }),
      ),
    );
    const d = fs.read().ros["demo-1001"].decisions;
    expect(Object.keys(d).filter((k) => k.startsWith("k"))).toHaveLength(12);
    await fs.update((db) => {
      db.ros["demo-1001"].decisions = {};
    });
  });
});

describe("learning from what is stored", () => {
  it("learns from a supplement on file with no command to run", () => {
    const db = fs.read();
    const l = learning(db);
    expect(l.pairCount).toBe(1);
    expect(l.recall?.recall).toBe(1);
    expect(l.candidates).toHaveLength(1);
    expect(l.candidates[0].examples[0]).toMatch(/retainer kit/);
    expect(outcomeStats(db, CORE_RULES)["demo mutual|scan_post"]).toEqual({ paid: 1, denied: 0 });
  });

  it("recorded payment outcomes replace the guess from the supplement", async () => {
    await fs.update((db) => {
      const ro = db.ros["demo-1001"];
      ro.decisions.tint_color = { status: "approved", at: "t" };
      ro.outcomes.tint_color = { result: "paid", amountPaid: 57, at: "t" };
      ro.decisions.cover_car = { status: "approved", at: "t" };
      ro.outcomes.cover_car = { result: "denied", amountPaid: 0, at: "t" };
      ro.decisions.hazmat = { status: "dismissed", at: "t" };
    });
    const db = fs.read();
    const stats = outcomeStats(db, CORE_RULES);
    expect(stats["demo mutual|tint_color"]).toEqual({ paid: 1, denied: 0 });
    expect(stats["demo mutual|cover_car"]).toEqual({ paid: 0, denied: 1 });
    expect(stats["demo mutual|scan_post"]).toBeUndefined();
    const l = learning(db);
    expect(l.totals.paid).toBe(57);
    expect(l.rules.find((r) => r.ruleId === "tint_color")).toMatchObject({ approved: 1, paid: 1, dollarsPaid: 57 });
    expect(l.rules.find((r) => r.ruleId === "hazmat")).toMatchObject({ dismissed: 1 });
    expect(l.byInsurer[0]).toMatchObject({ insurer: "Demo Mutual", paid: 57 });
  });

  it("applies the shop's sign-offs, switches and hours to the rules", async () => {
    await fs.update((db) => {
      db.ruleOverrides.scan_post = { verified: true, verifiedBy: "Senior Estimator", hours: 1 };
      db.ruleOverrides.cover_car = { active: false };
    });
    const rules = effectiveRules(fs.read());
    expect(rules.find((r) => r.id === "cover_car")).toBeUndefined();
    const post = auditRo(estimate, rules).findings.find((f) => f.id === "scan_post")!;
    expect(post).toMatchObject({ verified: true, hoursBasis: "shop", amount: 135 }); // 1.0 h x $135
  });

  it("shows OEM evidence on the rule finding it supports", async () => {
    await fs.saveRo(RepairOrder.parse({ ...estimateJson, header: { ...estimateJson.header, roNumber: "DEMO-2002" } }), null);
    const pdf = makePdf(PROCEDURE);
    const doc = await fs.addDocument("demo-2002", { title: "Quarter panel", origin: null, fileName: "q.pdf", pages: 1, hasText: true }, pdf, await pdfPages(pdf));
    await fs.update((db) => {
      db.ros["demo-2002"].ai = {
        ranAt: "t",
        model: "test",
        findings: [],
        evidence: { seam_sealer: { documentId: doc.id, documentTitle: "Quarter panel", page: 1, quote: "Apply seam sealer to all joints", verified: true } },
        rejected: [],
      };
    });
    let db = fs.read();
    expect(auditStored(db.ros["demo-2002"], db).findings.find((f) => f.id === "seam_sealer")?.citation?.verified).toBe(true);
    await fs.removeDocument("demo-2002", doc.id);
    db = fs.read();
    expect(auditStored(db.ros["demo-2002"], db).findings.find((f) => f.id === "seam_sealer")?.citation).toBeUndefined();
  });
});
