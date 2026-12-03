"use client";

import { useMemo, useRef, useState } from "react";
import sample from "../../fixtures/sample-estimate.json";
import {
  CORE_RULES,
  RepairOrder,
  auditRo,
  normalize,
  supplementText,
  type Finding,
  type RoFlags,
} from "@/engine";
import type { ParseCheck } from "@/parser/validate";

type Decision = "approved" | "dismissed";

const FLAGS: Array<{ key: keyof RoFlags; label: string }> = [
  { key: "frontRadar", label: "Front radar" },
  { key: "windshieldCamera", label: "Windshield camera" },
  { key: "blindSpot", label: "Blind spot sensors" },
  { key: "airbagDeployed", label: "Airbag deployed" },
];

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

export default function Page() {
  const [ro, setRo] = useState<RepairOrder | null>(null);
  const [check, setCheck] = useState<ParseCheck | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [hover, setHover] = useState<number[]>([]);
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const result = useMemo(() => (ro ? auditRo(ro, CORE_RULES) : null), [ro]);
  const lines = useMemo(() => (ro ? normalize(ro) : []), [ro]);
  const blocked = check !== null && check.checked && !check.ok;

  const approved = result?.findings.filter((f) => decisions[f.id] === "approved") ?? [];
  const approvedTotal = approved.reduce((s, f) => s + (f.amount ?? 0), 0);
  const estimateTotal = lines.reduce((s, l) => s + l.value, 0);

  function load(next: RepairOrder, nextCheck: ParseCheck | null) {
    setRo(next);
    setCheck(nextCheck);
    setDecisions({});
    setAttested(false);
    setError(null);
    setCopied(false);
  }

  async function onFile(file: File) {
    setBusy(true);
    setError(null);
    try {
      if (file.name.toLowerCase().endsWith(".json")) {
        load(RepairOrder.parse(JSON.parse(await file.text())), null);
      } else {
        const form = new FormData();
        form.append("file", file);
        const res = await fetch("/api/parse", { method: "POST", body: form });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Could not read the PDF.");
        load(RepairOrder.parse(body.ro), body.check);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the file.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function toggleFlag(key: keyof RoFlags) {
    if (!ro) return;
    setRo({ ...ro, header: { ...ro.header, flags: { ...ro.header.flags, [key]: !ro.header.flags?.[key] } } });
  }

  function decide(f: Finding, d: Decision) {
    setCopied(false);
    setDecisions((prev) => {
      const next = { ...prev };
      if (next[f.id] === d) delete next[f.id];
      else next[f.id] = d;
      return next;
    });
  }

  async function copySupplement() {
    if (!ro) return;
    await navigator.clipboard.writeText(supplementText(ro.header, approved));
    setCopied(true);
  }

  const picker = (
    <input
      ref={fileRef}
      type="file"
      accept=".pdf,.json,application/pdf,application/json"
      hidden
      onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
    />
  );

  if (!ro || !result) {
    return (
      <div className="shell">
        <div className="top">
          <div className="brand">
            <b>ACG</b> RO AUDITOR
          </div>
        </div>
        <div />
        <main className="empty">
          <div>
            <h1>Every operation you perform, on the estimate.</h1>
            <p>
              Drop a CCC ONE estimate. The auditor reads every line and lists the required operations that are missing, with
              dollars and the reference that backs each one.
            </p>
            <div className="row">
              <button className="btn primary" disabled={busy} onClick={() => fileRef.current?.click()}>
                {busy ? "Reading estimate…" : "Upload estimate (PDF or JSON)"}
              </button>
              <button className="btn" disabled={busy} onClick={() => load(RepairOrder.parse(sample), null)}>
                Open sample RO
              </button>
            </div>
            {error && (
              <p role="alert" style={{ color: "#8f1420", marginTop: 18 }}>
                {error}
              </p>
            )}
            {picker}
          </div>
        </main>
      </div>
    );
  }

  const h = ro.header;
  return (
    <div className="shell">
      <div className="top">
        <div className="brand">
          <b>ACG</b> RO AUDITOR <span>{h.shop}</span>
        </div>
        <div className="spacer" />
        <button className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? "Reading…" : "New estimate"}
        </button>
        <button className="btn primary" disabled={approved.length === 0 || !attested} onClick={copySupplement}>
          {copied ? "Copied" : `Copy approved lines (${approved.length})`}
        </button>
        {picker}
      </div>

      <section className="strip" aria-label="Summary">
        <div>
          <div className="kicker">
            RO {h.roNumber} · {h.version ?? "E01"}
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
          <div className="figure hero">{blocked ? "—" : usd(result.totalRecoverable)}</div>
          <div className="sub">{blocked ? "parse needs review" : `+ ${result.unpricedCount} lines priced from the database`}</div>
        </div>
        <div>
          <div className="kicker">Approved</div>
          <div className="figure">{usd(approvedTotal)}</div>
          <div className="sub">
            {approved.length} of {result.findings.length} findings
          </div>
        </div>
        <div>
          <div className="kicker">Uplift on estimate</div>
          <div className="figure">
            {estimateTotal > 0 && !blocked ? `${((result.totalRecoverable / estimateTotal) * 100).toFixed(1)}%` : "—"}
          </div>
        </div>
      </section>

      <main className="work">
        <section className="panel" aria-label="Estimate">
          <header>
            <h2>Estimate</h2>
            <span className="count">{lines.length} lines</span>
          </header>
          <div className="flags">
            <span className="kicker">Confirm equipment</span>
            {FLAGS.map((f) => (
              <button key={f.key} className="chip" aria-pressed={!!h.flags?.[f.key]} onClick={() => toggleFlag(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          {check && !check.ok && (
            <div className={`notice ${check.checked ? "error" : ""}`} role="alert">
              {check.checked
                ? "The lines do not add up to the totals printed on the PDF. Fix the parse before auditing."
                : "Totals were not verified against the PDF."}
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

        <section className="panel" aria-label="Findings">
          <header>
            <h2>Missing from the estimate</h2>
            <span className="count">{blocked ? "on hold" : `${result.findings.length} findings`}</span>
          </header>
          {result.warnings.map((w) => (
            <p key={w} className="notice">
              {w}
            </p>
          ))}
          {!blocked && (
            <div className="findings">
              {result.findings.map((f) => {
                const d = decisions[f.id];
                const s = f.suggestedLine;
                return (
                  <article
                    key={f.id}
                    className={`finding ${d ?? ""}`}
                    onMouseEnter={() => setHover(f.triggerLines)}
                    onMouseLeave={() => setHover([])}
                  >
                    <div>
                      <h3>{f.title}</h3>
                      <div className="suggest">
                        {s.op} · {s.description}
                        {s.hours != null ? ` · ${s.hours.toFixed(1)} h ${s.laborType}` : ""}
                      </div>
                    </div>
                    <div className="amount">
                      {f.amount != null ? usd(f.amount) : "Per database"}
                      <small>{f.hoursBasis === "placeholder" && f.amount != null ? "default time — calibrate" : " "}</small>
                    </div>
                    <p className="why">{f.justification}</p>
                    <div className="meta">
                      <span className="badge cat">{f.category}</span>
                      {!f.verified && <span className="badge unverified">Unverified rule</span>}
                      <span className="pay" title={`${f.payEvidence} past outcomes with this insurer`}>
                        <i style={{ ["--p" as string]: `${Math.round(f.payProbability * 100)}%` }} />
                        {Math.round(f.payProbability * 100)}% paid{f.payEvidence === 0 ? " (no history yet)" : ""}
                      </span>
                      {f.triggerLines.length > 0 && <span>from line {f.triggerLines.join(", ")}</span>}
                      <span>
                        {f.source.url ? (
                          <a href={f.source.url} target="_blank" rel="noreferrer">
                            {f.source.title}
                          </a>
                        ) : (
                          f.source.title
                        )}
                      </span>
                    </div>
                    <div className="actions">
                      <button className={`act ${d === "approved" ? "on" : ""}`} aria-pressed={d === "approved"} onClick={() => decide(f, "approved")}>
                        {d === "approved" ? "Approved" : "Approve"}
                      </button>
                      <button className={`act ${d === "dismissed" ? "off" : ""}`} aria-pressed={d === "dismissed"} onClick={() => decide(f, "dismissed")}>
                        {d === "dismissed" ? "Dismissed" : "Not performed"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {!blocked && (
            <label className="attest">
              <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} />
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
