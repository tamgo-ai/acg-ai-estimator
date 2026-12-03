import { NextResponse } from "next/server";
import { reviewRo, type ReviewDoc } from "@/ai/review";
import { auditRo } from "@/engine";
import { effectiveRules, outcomeStats } from "@/store/derive";
import { store } from "@/store/file-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/** Run the AI review of this RO against its attached procedures and the library. */
export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const s = store();
  const db = s.read();
  const stored = db.ros[id];
  if (!stored) return NextResponse.json({ error: "RO not found" }, { status: 404 });
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "The AI review needs ANTHROPIC_API_KEY on the server." }, { status: 503 });
  }
  const ro = stored.versions.at(-1)!.ro;
  const make = (ro.header.make ?? "").toLowerCase();
  const notes = db.library
    .filter((l) => !l.make || l.make.toLowerCase() === make)
    .map((l) => ({ id: `lib:${l.id}`, title: l.title, text: l.text }));
  if (stored.documents.length === 0 && notes.length === 0) {
    return NextResponse.json({ error: "Attach a procedure or add a library source for this make first." }, { status: 400 });
  }
  const docs: ReviewDoc[] = stored.documents.map((d) => {
    const { pdf, pages } = s.readDocument(id, d.id);
    return { id: d.id, title: d.title, pages: d.hasText ? pages : null, pdf };
  });
  const rules = effectiveRules(db);
  const base = auditRo(ro, rules, { stats: outcomeStats(db, rules) });
  try {
    const { model, ...accepted } = await reviewRo(ro, base.findings, rules, docs, notes);
    await s.update((d) => {
      if (d.ros[id]) d.ros[id].ai = { ranAt: new Date().toISOString(), model, ...accepted };
    });
    return NextResponse.json({ added: accepted.findings.length, evidence: Object.keys(accepted.evidence).length, rejected: accepted.rejected.length });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "AI review failed." }, { status: 502 });
  }
}
