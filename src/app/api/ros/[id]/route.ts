import { NextResponse } from "next/server";
import { normalize } from "@/engine";
import { approvedDollars, auditStored } from "@/store/derive";
import { store } from "@/store/file-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const db = store().read();
  const stored = db.ros[id];
  if (!stored) return NextResponse.json({ error: "RO not found" }, { status: 404 });
  const latest = stored.versions.at(-1)!;
  return NextResponse.json({
    stored,
    audit: auditStored(stored, db),
    approvedTotal: approvedDollars(stored, db),
    lines: normalize(latest.ro),
    aiConfigured: !!process.env.ANTHROPIC_API_KEY,
    libraryCount: db.library.length,
  });
}

/** Flags, decisions, attestation and payment outcomes. Each field is optional. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const now = new Date().toISOString();
  try {
    await store().update((db) => {
      const ro = db.ros[id];
      if (!ro) throw new Error("RO not found");
      if (body.flags && typeof body.flags === "object") {
        const latest = ro.versions.at(-1)!;
        const flags = { ...latest.ro.header.flags };
        for (const k of ["frontRadar", "windshieldCamera", "blindSpot", "airbagDeployed"] as const) {
          if (typeof body.flags[k] === "boolean") flags[k] = body.flags[k];
        }
        latest.ro = { ...latest.ro, header: { ...latest.ro.header, flags } };
      }
      if (body.decision?.findingId) {
        const fid = String(body.decision.findingId);
        if (body.decision.status === "approved" || body.decision.status === "dismissed") {
          ro.decisions[fid] = { status: body.decision.status, at: now };
          if (body.decision.status === "dismissed") delete ro.outcomes[fid];
        } else {
          delete ro.decisions[fid];
          delete ro.outcomes[fid];
        }
      }
      if (typeof body.attested === "boolean") ro.attested = body.attested;
      if (body.outcome?.findingId) {
        const fid = String(body.outcome.findingId);
        if (ro.decisions[fid]?.status !== "approved") throw new Error("Record an outcome only for an approved line.");
        const r = body.outcome.result;
        if (r === "paid" || r === "partial" || r === "denied") {
          const n = Number(body.outcome.amountPaid);
          ro.outcomes[fid] = { result: r, amountPaid: r === "denied" ? 0 : Number.isFinite(n) && n >= 0 ? n : null, at: now };
        } else delete ro.outcomes[fid];
      }
      ro.updatedAt = now;
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Update failed" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  await store().removeRo(id);
  return NextResponse.json({ ok: true });
}
