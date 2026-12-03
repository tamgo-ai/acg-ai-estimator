"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import sample from "../../fixtures/sample-estimate.json";
import { TopBar, api, json, usd } from "./ui";

interface Row {
  id: string;
  roNumber: string;
  vehicle: string;
  insurer: string | null;
  version: string;
  versions: number;
  findings: number;
  recoverable: number;
  approved: number;
  paid: number;
  documents: number;
  blocked: boolean;
  updatedAt: string;
}

export default function Home() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    api<{ ros: Row[] }>("/api/ros")
      .then((d) => setRows(d.ros))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const { id } = await api<{ id: string }>("/api/ros", { method: "POST", body: form });
      router.push(`/ro/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
      setBusy(false);
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  async function demo() {
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>("/api/ros", json("POST", { ro: sample }));
      router.push(`/ro/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the demo");
      setBusy(false);
    }
  }

  const total = (k: "recoverable" | "approved" | "paid") => (rows ?? []).reduce((s, r) => s + r[k], 0);

  return (
    <div className="shell">
      <TopBar>
        <button className="btn primary" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? "Reading estimate…" : "Upload estimate"}
        </button>
        <input ref={fileRef} type="file" accept=".pdf,.json,application/pdf,application/json" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </TopBar>

      {rows && rows.length === 0 ? (
        <main className="empty">
          <div>
            <h1>Every operation you perform, on the estimate.</h1>
            <p>
              Upload a CCC ONE estimate. The auditor reads every line and lists the required operations that are missing, with
              dollars and the reference behind each one. Upload the supplement later under the same RO number and the system
              learns from it.
            </p>
            <div className="row">
              <button className="btn primary" disabled={busy} onClick={() => fileRef.current?.click()}>
                Upload estimate (PDF or JSON)
              </button>
              <button className="btn" disabled={busy} onClick={demo}>
                Open demo RO
              </button>
            </div>
            {error && (
              <p role="alert" style={{ color: "#8f1420", marginTop: 18 }}>
                {error}
              </p>
            )}
          </div>
        </main>
      ) : (
        <main className="page">
          <div className="page-head">
            <div>
              <h1>Repair orders</h1>
              <p>Upload an estimate to audit it. Upload a supplement with the same RO number to add a version.</p>
            </div>
          </div>
          {error && (
            <p className="notice error" role="alert" style={{ borderRadius: 10 }}>
              {error}
            </p>
          )}
          <div className="tiles">
            <div>
              <div className="kicker">Repair orders</div>
              <div className="figure">{rows?.length ?? "—"}</div>
            </div>
            <div>
              <div className="kicker">Recoverable now</div>
              <div className="figure hero">{rows ? usd(total("recoverable")) : "—"}</div>
            </div>
            <div>
              <div className="kicker">Approved</div>
              <div className="figure">{rows ? usd(total("approved")) : "—"}</div>
            </div>
            <div>
              <div className="kicker">Paid by insurers</div>
              <div className="figure">{rows ? usd(total("paid")) : "—"}</div>
            </div>
          </div>
          <section className="panel">
            <table className="grid">
              <thead>
                <tr>
                  <th>RO</th>
                  <th>Vehicle</th>
                  <th>Insurer</th>
                  <th>Version</th>
                  <th className="num">Findings</th>
                  <th className="num">Recoverable</th>
                  <th className="num">Approved</th>
                  <th className="num">Paid</th>
                  <th className="num">Procedures</th>
                </tr>
              </thead>
              <tbody>
                {(rows ?? []).map((r) => (
                  <tr key={r.id} className="link" onClick={() => router.push(`/ro/${r.id}`)}>
                    <td>
                      <b>{r.roNumber}</b>
                    </td>
                    <td>{r.vehicle || <span className="muted">not read</span>}</td>
                    <td>{r.insurer ?? <span className="muted">—</span>}</td>
                    <td className="mono">
                      {r.version}
                      {r.versions > 1 ? ` · ${r.versions} versions` : ""}
                    </td>
                    <td className="num">{r.blocked ? <span className="badge unverified">Review parse</span> : r.findings}</td>
                    <td className="num">{usd(r.recoverable)}</td>
                    <td className="num">{usd(r.approved)}</td>
                    <td className="num">{usd(r.paid)}</td>
                    <td className="num">{r.documents}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </main>
      )}
    </div>
  );
}
