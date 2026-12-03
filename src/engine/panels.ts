/**
 * Panel dictionary. Order matters: the first matching entry wins, so the more
 * specific patterns come first. Extend this file as new descriptions show up.
 */
export interface PanelDef {
  id: string;
  re: RegExp;
  /** Welded-on panel: replacement needs corrosion protection, seam sealer, test welds. */
  welded?: boolean;
  structural?: boolean;
  plastic?: boolean;
  suspension?: boolean;
  /** Painted exterior panel that takes part in blend logic. */
  exterior?: boolean;
  /** Sided panels are matched on the same side; unsided ones touch both sides. */
  sided?: boolean;
  adjacent?: string[];
}

export const PANELS: PanelDef[] = [
  { id: "front_bumper", re: /\b(front|frt|fr)\b.*\bbumper\b|\bbumper\b.*\b(front|frt)\b/i, plastic: true, exterior: true },
  { id: "rear_bumper", re: /\b(rear|rr)\b.*\bbumper\b|\bbumper\b.*\b(rear|rr)\b/i, plastic: true, exterior: true },
  { id: "radiator_support", re: /radiator support|rad support|core support|upper tie bar|lower tie bar/i, welded: true, structural: true },
  { id: "frame_rail", re: /frame rail|\brail\b.*\b(front|rear|side)\b|\b(front|rear|side)\b.*\brail\b|apron/i, welded: true, structural: true, sided: true },
  { id: "pillar", re: /\b(a|b|c|d)[- ]?pillar|hinge pillar|center pillar|lock pillar|uniside|aperture/i, welded: true, structural: true, sided: true },
  { id: "rocker", re: /rocker/i, welded: true, structural: true, sided: true },
  { id: "quarter", re: /quarter|qtr/i, welded: true, exterior: true, sided: true, adjacent: ["rear_door", "decklid", "roof", "rear_bumper"] },
  { id: "roof", re: /\broof\b/i, welded: true, exterior: true, adjacent: ["quarter"] },
  { id: "windshield", re: /windshield|w\/s glass/i },
  { id: "hood", re: /\bhood\b/i, exterior: true, adjacent: ["fender"] },
  { id: "fender", re: /fender/i, exterior: true, sided: true, adjacent: ["hood", "front_door", "front_bumper"] },
  { id: "front_door", re: /\b(front|frt|fr)\b.*\bdoor\b|\bdoor\b.*\b(front|frt)\b/i, exterior: true, sided: true, adjacent: ["fender", "rear_door"] },
  { id: "rear_door", re: /\b(rear|rr)\b.*\bdoor\b|\bdoor\b.*\b(rear|rr)\b/i, exterior: true, sided: true, adjacent: ["front_door", "quarter"] },
  { id: "decklid", re: /deck ?lid|trunk lid|lift ?gate|tail ?gate|hatch/i, exterior: true, adjacent: ["quarter"] },
  { id: "mirror", re: /mirror/i, sided: true },
  { id: "headlamp", re: /head ?lamp|headlight/i, sided: true },
  { id: "grille", re: /grille/i },
  { id: "condenser", re: /condenser|a\/c compressor|ac compressor/i },
  { id: "radiator", re: /\bradiator\b/i },
  { id: "wheel", re: /\bwheel\b(?!.*(house|opening|liner|well))|\btire\b|\brim\b/i, sided: true },
  { id: "suspension", re: /control arm|knuckle|strut|shock absorber|tie rod|stabilizer|sway bar|subframe|crossmember|cradle|hub|bearing|steering (gear|rack)|ball joint|axle/i, suspension: true, sided: true },
  { id: "airbag", re: /air ?bag|inflator|\bsrs\b|clock ?spring/i },
  { id: "seatbelt", re: /seat ?belt|pretensioner|retractor/i },
];

/** A match means the line is a part mounted on a panel, not the panel skin itself. */
export const COMPONENT_RE =
  /liner|\bglass\b|mold(ing)?|moulding|emblem|nameplate|\bhandle\b|\blamp\b|bracket|absorber|reinforce|impact bar|sensor|harness|\bclip|retainer|\bseal\b|weatherstrip|\btrim\b|applique|insulator|hinge(?! pillar)|latch|striker|regulator|speaker|decal|stripe|guard|shield|deflector|\bcap\b|adhesive|rivet|\bbolt|\bnut\b|\bscrew/i;

export function findPanel(text: string): PanelDef | null {
  for (const p of PANELS) if (p.re.test(text)) return p;
  return null;
}

export function panelById(id: string | null): PanelDef | null {
  if (!id) return null;
  return PANELS.find((p) => p.id === id) ?? null;
}

export function findSide(text: string): "L" | "R" | null {
  if (/\b(lt|lh|left|l\/h)\b/i.test(text)) return "L";
  if (/\b(rt|rh|right|r\/h)\b/i.test(text)) return "R";
  return null;
}
