import { NextResponse } from "next/server";
import { parseEstimatePdf } from "@/parser/claude";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_BYTES = 20 * 1024 * 1024;

/** POST multipart (file=estimate.pdf) -> { ro, check }. */
export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "PDF parsing is not configured: set ANTHROPIC_API_KEY." }, { status: 503 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Attach the estimate PDF as `file`." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "PDF larger than 20 MB." }, { status: 413 });

  try {
    const { ro, check } = await parseEstimatePdf(Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ ro, check });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read the PDF." }, { status: 502 });
  }
}
