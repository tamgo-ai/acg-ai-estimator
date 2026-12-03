import { NextResponse } from "next/server";
import { CORE_RULES, RepairOrder, auditRo } from "@/engine";

/** POST { ro, stats? } -> AuditResult. Pure rules engine: no model call, no key needed. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = RepairOrder.safeParse(body?.ro ?? body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid RO", issues: parsed.error.issues }, { status: 400 });
  }
  return NextResponse.json(auditRo(parsed.data, CORE_RULES, { stats: body?.stats }));
}
