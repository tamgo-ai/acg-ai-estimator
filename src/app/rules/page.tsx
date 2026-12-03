"use client";

import { useCallback, useEffect, useState } from "react";
import { TopBar, api, json } from "../ui";

interface RuleRow {
  id: string;
  title: string;
  category: string;
  justification: string;
  source: { title: string; url?: string | null };
  defaultHours: number | null;
  hoursNote: string;
  hours: number | null;
  verified: boolean;
  verifiedBy: string | null;
  verifiedAt: string | null;
  active: boolean;
}

export default function Rules() {
  const [rules, setRules] = useState<RuleRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");

  useEffect(() => {
    try {
      setName(localStorage.getItem("acg-estimator-name") ?? "");
    } catch {
      /* storage unavailable: the name is typed each visit */
    }
  }, []);

  const load = useCallback(() => {
    api<{ rules: RuleRow[] }>("/api/rules")
      .then((d) => setRules(d.rules))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function patch(body: Record<string, unknown>) {
    setError(null);
    try {
      await api("/api/rules", json("PATCH", body));
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    }
  }

  function saveName(v: string) {
    setName(v);
    try {
      localStorage.setItem("acg-estimator-name", v);
    } catch {
      /* ignore */
    }
  }

  const verified = rules?.filter((r) => r.verified).length ?? 0;

  return (
    <div className="shell">
      <TopBar />
      <main className="page">
        <div className="page-head">
          <div>
            <h1>Rules</h1>
            <p>
              {rules ? `${verified} of ${rules.length} rules verified.` : ""} A senior estimator checks the trigger, the wording and
              the source of each rule, sets the shop&apos;s time, and signs it off. Unverified rules still run and are marked on
              every finding.
            </p>
          </div>
          <div className="spacer" />
          <label className="form" style={{ padding: 0, minWidth: 260 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>Signing off as</span>
            <input type="text" value={name} onChange={(e) => saveName(e.target.value)} placeholder="Your name" />
          </label>
        </div>
        {error && (
          <p className="notice error" role="alert" style={{ borderRadius: 10 }}>
            {error}
          </p>
        )}
        <section className="panel">
          <table className="grid">
            <thead>
              <tr>
                <th>Rule</th>
                <th>Source</th>
                <th className="num">Default time</th>
                <th className="num">Shop time (h)</th>
                <th>Sign-off</th>
                <th>Use</th>
              </tr>
            </thead>
            <tbody>
              {(rules ?? []).map((r) => (
                <tr key={r.id} style={r.active ? undefined : { opacity: 0.5 }}>
                  <td style={{ maxWidth: 460 }}>
                    <b>{r.title}</b> <span className="badge cat">{r.category}</span>
                    <div className="muted" style={{ marginTop: 4 }}>
                      {r.justification}
                    </div>
                  </td>
                  <td style={{ maxWidth: 260 }} className="muted">
                    {r.source.url ? (
                      <a href={r.source.url} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>
                        {r.source.title}
                      </a>
                    ) : (
                      r.source.title
                    )}
                  </td>
                  <td className="num">
                    {r.defaultHours != null ? r.defaultHours.toFixed(1) : "—"}
                    <div className="muted" style={{ fontSize: 12 }}>
                      {r.hoursNote}
                    </div>
                  </td>
                  <td className="num">
                    <input
                      className="inline-input"
                      type="number"
                      min="0"
                      step="0.1"
                      defaultValue={r.hours ?? ""}
                      key={`${r.id}:${r.hours}`}
                      aria-label={`Shop time for ${r.title}`}
                      onBlur={(e) => {
                        const v = e.target.value === "" ? null : Number(e.target.value);
                        if (v !== r.hours) patch({ id: r.id, hours: v });
                      }}
                    />
                  </td>
                  <td>
                    <button className="switch" aria-pressed={r.verified} onClick={() => patch({ id: r.id, verified: !r.verified, verifiedBy: name })}>
                      {r.verified ? "Verified" : "Verify"}
                    </button>
                    {r.verified && r.verifiedBy && (
                      <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                        {r.verifiedBy} · {r.verifiedAt ? new Date(r.verifiedAt).toLocaleDateString() : ""}
                      </div>
                    )}
                  </td>
                  <td>
                    <button className="switch" aria-pressed={r.active} onClick={() => patch({ id: r.id, active: !r.active })}>
                      {r.active ? "On" : "Off"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    </div>
  );
}
