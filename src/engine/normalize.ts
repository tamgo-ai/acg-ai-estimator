import { COMPONENT_RE, findPanel, findSide } from "./panels";
import type { NormalizedLine, RepairOrder, RoHeader, RoLine } from "./types";

/**
 * Tags describe what a line already covers. A rule is satisfied when any line
 * carries one of its expected tags. Keep patterns loose: a false "covered" only
 * hides a suggestion, a false "missing" wastes the estimator's time.
 */
const TAG_PATTERNS: Array<[string, RegExp]> = [
  ["scan_pre", /pre[- ]?(repair[- ]?)?scan|pre[- ]?repair diag/i],
  ["scan_post", /post[- ]?(repair[- ]?)?scan|post[- ]?repair diag/i],
  ["calibration_radar", /(calibrat|aim).*(radar|acc\b|adaptive|distance|cruise)|(radar|acc\b|adaptive|distance sensor).*(calibrat|aim)/i],
  ["calibration_camera", /(calibrat|aim).*(camera|lane|lka|ldw)|(camera|lane).*(calibrat|aim)/i],
  ["calibration_bsm", /(calibrat|aim).*(blind|bsm|cross traffic|side radar)|(blind|bsm|cross traffic).*(calibrat|aim)/i],
  ["denib", /de-?nib|color sand|sand (and|&) (buff|polish)|finish sand|\bbuff\b|finesse/i],
  ["tint", /\btint/i],
  ["mask", /\bmask/i],
  ["cover_car", /cover (car|vehicle|interior|engine|for)|bag (car|vehicle)/i],
  ["flex", /flex (add|agent)|flexible add/i],
  ["raw_plastic", /raw (plastic|bumper)|unprimed|adhesion promot/i],
  ["corrosion", /corrosion|anti-?corros|rust ?proof|cavity wax|e-?coat/i],
  ["seam_sealer", /seam seal/i],
  ["weld_primer", /weld[- ]?(thru|through)/i],
  ["test_weld", /test weld|destructive (test|weld)/i],
  ["fpb", /feather|prime (and|&) block|block sand/i],
  ["alignment", /\balign/i],
  ["battery", /batter(y|ies)|disconnect.*(reconnect|power)|re-?initiali[sz]|electronic reset|reset (electronic|module|system)/i],
  ["one_time_use", /one[- ]time|single[- ]use|non-?reusable|hardware kit|clip kit|fastener kit/i],
  ["srs_inspect", /(inspect|check).*(seat ?belt|restraint|srs|steering column)|(seat ?belt|restraint|srs).*(inspect|check)/i],
  ["hazmat", /hazard|haz\.? ?(waste|mat)|waste (disposal|removal)/i],
  ["ac_service", /evac|recharg|recover.*refrig|refrigerant/i],
  ["mount_balance", /mount (and|&) balanc|\bbalanc/i],
  ["tpms", /tpms|tire pressure (monitor|sensor)|relearn/i],
  ["test_drive", /road test|test drive/i],
  ["lamp_aim", /aim.*(head|lamp)|(head|lamp).*aim/i],
  ["measure", /measur|set ?up (and|&) (measure|pull)|frame set ?up|\bpull\b/i],
  ["research", /research|oem (repair )?(procedure|information)|repair (procedure|information)|position statement/i],
];

export function tagsFor(line: RoLine): string[] {
  const text = `${line.description} ${line.notes ?? ""}`;
  const tags = TAG_PATTERNS.filter(([, re]) => re.test(text)).map(([t]) => t);
  // A bare "scan" / "diagnostic" line with no pre/post wording counts as a pre-scan.
  if (!tags.includes("scan_pre") && !tags.includes("scan_post") && /\bscan\b|diagnos/i.test(text)) tags.push("scan_generic");
  // A calibration line that names no system satisfies any calibration rule.
  if (/calibrat/i.test(text) && !tags.some((t) => t.startsWith("calibration_"))) tags.push("calibration_generic");
  if (line.op === "Algn" && !tags.includes("alignment")) tags.push("alignment");
  if (line.op === "Blnd") tags.push("blend");
  return tags;
}

export function rateFor(header: RoHeader, laborType: string | null | undefined): number {
  const rates = header.laborRates ?? {};
  if (laborType && rates[laborType] != null) return rates[laborType];
  // Structural and diagnostic work falls back to the closest printed rate.
  if (laborType === "struct") return rates.frame ?? rates.body ?? 0;
  if (laborType === "diag") return rates.mech ?? rates.body ?? 0;
  if (laborType === "glass") return rates.body ?? 0;
  return rates.body ?? 0;
}

export function lineValue(header: RoHeader, line: RoLine): number {
  const labor = (line.laborHours ?? 0) * rateFor(header, line.laborType ?? "body");
  const paint = (line.paintHours ?? 0) * (rateFor(header, "paint") + (header.paintMaterialRate ?? 0));
  return round2((line.partPrice ?? 0) + labor + paint + (line.amount ?? 0));
}

export function normalizeLine(header: RoHeader, line: RoLine): NormalizedLine {
  const text = `${line.section ?? ""} ${line.description}`;
  // Prefer the description; fall back to the section header for lines like "Cover" under FRONT BUMPER.
  const panel = findPanel(line.description) ?? findPanel(text);
  return {
    ...line,
    panel: panel?.id ?? null,
    side: findSide(text),
    isComponent: COMPONENT_RE.test(line.description),
    tags: tagsFor(line),
    hasPaint: (line.paintHours ?? 0) > 0,
    value: lineValue(header, line),
  };
}

export function normalize(ro: RepairOrder): NormalizedLine[] {
  return ro.lines.map((l) => normalizeLine(ro.header, l));
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
