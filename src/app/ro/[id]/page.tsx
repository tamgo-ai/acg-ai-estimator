"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { supplementText, type AuditResult, type Finding, type NormalizedLine, type RoFlags } from "@/engine";
import type { StoredRo } from "@/store/types";
import { TopBar, api, json, usd } from "../../ui";

interface Data {
  stored: StoredRo;
  audit: AuditResult;
  approvedTotal: number;
  lines: NormalizedLine[];
  aiConfigured: boolean;
  libraryCount: number;
}

const FLAGS: Array<{ key: keyof RoFlags; label: string }> = [
  { key: "frontRadar", label: "Front radar" },
  { key: "windshieldCamera", label: "Windshield camera" },
  { key: "blindSpot", label: "Blind spot sensors" },
  { key: "airbagDeployed", label: "Airbag deployed" },
];

export default function RoPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<number[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const versionRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/ros/${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the RO");
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const patch = useCallback(
    async (body: unknown) => {
      setError(null);
      setCopied(false);
      try {
        await api(`/api/ros/${id}`, json("PATCH", body));
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Update failed");
      }
    },
    [id, load],
  );

  if (!data) {
    return (
      <div className="shell">
        <TopBar />
        <main className="page">{error ? <p className="notice error">{error}</p> : <p className="muted">Loading…</p>}</main>
      </div>
    );
  }

  const { stored, audit, lines } = data;
  const latest = stored.versions.at(-1)!;
  const h = latest.ro.header;
  const check = latest.check;
  const blocked = !!check && check.checked && !check.ok;
  const approved = audit.findings.filter((f) => stored.decisions[f.id]?.status === "approved");
  const approvedCount = Object.values(stored.decisions).filter((d) => d.status === "approved").length;
  const paidTotal = Object.values(stored.outcomes).reduce((s, o) => s + (o.amountPaid ?? 0), 0);
  const estimateTotal = lines.reduce((s, l) => s + l.value, 0);

  async function uploadVersion(file: File) {
    setBusy("version");
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api<{ id: string }>("/api/ros", { method: "POST", body: form });
      if (res.id !== id) router.push(`/ro/${res.id}`);
      else await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    }
    setBusy(null);
    if (versionRef.current) versionRef.current.value = "";
  }

  async function uploadDoc(file: File) {
    setBusy("doc");
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      await api(`/api/ros/${id}/documents`, { method: "POST", body: form });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    }
    setBusy(null);
    if (docRef.current) docRef.current.value = "";
  }

  async function removeDoc(docId: string) {
    await api(`/api/ros/${id}/documents?doc=${docId}`, { method: "DELETE" }).catch((e) => setError(e.message));
    await load();
  }

  async function review() {
    setBusy("review");
    setError(null);
    setNote(null);
    try {
      const r = await api<{ added: number; evidence: number; rejected: number }>(`/api/ros/${id}/review`, { method: "POST" });
      setNote(`AI review: ${r.added} new, ${r.evidence} rule findings backed by a document, ${r.rejected} discarded by the checks.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI review failed");
    }
    setBusy(null);
  }

  async function copySupplement() {
    await navigator.clipboard.writeText(supplementText(h, approved));
    setCopied(true);
  }

  const canReview = stored.documents.length > 0 || data.libraryCount > 0;

  return (
    <div className="shell">
      <TopBar>
        <button className="btn" disabled={busy !== null} onClick={() => versionRef.current?.click()}>
          {busy === "version" ? "Reading…" : "Add supplement version"}
        </button>
        <button className="btn primary" disabled={approved.length === 0 || !stored.attested} onClick={copySupplement}>
          {copied ? "Copied" : `Copy approved lines (${approved.length})`}
        </button>
        <input ref={versionRef} type="file" accept=".pdf,.json" hidden onChange={(e) => e.target.files?.[0] && uploadVersion(e.target.files[0])} />
      </TopBar>

      <section className="strip" aria-label="Summary">
        <div>
          <div className="kicker">
            RO {h.roNumber} · {stored.versions.map((v) => v.version).join(" → ")}
          </div>
          <div className="vehicle">{[h.year, h.make, h.model].filter(Boolean).join(" ") || "Vehicle not read"}</div>
          <div className="sub">{h.insurer ?? "Insurer not read"}</div>
        </div>
        <div>
          <div className="kicker">Estimate as written</div>
          <div className="figure">{usd(estimateTotal)}</div>
        </div>
        <div>
          <div className="kicker">Recoverable</div>
          <div className="figure hero">{blocked ? "—" : usd(audit.totalRecoverable)}</div>
          <div className="sub">{blocked ? "parse needs review" : `+ ${audit.unpricedCount} lines priced from the database`}</div>
        </div>
        <div>
          <div className="kicker">Approved</div>
          <div className="figure">{usd(data.approvedTotal)}</div>
          <div className="sub">
            {approvedCount} lines approved · {approved.length} still to submit
          </div>
        </div>
        <div>
          <div className="kicker">Paid by insurer</div>
          <div className="figure">{usd(paidTotal)}</div>
          <div className="sub">
            {Object.keys(stored.outcomes).length} insurer {Object.keys(stored.outcomes).length === 1 ? "response" : "responses"} recorded
          </div>
        </div>
      </section>

      <main className="work">
        <div style={{ display: "grid", gap: 24 }}>
          <section className="panel" aria-label="Estimate">
            <header>
              <h2>Estimate</h2>
              <span className="count">
                {lines.length} lines · {latest.version}
              </span>
            </header>
            <div className="flags">
              <span className="kicker">Confirm equipment</span>
              {FLAGS.map((f) => (
                <button key={f.key} className="chip" aria-pressed={!!h.flags?.[f.key]} onClick={() => patch({ flags: { [f.key]: !h.flags?.[f.key] } })}>
                  {f.label}
                </button>
              ))}
            </div>
            {check && !check.ok && (
              <div className={`notice ${check.checked ? "error" : ""}`} role="alert">
                {check.checked ? "The lines do not add up to the totals printed on the PDF. Fix the parse before auditing." : "Totals were not verified against the PDF."}
                <ul>
                  {check.issues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </div>
            )}
            <table className="lines">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Op</th>
                  <th>Description</th>
                  <th className="num">Labor</th>
                  <th className="num">Paint</th>
                  <th className="num">Value</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.lineNo} className={hover.includes(l.lineNo) ? "hit" : undefined}>
                    <td className="ln">{l.lineNo}</td>
                    <td className="op">{l.op}</td>
                    <td>
                      {l.section && <span className="sec">{l.section}</span>}
                      {l.description}
                    </td>
                    <td className="num">{l.laborHours != null ? l.laborHours.toFixed(1) : ""}</td>
                    <td className="num">{l.paintHours != null ? l.paintHours.toFixed(1) : ""}</td>
                    <td className="num">{usd(l.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="panel" aria-label="OEM procedures">
            <header>
              <h2>OEM procedures for this RO</h2>
              <span className="count">{stored.documents.length} attached</span>
              <div className="spacer" />
              <button className="btn light small" disabled={busy !== null} onClick={() => docRef.current?.click()}>
                {busy === "doc" ? "Reading…" : "Attach PDF"}
              </button>
              <input ref={docRef} type="file" accept=".pdf,application/pdf" hidden onChange={(e) => e.target.files?.[0] && uploadDoc(e.target.files[0])} />
            </header>
            {stored.documents.length === 0 ? (
              <p className="none">
                Download the procedure for this vehicle from the manufacturer&apos;s portal and attach it here. It is read for this
                RO only.
              </p>
            ) : (
              <div className="docs">
                {stored.documents.map((d) => (
                  <div className="doc" key={d.id}>
                    <span className="t">{d.title}</span>
                    <span className="muted">
                      {d.pages} page{d.pages === 1 ? "" : "s"}
                    </span>
                    {d.hasText ? <span className="badge ok">Text checked</span> : <span className="badge unverified">Scan: quotes not checkable</span>}
                    <span className="spacer" />
                    <button className="linkbtn" onClick={() => removeDoc(d.id)}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="attest" style={{ alignItems: "center" }}>
              <button className="btn light small" disabled={busy !== null || !data.aiConfigured || !canReview} onClick={review}>
                {busy === "review" ? "Reviewing…" : stored.ai ? "Run AI review again" : "Run AI review"}
              </button>
              <span className="muted">
                {!data.aiConfigured
                  ? "The AI review is off: the server has no ANTHROPIC_API_KEY."
                  : !canReview
                    ? "Attach a procedure or add a library source first."
                    : stored.ai
                      ? `Last run ${new Date(stored.ai.ranAt).toLocaleString()} · ${stored.ai.rejected.length} suggestions discarded by the checks`
                      : `Reads the estimate against ${stored.documents.length} procedure(s) and ${data.libraryCount} library source(s). Every finding must quote the document.`}
              </span>
            </div>
          </section>
        </div>

        <section className="panel" aria-label="Findings">
          <header>
            <h2>Missing from the estimate</h2>
            <span className="count">{blocked ? "on hold" : `${audit.findings.length} findings`}</span>
          </header>
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          {note && <p className="notice">{note}</p>}
          {audit.warnings.map((w) => (
            <p key={w} className="notice">
              {w}
            </p>
          ))}
          {!blocked && audit.findings.length === 0 && <p className="none">Nothing missing under the current rules.</p>}
          {!blocked && (
            <div className="findings">
              {audit.findings.map((f) => (
                <FindingCard
                  key={f.id}
                  f={f}
                  decision={stored.decisions[f.id]?.status}
                  outcome={stored.outcomes[f.id]}
                  onHover={setHover}
                  onDecide={(status) => patch({ decision: { findingId: f.id, status: stored.decisions[f.id]?.status === status ? null : status } })}
                  onOutcome={(result, amountPaid) => patch({ outcome: { findingId: f.id, result, amountPaid } })}
                />
              ))}
            </div>
          )}
          {!blocked && audit.findings.length > 0 && (
            <label className="attest">
              <input
                type="checkbox"
                checked={stored.attested}
                onChange={(e) => {
                  const attested = e.target.checked;
                  // Reflect the tick at once; the server copy follows.
                  setData((d) => (d ? { ...d, stored: { ...d.stored, attested } } : d));
                  patch({ attested });
                }}
              />
              <span>
                I confirm every approved operation is performed on this vehicle and is required for this repair. Required before
                copying lines to a supplement.
              </span>
            </label>
          )}
        </section>
      </main>
    </div>
  );
}

function FindingCard({
  f,
  decision,
  outcome,
  onHover,
  onDecide,
  onOutcome,
}: {
  f: Finding;
  decision?: "approved" | "dismissed";
  outcome?: { result: "paid" | "partial" | "denied"; amountPaid: number | null };
  onHover: (lines: number[]) => void;
  onDecide: (s: "approved" | "dismissed") => void;
  onOutcome: (result: "paid" | "partial" | "denied" | null, amountPaid: number | null) => void;
}) {
  const s = f.suggestedLine;
  const [amount, setAmount] = useState<string>(outcome?.amountPaid != null ? String(outcome.amountPaid) : f.amount != null ? String(f.amount) : "");
  const paidValue = amount === "" ? null : Number(amount);
  return (
    <article className={`finding ${decision ?? ""}`} onMouseEnter={() => onHover(f.triggerLines)} onMouseLeave={() => onHover([])}>
      <div>
        <h3>{f.title}</h3>
        <div className="suggest">
          {s.op} · {s.description}
          {s.hours != null ? ` · ${s.hours.toFixed(1)} h ${s.laborType}` : ""}
        </div>
      </div>
      <div className="amount">
        {f.amount != null ? usd(f.amount) : "Per database"}
        <small>{f.amount == null ? " " : f.hoursBasis === "placeholder" ? "default time — calibrate" : f.hoursBasis === "shop" ? "shop time" : " "}</small>
      </div>
      <p className="why">{f.justification}</p>
      {f.citation && (
        <div className="cite">
          <q>{f.citation.quote}</q>
          <small>
            {f.citation.documentTitle}
            {f.citation.page ? `, page ${f.citation.page}` : ""} ·{" "}
            {f.citation.verified ? "quote found in the document" : "scanned document: check the quote yourself"}
          </small>
        </div>
      )}
      <div className="meta">
        <span className="badge cat">{f.category}</span>
        {f.origin === "ai" && <span className="badge ai">AI · from document</span>}
        {f.origin === "rule" && (f.verified ? <span className="badge ok">Verified rule</span> : <span className="badge unverified">Unverified rule</span>)}
        {f.origin === "rule" && (
          <span className="pay" title={`${f.payEvidence} past outcomes with this insurer`}>
            <i style={{ ["--p" as string]: `${Math.round(f.payProbability * 100)}%` }} />
            {Math.round(f.payProbability * 100)}% paid{f.payEvidence === 0 ? " (no history yet)" : ` (${f.payEvidence} on file)`}
          </span>
        )}
        {f.triggerLines.length > 0 && <span>from line {f.triggerLines.join(", ")}</span>}
        {f.origin === "rule" && (
          <span>
            {f.source.url ? (
              <a href={f.source.url} target="_blank" rel="noreferrer">
                {f.source.title}
              </a>
            ) : (
              f.source.title
            )}
          </span>
        )}
      </div>
      <div className="actions">
        <button className={`act ${decision === "approved" ? "on" : ""}`} aria-pressed={decision === "approved"} onClick={() => onDecide("approved")}>
          {decision === "approved" ? "Approved" : "Approve"}
        </button>
        <button className={`act ${decision === "dismissed" ? "off" : ""}`} aria-pressed={decision === "dismissed"} onClick={() => onDecide("dismissed")}>
          {decision === "dismissed" ? "Dismissed" : "Not performed"}
        </button>
      </div>
      {decision === "approved" && (
        <div className="outcome">
          <span className="muted">Insurer response</span>
          <button className={`act paid ${outcome?.result === "paid" ? "on" : ""}`} aria-pressed={outcome?.result === "paid"} onClick={() => onOutcome(outcome?.result === "paid" ? null : "paid", paidValue)}>
            Paid
          </button>
          <button className={`act paid ${outcome?.result === "partial" ? "on" : ""}`} aria-pressed={outcome?.result === "partial"} onClick={() => onOutcome(outcome?.result === "partial" ? null : "partial", paidValue)}>
            Partial
          </button>
          <button className={`act denied ${outcome?.result === "denied" ? "on" : ""}`} aria-pressed={outcome?.result === "denied"} onClick={() => onOutcome(outcome?.result === "denied" ? null : "denied", 0)}>
            Denied
          </button>
          <label className="muted" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            $ paid
            <input className="inline-input" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount paid" />
          </label>
        </div>
      )}
    </article>
  );
}
