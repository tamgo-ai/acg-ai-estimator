import type { Citation, Finding, RepairOrder } from "../engine/types";
import type { ParseCheck } from "../parser/validate";

export interface RoVersion {
  version: string;
  ro: RepairOrder;
  check: ParseCheck | null;
  uploadedAt: string;
}

export interface Decision {
  status: "approved" | "dismissed";
  at: string;
}

export interface Outcome {
  result: "paid" | "partial" | "denied";
  amountPaid: number | null;
  at: string;
}

/** A procedure the estimator downloaded under the shop's own subscription, kept with this RO only. */
export interface RoDocument {
  id: string;
  title: string;
  origin: string | null;
  fileName: string;
  pages: number;
  /** False for scanned PDFs: quotes from it cannot be checked by code. */
  hasText: boolean;
  uploadedAt: string;
}

export interface AiReview {
  ranAt: string;
  model: string;
  findings: Finding[];
  /** Evidence the review found for rule findings, keyed by finding id. */
  evidence: Record<string, Citation>;
  /** Suggestions the code threw away, and why. */
  rejected: Array<{ title: string; reason: string }>;
}

export interface StoredRo {
  id: string;
  roNumber: string;
  versions: RoVersion[];
  decisions: Record<string, Decision>;
  outcomes: Record<string, Outcome>;
  attested: boolean;
  documents: RoDocument[];
  ai: AiReview | null;
  createdAt: string;
  updatedAt: string;
}

/** General knowledge in the shop's own words: position statement summaries, notes, internal standards. */
export interface LibrarySource {
  id: string;
  title: string;
  kind: "oem_statement" | "scrs" | "p_pages" | "deg" | "icar" | "internal";
  /** Null applies to every make. */
  make: string | null;
  url: string | null;
  text: string;
  createdAt: string;
}

export interface RuleOverride {
  verified?: boolean;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  active?: boolean;
  /** Shop-set flat hours replacing the rule's default. */
  hours?: number | null;
}

export interface Db {
  ros: Record<string, StoredRo>;
  library: LibrarySource[];
  ruleOverrides: Record<string, RuleOverride>;
}

export const EMPTY_DB: Db = { ros: {}, library: [], ruleOverrides: {} };
