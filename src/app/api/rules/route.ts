import { NextResponse } from "next/server";
import { CORE_RULES } from "@/engine";
import { store } from "@/store/file-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { ruleOverrides } = store().read();
  return NextResponse.json({
    rules: CORE_RULES.map((r) => {
      const o = ruleOverrides[r.id] ?? {};
      return {
        id: r.id,
        title: r.title,
        category: r.category,
        justification: r.justification,
        source: r.source,
        defaultHours: r.suggest.hours ?? r.suggest.hoursPerTrigger ?? null,
        hoursNote: r.suggest.hoursPerTrigger != null ? "per panel" : r.suggest.pctOfTriggerPaintHours != null ? `${Math.round(r.suggest.pctOfTriggerPaintHours * 100)}% of refinish` : r.suggest.hours != null ? "flat" : "from database",
        hours: o.hours ?? null,
        verified: o.verified ?? r.verified,
        verifiedBy: o.verifiedBy ?? null,
        verifiedAt: o.verifiedAt ?? null,
        active: o.active !== false,
      };
    }),
  });
}

/** Sign off, switch off, or set shop hours for one rule. */
export async function PATCH(req: Request) {
  const body = await req.json().catch(() => ({}));
  if (!CORE_RULES.some((r) => r.id === body.id)) return NextResponse.json({ error: "Unknown rule" }, { status: 404 });
  if (body.verified === true && !String(body.verifiedBy ?? "").trim()) {
    return NextResponse.json({ error: "Sign-off needs the name of the estimator who verified the rule." }, { status: 400 });
  }
  await store().update((db) => {
    const o = (db.ruleOverrides[body.id] ??= {});
    if (typeof body.verified === "boolean") {
      o.verified = body.verified;
      o.verifiedBy = body.verified ? String(body.verifiedBy).trim().slice(0, 80) : null;
      o.verifiedAt = body.verified ? new Date().toISOString() : null;
    }
    if (typeof body.active === "boolean") o.active = body.active;
    if ("hours" in body) {
      const n = Number(body.hours);
      o.hours = body.hours === null || body.hours === "" || !Number.isFinite(n) || n <= 0 ? null : Math.round(n * 10) / 10;
    }
  });
  return NextResponse.json({ ok: true });
}
