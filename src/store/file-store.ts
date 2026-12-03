import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { RepairOrder } from "../engine/types";
import type { ParseCheck } from "../parser/validate";
import { EMPTY_DB, type Db, type RoDocument, type StoredRo } from "./types";

/**
 * JSON-on-disk store. One process, one file, atomic writes: enough for a
 * pilot on a single server. The Supabase schema in supabase/migrations mirrors
 * these shapes for when several servers or shops need it.
 */
export class FileStore {
  readonly dir: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(dir = process.env.DATA_DIR ?? "./data") {
    this.dir = resolve(dir);
    mkdirSync(join(this.dir, "docs"), { recursive: true });
  }

  private get file() {
    return join(this.dir, "db.json");
  }

  read(): Db {
    if (!existsSync(this.file)) return structuredClone(EMPTY_DB);
    return { ...structuredClone(EMPTY_DB), ...JSON.parse(readFileSync(this.file, "utf8")) };
  }

  /** Serialized read-modify-write so two requests never overwrite each other. */
  update<T>(fn: (db: Db) => T): Promise<T> {
    const run = this.queue.then(() => {
      const db = this.read();
      const out = fn(db);
      const tmp = `${this.file}.${randomUUID()}.tmp`;
      writeFileSync(tmp, JSON.stringify(db, null, 1));
      renameSync(tmp, this.file);
      return out;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Adds an RO, or a new version of an RO already stored under the same number. */
  saveRo(ro: RepairOrder, check: ParseCheck | null): Promise<StoredRo> {
    return this.update((db) => {
      const id = roId(ro.header.roNumber);
      const now = new Date().toISOString();
      const version = ro.header.version ?? "E01";
      const stored: StoredRo =
        db.ros[id] ??
        (db.ros[id] = {
          id,
          roNumber: ro.header.roNumber,
          versions: [],
          decisions: {},
          outcomes: {},
          attested: false,
          documents: [],
          ai: null,
          createdAt: now,
          updatedAt: now,
        });
      const entry = { version, ro, check, uploadedAt: now };
      const i = stored.versions.findIndex((v) => v.version === version);
      if (i >= 0) {
        // Same version uploaded again: keep the equipment flags the estimator already confirmed.
        entry.ro = { ...ro, header: { ...ro.header, flags: { ...stored.versions[i].ro.header.flags, ...ro.header.flags } } };
        stored.versions[i] = entry;
      } else {
        const latest = stored.versions.at(-1);
        if (latest) entry.ro = { ...ro, header: { ...ro.header, flags: { ...latest.ro.header.flags, ...ro.header.flags } } };
        stored.versions.push(entry);
        stored.versions.sort((a, b) => versionRank(a.version) - versionRank(b.version));
      }
      stored.updatedAt = now;
      return stored;
    });
  }

  docPath(roIdValue: string, docId: string) {
    return join(this.dir, "docs", safe(roIdValue), `${safe(docId)}.pdf`);
  }

  pagesPath(roIdValue: string, docId: string) {
    return join(this.dir, "docs", safe(roIdValue), `${safe(docId)}.pages.json`);
  }

  async addDocument(id: string, meta: Omit<RoDocument, "id" | "uploadedAt">, pdf: Uint8Array, pages: string[]): Promise<RoDocument> {
    const doc: RoDocument = { ...meta, id: randomUUID().slice(0, 8), uploadedAt: new Date().toISOString() };
    mkdirSync(join(this.dir, "docs", safe(id)), { recursive: true });
    writeFileSync(this.docPath(id, doc.id), pdf);
    writeFileSync(this.pagesPath(id, doc.id), JSON.stringify(pages));
    await this.update((db) => {
      const ro = db.ros[id];
      if (!ro) throw new Error("RO not found");
      ro.documents.push(doc);
      ro.updatedAt = doc.uploadedAt;
    });
    return doc;
  }

  readDocument(id: string, docId: string): { pdf: Buffer; pages: string[] } {
    return {
      pdf: readFileSync(this.docPath(id, docId)),
      pages: JSON.parse(readFileSync(this.pagesPath(id, docId), "utf8")),
    };
  }

  async removeDocument(id: string, docId: string): Promise<void> {
    await this.update((db) => {
      const ro = db.ros[id];
      if (!ro) return;
      ro.documents = ro.documents.filter((d) => d.id !== docId);
      // Findings that rest on a removed document go with it.
      if (ro.ai) {
        ro.ai.findings = ro.ai.findings.filter((f) => f.citation?.documentId !== docId);
        for (const [k, c] of Object.entries(ro.ai.evidence)) if (c.documentId === docId) delete ro.ai.evidence[k];
      }
    });
    rmSync(this.docPath(id, docId), { force: true });
    rmSync(this.pagesPath(id, docId), { force: true });
  }

  async removeRo(id: string): Promise<void> {
    await this.update((db) => {
      delete db.ros[id];
    });
    rmSync(join(this.dir, "docs", safe(id)), { recursive: true, force: true });
  }
}

export function roId(roNumber: string): string {
  return safe(roNumber.trim().toLowerCase().replace(/\s+/g, "-")) || "ro";
}

function safe(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, "");
}

/** E01 < S01 < S02 ... */
export function versionRank(v: string): number {
  const m = /^([ES])\s*0*(\d+)$/i.exec(v.trim());
  if (!m) return 500;
  return (m[1].toUpperCase() === "E" ? 0 : 100) + Number(m[2]);
}

let singleton: FileStore | null = null;
export function store(): FileStore {
  return (singleton ??= new FileStore());
}
