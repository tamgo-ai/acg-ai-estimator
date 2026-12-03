import { NextResponse } from "next/server";
import { hasUsableText, pdfPages } from "@/ai/pdf-text";
import { store } from "@/store/file-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const MAX_BYTES = 20 * 1024 * 1024;

/** Attach an OEM procedure PDF to this RO. It is read for this RO only. */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!store().read().ros[id]) return NextResponse.json({ error: "RO not found" }, { status: 404 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Attach the procedure PDF as `file`." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "PDF larger than 20 MB." }, { status: 413 });
  const pdf = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(pdf.slice(0, 5)) !== "%PDF-") return NextResponse.json({ error: "That file is not a PDF." }, { status: 400 });

  let pages: string[] = [];
  try {
    pages = await pdfPages(pdf);
  } catch {
    return NextResponse.json({ error: "Could not open that PDF." }, { status: 400 });
  }
  const doc = await store().addDocument(
    id,
    {
      title: String(form?.get("title") || file.name.replace(/\.pdf$/i, "")).slice(0, 160),
      origin: form?.get("origin") ? String(form.get("origin")).slice(0, 160) : null,
      fileName: file.name,
      pages: pages.length,
      hasText: hasUsableText(pages),
    },
    pdf,
    pages,
  );
  return NextResponse.json({ doc });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  const docId = new URL(req.url).searchParams.get("doc");
  if (!docId) return NextResponse.json({ error: "doc is required" }, { status: 400 });
  await store().removeDocument(id, docId);
  return NextResponse.json({ ok: true });
}
