import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { hasUsableText, pdfPages } from "@/ai/pdf-text";
import { store } from "@/store/file-store";
import type { LibrarySource } from "@/store/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KINDS = ["oem_statement", "scrs", "p_pages", "deg", "icar", "internal"] as const;
const MAX_TEXT = 60_000;

export async function GET() {
  return NextResponse.json({ library: store().read().library });
}

/** Add a source: multipart with title, kind, make, url and either `text` or a PDF `file` (its text is extracted). */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Send the source as form data." }, { status: 400 });
  const title = String(form.get("title") ?? "").trim();
  let text = String(form.get("text") ?? "").trim();
  const file = form.get("file");
  if (file instanceof File && file.size > 0) {
    try {
      const pages = await pdfPages(new Uint8Array(await file.arrayBuffer()));
      if (!hasUsableText(pages)) return NextResponse.json({ error: "That PDF is a scan with no text. Paste the relevant text instead." }, { status: 400 });
      text = pages.join("\n\n");
    } catch {
      return NextResponse.json({ error: "Could not open that PDF." }, { status: 400 });
    }
  }
  if (!title || !text) return NextResponse.json({ error: "A title and either text or a PDF are required." }, { status: 400 });
  const kind = String(form.get("kind") ?? "internal");
  const url = String(form.get("url") ?? "").trim();
  const source: LibrarySource = {
    id: randomUUID().slice(0, 8),
    title: title.slice(0, 160),
    kind: (KINDS as readonly string[]).includes(kind) ? (kind as LibrarySource["kind"]) : "internal",
    make: String(form.get("make") ?? "").trim() || null,
    url: /^https?:\/\//i.test(url) ? url : null,
    text: text.slice(0, MAX_TEXT),
    createdAt: new Date().toISOString(),
  };
  await store().update((db) => {
    db.library.push(source);
  });
  return NextResponse.json({ source });
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  await store().update((db) => {
    db.library = db.library.filter((l) => l.id !== id);
  });
  return NextResponse.json({ ok: true });
}
