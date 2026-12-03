/**
 * Learn from closed ROs. Point it at a folder with one sub-folder per RO, each
 * holding estimate.json (first version) and final.json (last supplement).
 *
 *   npm run mine -- data/history
 *
 * Writes stats.json (pay probabilities) and prints the recall report plus the
 * supplement lines no rule covers yet.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_RULES, RepairOrder, evaluateRecall, mineSupplements, statsFromHistory, type RoPair } from "../src/engine";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: npm run mine -- <history-folder>");
  process.exit(1);
}

const pairs: RoPair[] = [];
for (const name of readdirSync(dir)) {
  const e = join(dir, name, "estimate.json");
  const f = join(dir, name, "final.json");
  if (!existsSync(e) || !existsSync(f)) continue;
  pairs.push({
    estimate: RepairOrder.parse(JSON.parse(readFileSync(e, "utf8"))),
    final: RepairOrder.parse(JSON.parse(readFileSync(f, "utf8"))),
  });
}
if (pairs.length === 0) {
  console.error(`no <ro>/estimate.json + final.json pairs under ${dir}`);
  process.exit(1);
}

const rep = evaluateRecall(pairs, CORE_RULES);
console.log(`${rep.pairs} ROs — recall ${(rep.recall * 100).toFixed(0)}% (${rep.caught}/${rep.catchable} supplement lines flagged on the first estimate)`);
console.log(`caught $${rep.caughtDollars.toFixed(2)} — not covered by any rule yet $${rep.uncoveredDollars.toFixed(2)}\n`);

console.log("Rules: fired / confirmed by the supplement");
for (const [id, r] of Object.entries(rep.byRule).sort((a, b) => b[1].fired - a[1].fired)) {
  console.log(`  ${id.padEnd(26)} ${String(r.fired).padStart(4)} / ${r.confirmed}`);
}

console.log("\nSupplement lines with no rule (write these next):");
for (const m of mineSupplements(pairs, CORE_RULES).filter((m) => m.coveredBy.length === 0).slice(0, 25)) {
  console.log(`  $${m.totalDollars.toFixed(2).padStart(10)}  ${String(m.roCount).padStart(3)} ROs  ${m.signature}  e.g. ${m.examples[0]}`);
}

const out = join(dir, "stats.json");
writeFileSync(out, JSON.stringify(statsFromHistory(pairs, CORE_RULES), null, 2));
console.log(`\nwrote ${out}`);
