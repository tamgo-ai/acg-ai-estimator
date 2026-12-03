/**
 * Parse a CCC ONE estimate PDF into RO JSON (needs ANTHROPIC_API_KEY).
 *   npm run parse -- estimate.pdf > ro.json
 */
import { readFileSync } from "node:fs";
import { parseEstimatePdf } from "../src/parser/claude";

const file = process.argv[2];
if (!file) {
  console.error("usage: npm run parse -- <estimate.pdf>");
  process.exit(1);
}

parseEstimatePdf(readFileSync(file)).then(({ ro, check }) => {
  if (!check.ok) {
    console.error(check.checked ? "PARSE NEEDS REVIEW:" : "TOTALS NOT VERIFIED:");
    for (const i of check.issues) console.error(`  - ${i}`);
  }
  console.log(JSON.stringify(ro, null, 2));
  process.exit(check.ok ? 0 : 2);
});
