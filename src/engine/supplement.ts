import type { Finding, RoHeader } from "./types";

function money(n: number | null): string {
  return n == null ? "per database" : `$${n.toFixed(2)}`;
}

/** Plain-text supplement request for the approved findings, ready to paste or email. */
export function supplementText(header: RoHeader, approved: Finding[]): string {
  const vehicle = [header.year, header.make, header.model].filter(Boolean).join(" ");
  const total = approved.reduce((s, f) => s + (f.amount ?? 0), 0);
  const head: string[] = [`Supplement request — RO ${header.roNumber}`];
  if (vehicle) head.push(`Vehicle: ${vehicle}${header.vin ? ` (VIN ${header.vin})` : ""}`);
  if (header.insurer) head.push(`Insurer: ${header.insurer}`);
  head.push("", "The following operations are required for this repair and are not included in the current estimate:", "");

  const body = approved.flatMap((f, i) => {
    const s = f.suggestedLine;
    const hrs = s.hours != null ? `${s.hours.toFixed(1)} hrs ${s.laborType}` : "time per estimating database";
    return [
      `${i + 1}. ${s.op} — ${s.description} — ${hrs} — ${money(f.amount)}`,
      `   ${f.justification}`,
      `   Reference: ${f.source.title}${f.source.section ? `, ${f.source.section}` : ""}${f.source.url ? ` (${f.source.url})` : ""}`,
      "",
    ];
  });

  const unpriced = approved.filter((f) => f.amount == null).length;
  const foot = [
    `Priced total: $${total.toFixed(2)}${unpriced ? ` (+ ${unpriced} line${unpriced > 1 ? "s" : ""} priced from the database)` : ""}`,
  ];
  return [...head, ...body, ...foot].join("\n");
}
