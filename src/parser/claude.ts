import Anthropic from "@anthropic-ai/sdk";
import { RepairOrder } from "../engine/types";
import { checkParse, type ParseCheck } from "./validate";

const PROMPT = `You are reading a collision repair estimate or supplement printed from CCC ONE.
Transcribe it with the record_estimate tool. Rules:
- Copy numbers exactly as printed. Never compute, round or infer a number that is not on the page.
- One entry per estimate line, in order, with the printed line number.
- "section" is the group header the line sits under (FRONT BUMPER, QUARTER PANEL, MISCELLANEOUS OPERATIONS...).
- op: Repl, R&I, Rpr, Refn, Blnd, Subl, Algn. Use Other only when no code is printed.
- laborHours is the labor column; paintHours is the refinish column. Leave a field null when the cell is blank or shows "Incl".
- laborType: body unless the line is marked mechanical (m), frame (f), structural (s), glass (g) or diagnostic (d).
- partPrice is the extended price for the line. Sublet and flat charges go in amount.
- header.totals: copy the totals box (parts dollars, hours per labor type, refinish hours, grand total).
- header.laborRates: dollars per hour per labor type from the totals box; paintMaterialRate is paint supplies per refinish hour.
- header.version: E01 for an estimate of record, S01, S02... for supplements.
- Do not fill header.flags; the estimator confirms ADAS equipment.`;

const num = { type: ["number", "null"] } as const;
const str = { type: ["string", "null"] } as const;

const TOOL = {
  name: "record_estimate",
  description: "Record the estimate exactly as printed.",
  input_schema: {
    type: "object" as const,
    required: ["header", "lines"],
    properties: {
      header: {
        type: "object",
        required: ["roNumber"],
        properties: {
          roNumber: { type: "string" },
          version: str,
          vin: str,
          year: { type: ["integer", "null"] },
          make: str,
          model: str,
          insurer: str,
          shop: str,
          laborRates: { type: "object", additionalProperties: { type: "number" } },
          paintMaterialRate: num,
          totals: {
            type: ["object", "null"],
            properties: {
              parts: num,
              laborHours: { type: ["object", "null"], additionalProperties: { type: "number" } },
              paintHours: num,
              grandTotal: num,
            },
          },
        },
      },
      lines: {
        type: "array",
        items: {
          type: "object",
          required: ["lineNo", "op", "description"],
          properties: {
            lineNo: { type: "integer" },
            section: str,
            op: { type: "string", enum: ["Repl", "R&I", "Rpr", "Refn", "Blnd", "Subl", "Algn", "Other"] },
            description: { type: "string" },
            partNumber: str,
            partPrice: num,
            laborHours: num,
            paintHours: num,
            laborType: { type: ["string", "null"], enum: ["body", "paint", "mech", "frame", "struct", "glass", "diag", "sublet", null] },
            amount: num,
            notes: str,
          },
        },
      },
    },
  },
};

export interface ParsedEstimate {
  ro: RepairOrder;
  check: ParseCheck;
  model: string;
}

/** PDF -> structured RO. Requires ANTHROPIC_API_KEY. The result is only trusted when `check.ok`. */
export async function parseEstimatePdf(pdf: Buffer | Uint8Array): Promise<ParsedEstimate> {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
  const client = new Anthropic();
  const data = Buffer.from(pdf).toString("base64");

  const message = await client.messages
    .stream({
      model,
      max_tokens: 32000,
      tools: [TOOL as never],
      tool_choice: { type: "tool", name: TOOL.name },
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data } } as never,
            { type: "text", text: PROMPT },
          ],
        },
      ],
    })
    .finalMessage();

  if (message.stop_reason === "max_tokens") throw new Error("Estimate too long for one pass: output was cut off.");
  const block = message.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") throw new Error("Model returned no structured estimate.");

  const ro = RepairOrder.parse(block.input);
  return { ro, check: checkParse(ro), model };
}
