import { NextResponse } from "next/server";
import { RepairOrder } from "@/engine";
import { parseEstimatePdf } from "@/parser/claude";
import { checkParse } from "@/parser/validate";
import { approvedDollars, auditStored } from "@/store/derive";
import { store } from "@/store/file-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_BYTES = 20 * 1024 * 1024;

/** RO list with the numbers the home screen shows. */
export async function GET() {
  const db = store().read();
  const ros = Object.values(db.ros)
    .map((r) => {
      const latest = r.versions.at(-1)!;
      const h = latest.ro.header;
      const audit = auditStored(r, db);
      const blocked = !!latest.check && latest.check.checked && !latest.check.ok;
      return {
        id: r.id,
        roNumber: r.roNumber,
        vehicle: [h.year, h.make, h.model].filter(Boolean).join(" "),
        insurer: h.insurer ?? null,
        version: latest.version,
        versions: r.versions.length,
        findings: blocked ? 0 : audit.findings.length,
        recoverable: blocked ? 0 : audit.totalRecoverable,
        approved: approvedDollars(r, db),
        paid: Object.values(r.outcomes).reduce((s, o) => s + (o.amountPaid ?? 0), 0),
        documents: r.documents.length,
        blocked,
        updatedAt: r.updatedAt,
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return NextResponse.json({ ros });
}

/** Add an RO (or a new version of one): multipart `file` (PDF or JSON) or a JSON body `{ ro }`. */
export async function POST(req: Request) {
  try {
    const type = req.headers.get("content-type") ?? "";
    if (type.includes("application/json")) {
      const body = await req.json();
      const ro = RepairOrder.parse(body.ro ?? body);
      const check = ro.header.totals ? checkParse(ro) : null;
      return NextResponse.json({ id: (await store().saveRo(ro, check)).id });
    }
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Attach the estimate as `file`." }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "File larger than 20 MB." }, { status: 413 });

    if (file.name.toLowerCase().endsWith(".json")) {
      const ro = RepairOrder.parse(JSON.parse(await file.text()));
      const check = ro.header.totals ? checkParse(ro) : null;
      return NextResponse.json({ id: (await store().saveRo(ro, check)).id });
    }
    if (!process.env.ANTHROPIC_API_KEY) {
      return NextResponse.json({ error: "Reading PDFs needs ANTHROPIC_API_KEY on the server. JSON estimates work without it." }, { status: 503 });
    }
    const { ro, check } = await parseEstimatePdf(Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ id: (await store().saveRo(ro, check)).id });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read the estimate." }, { status: 400 });
  }
}
