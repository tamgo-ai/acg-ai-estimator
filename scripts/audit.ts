/**
 * Audit one RO from the command line.
 *   npm run audit:ro -- fixtures/sample-estimate.json [stats.json]
 */
import { readFileSync } from "node:fs";
import { CORE_RULES, RepairOrder, auditRo, type OutcomeStats } from "../src/engine";

const [file, statsFile] = process.argv.slice(2);
if (!file) {
  console.error("usage: npm run audit:ro -- <ro.json> [stats.json]");
  process.exit(1);
}

const ro = RepairOrder.parse(JSON.parse(readFileSync(file, "utf8")));
const stats: OutcomeStats | undefined = statsFile ? JSON.parse(readFileSync(statsFile, "utf8")) : undefined;
const res = auditRo(ro, CORE_RULES, { stats });

console.log(`RO ${res.roNumber} — ${res.findings.length} findings — $${res.totalRecoverable.toFixed(2)} priced, ${res.unpricedCount} to price from the database\n`);
for (const f of res.findings) {
  const s = f.suggestedLine;
  const amount = f.amount != null ? `$${f.amount.toFixed(2)}`.padStart(9) : "   per DB";
  const hrs = s.hours != null ? `${s.hours.toFixed(1)}h` : "  — ";
  console.log(`${amount}  ${hrs.padStart(5)}  pay ${(f.payProbability * 100).toFixed(0).padStart(3)}%  ${s.op.padEnd(5)} ${s.description}${f.verified ? "" : "  [unverified rule]"}`);
}
for (const w of res.warnings) console.log(`\n! ${w}`);
