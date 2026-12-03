import Anthropic from "@anthropic-ai/sdk";
import { tagsFor } from "../engine/normalize";
import type { Citation, Finding, LaborType, Op, RepairOrder, Rule } from "../engine/types";
import { locateQuote, squash } from "./pdf-text";

/** What the model proposes. Nothing here is trusted until `acceptSuggestions` has checked it. */
export interface Suggestion {
  title: string;
  op: Op;
  description: string;
  laborType: LaborType;
  justification: string;
  citation?: { documentId?: string; page?: number | null; quote?: string } | null;
}

export interface ReviewDoc {
  id: string;
  title: string;
  /** Page texts, or null when the PDF has no text layer (scanned). */
  pages: string[] | null;
  pdf?: Uint8Array;
}

export interface Accepted {
  findings: Finding[];
  evidence: Record<string, Citation>;
  rejected: Array<{ title: string; reason: string }>;
}

const MAX_QUOTE_WORDS = 40;

/**
 * The gate between the model and the estimator. A suggestion survives only if
 * it cites a document we hold and the quoted words are really in it. Dollars
 * and hours never come from the model: AI findings are priced by the estimator
 * from the estimating database.
 */
export function acceptSuggestions(
  suggestions: Suggestion[],
  ctx: { ro: RepairOrder; ruleFindings: Finding[]; rules: Rule[]; docs: ReviewDoc[] },
): Accepted {
  const out: Accepted = { findings: [], evidence: {}, rejected: [] };
  const docs = new Map(ctx.docs.map((d) => [d.id, d]));
  const onEstimate = new Set(ctx.ro.lines.flatMap((l) => tagsFor(l)));
  const ruleById = new Map(ctx.rules.map((r) => [r.id, r]));
  const seen = new Set<string>();

  for (const s of suggestions) {
    const reject = (reason: string) => out.rejected.push({ title: s.title || s.description || "(untitled)", reason });
    const quote = s.citation?.quote?.trim() ?? "";
    const doc = s.citation?.documentId ? docs.get(s.citation.documentId) : undefined;
    if (!doc || !quote) {
      reject("No citation to a document on file.");
      continue;
    }
    if (quote.split(/\s+/).length > MAX_QUOTE_WORDS) {
      reject("Quote longer than the limit.");
      continue;
    }

    let page = s.citation?.page ?? null;
    let verified = false;
    if (doc.pages) {
      const found = locateQuote(doc.pages, quote, page);
      if (found == null) {
        reject("Quoted words are not in the cited document.");
        continue;
      }
      page = found;
      verified = true;
    }
    const citation: Citation = { documentId: doc.id, documentTitle: doc.title, page, quote, verified };

    const tags = tagsFor({ lineNo: 0, op: s.op, description: s.description });
    if (tags.some((t) => onEstimate.has(t))) {
      reject("Already on the estimate.");
      continue;
    }

    // Same operation a rule already raised: keep the rule finding, attach the OEM evidence to it.
    const matches = ctx.ruleFindings.filter((f) => {
      const rule = ruleById.get(f.ruleId);
      if (!rule) return false;
      if (rule.kind === "blend_adjacent") return s.op === "Blnd";
      return rule.expectTags.some((t) => tags.includes(t));
    });
    if (matches.length) {
      for (const f of matches) out.evidence[f.id] ??= citation;
      continue;
    }

    const id = `ai:${squash(s.description).replace(/ /g, "-").slice(0, 48)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.findings.push({
      id,
      ruleId: "ai",
      title: s.title.slice(0, 120),
      category: "documentation",
      origin: "ai",
      triggerLines: [],
      suggestedLine: { op: s.op, description: s.description.slice(0, 200), laborType: s.laborType, hours: null, amount: null },
      amount: null,
      hoursBasis: "published",
      justification: s.justification.slice(0, 500),
      source: { title: `${doc.title}${page ? `, p. ${page}` : ""}` },
      verified: false,
      payProbability: 0.5,
      payEvidence: 0,
      priority: 0,
      citation,
    });
  }
  return out;
}

const PROMPT = `You are reviewing a collision repair estimate against the documents attached above: OEM repair procedures the shop downloaded for this vehicle, and the shop's own library notes.

Find operations that the documents REQUIRE for work already on this estimate and that the estimate does not list. Record them with the record_findings tool.

Rules:
- Only operations the documents explicitly require for a repair that is on this estimate. No general advice, no "best practice".
- Every finding must cite one document by its id, the page number, and an exact quote of at most 30 words copied character for character from that document. If you cannot quote it, do not record it.
- Do not give hours or dollars.
- Do not repeat anything already listed under "Already flagged" unless a document requires it — then record it so the evidence is attached.
- justification: one or two plain sentences, in English, written for an insurance adjuster.
- If the documents require nothing that is missing, record an empty list.`;

const TOOL = {
  name: "record_findings",
  description: "Record operations required by the attached documents and missing from the estimate.",
  input_schema: {
    type: "object" as const,
    required: ["findings"],
    properties: {
      findings: {
        type: "array",
        items: {
          type: "object",
          required: ["title", "op", "description", "laborType", "justification", "citation"],
          properties: {
            title: { type: "string" },
            op: { type: "string", enum: ["Repl", "R&I", "Rpr", "Refn", "Blnd", "Subl", "Algn", "Other"] },
            description: { type: "string" },
            laborType: { type: "string", enum: ["body", "paint", "mech", "frame", "struct", "glass", "diag", "sublet"] },
            justification: { type: "string" },
            citation: {
              type: "object",
              required: ["documentId", "quote"],
              properties: { documentId: { type: "string" }, page: { type: ["integer", "null"] }, quote: { type: "string" } },
            },
          },
        },
      },
    },
  },
};

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_NOTE_CHARS = 20_000;

/** One Claude call over the RO + its documents. Needs ANTHROPIC_API_KEY. */
export async function reviewRo(
  ro: RepairOrder,
  ruleFindings: Finding[],
  rules: Rule[],
  docs: ReviewDoc[],
  notes: Array<{ id: string; title: string; text: string }>,
): Promise<Accepted & { model: string }> {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
  const content: unknown[] = [];
  let bytes = 0;

  for (const d of docs) {
    if (!d.pdf) continue;
    bytes += d.pdf.byteLength;
    if (bytes > MAX_PDF_BYTES) throw new Error("Attached procedures exceed 25 MB in total. Remove one and run the review again.");
    content.push({ type: "text", text: `Document id: ${d.id} — ${d.title}` });
    content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(d.pdf).toString("base64") } });
  }
  for (const n of notes) {
    content.push({ type: "text", text: `Document id: ${n.id} — ${n.title} (shop library)\n${n.text.slice(0, MAX_NOTE_CHARS)}` });
  }
  content.push({
    type: "text",
    text: `${PROMPT}\n\nVehicle: ${[ro.header.year, ro.header.make, ro.header.model].filter(Boolean).join(" ")}\n\nEstimate lines:\n${ro.lines
      .map((l) => `${l.lineNo}. [${l.section ?? ""}] ${l.op} ${l.description}`)
      .join("\n")}\n\nAlready flagged:\n${ruleFindings.map((f) => `- ${f.suggestedLine.description}`).join("\n") || "(nothing)"}`,
  });

  const client = new Anthropic();
  const message = await client.messages
    .stream({
      model,
      max_tokens: 8000,
      tools: [TOOL as never],
      tool_choice: { type: "tool", name: TOOL.name },
      messages: [{ role: "user", content: content as never }],
    })
    .finalMessage();

  const block = message.content.find((b) => b.type === "tool_use");
  const raw = block && block.type === "tool_use" ? ((block.input as { findings?: Suggestion[] }).findings ?? []) : [];
  const allDocs: ReviewDoc[] = [...docs, ...notes.map((n) => ({ id: n.id, title: n.title, pages: [n.text] }))];
  return { ...acceptSuggestions(raw, { ro, ruleFindings, rules, docs: allDocs }), model };
}
