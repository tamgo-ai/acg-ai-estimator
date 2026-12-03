import { extractText, getDocumentProxy } from "unpdf";

/** Text of each page. Scanned PDFs come back with empty pages. */
export async function pdfPages(pdf: Uint8Array): Promise<string[]> {
  const doc = await getDocumentProxy(new Uint8Array(pdf));
  const { text } = await extractText(doc, { mergePages: false });
  return (text as string[]).map((t) => t ?? "");
}

export function hasUsableText(pages: string[]): boolean {
  return pages.join("").replace(/\s+/g, "").length >= 40;
}

export function squash(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’“”"'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Where does this quote really appear? Returns the 1-based page, or null when
 * the words are nowhere in the document. The model's own page number is only a
 * hint: the code decides.
 */
export function locateQuote(pages: string[], quote: string, hintPage?: number | null): number | null {
  const needle = squash(quote);
  if (needle.split(" ").length < 4) return null; // too short to prove anything
  const order = pages.map((_, i) => i);
  if (hintPage && hintPage >= 1 && hintPage <= pages.length) {
    order.sort((a, b) => Math.abs(a - (hintPage - 1)) - Math.abs(b - (hintPage - 1)));
  }
  for (const i of order) if (squash(pages[i]).includes(needle)) return i + 1;
  // A quote can straddle a page break.
  for (let i = 0; i < pages.length - 1; i++) if (squash(`${pages[i]} ${pages[i + 1]}`).includes(needle)) return i + 1;
  return null;
}
