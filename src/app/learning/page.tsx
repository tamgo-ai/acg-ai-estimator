"use client";

import { useEffect, useState } from "react";
import type { Learning } from "@/store/derive";
import { TopBar, api, pct, usd } from "../ui";

export default function LearningPage() {
  const [d, setD] = useState<Learning | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Learning>("/api/learning")
      .then(setD)
      .catch((e) => setError(e.message));
  }, []);

  return (
    <div className="shell">
      <TopBar />
      <main className="page">
        <div className="page-head">
          <div>
            <h1>Learning</h1>
            <p>
              Recomputed from what is stored every time this page opens. An RO with a supplement on file teaches the system what
              the first estimate missed; a recorded insurer response teaches it what gets paid.
            </p>
          </div>
        </div>
        {error && <p className="notice error">{error}</p>}
        {d && (
          <>
            <div className="tiles">
              <div>
                <div className="kicker">Repair orders</div>
                <div className="figure">{d.roCount}</div>
                <div className="sub">{d.pairCount} with a supplement on file</div>
              </div>
              <div>
                <div className="kicker">Caught on first estimate</div>
                <div className="figure hero">{d.recall ? pct(d.recall.recall) : "—"}</div>
                <div className="sub">{d.recall ? `${d.recall.caught} of ${d.recall.catchable} supplement lines` : "needs an RO with a supplement"}</div>
              </div>
              <div>
                <div className="kicker">Proposed</div>
                <div className="figure">{usd(d.totals.proposed)}</div>
              </div>
              <div>
                <div className="kicker">Approved</div>
                <div className="figure">{usd(d.totals.approved)}</div>
              </div>
              <div>
                <div className="kicker">Paid</div>
                <div className="figure">{usd(d.totals.paid)}</div>
              </div>
            </div>

            <section className="panel">
              <header>
                <h2>Rules to write next</h2>
                <span className="count">supplement lines no rule covers</span>
              </header>
              {d.candidates.length === 0 ? (
                <p className="none">{d.pairCount === 0 ? "Upload a supplement for an RO already on file to see what the first estimate missed." : "Every supplement line on file is covered by a rule."}</p>
              ) : (
                <table className="grid">
                  <thead>
                    <tr>
                      <th>Example line</th>
                      <th>Pattern</th>
                      <th className="num">ROs</th>
                      <th className="num">Share of ROs</th>
                      <th className="num">Dollars added</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.candidates.slice(0, 40).map((c) => (
                      <tr key={c.signature}>
                        <td>
                          <b>{c.examples[0]}</b>
                        </td>
                        <td className="mono muted">{c.signature}</td>
                        <td className="num">{c.roCount}</td>
                        <td className="num">{pct(c.shareOfRos)}</td>
                        <td className="num">{usd(c.totalDollars)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="panel">
              <header>
                <h2>Rule performance</h2>
              </header>
              {d.rules.length === 0 ? (
                <p className="none">No rule has fired yet.</p>
              ) : (
                <table className="grid">
                  <thead>
                    <tr>
                      <th>Rule</th>
                      <th className="num">Fired</th>
                      <th className="num">Approved</th>
                      <th className="num">Not performed</th>
                      <th className="num">Paid</th>
                      <th className="num">Denied</th>
                      <th className="num">Dollars paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.rules.map((r) => (
                      <tr key={r.ruleId}>
                        <td>
                          <b>{r.title}</b>
                        </td>
                        <td className="num">{r.fired}</td>
                        <td className="num">{r.approved}</td>
                        <td className="num">{r.dismissed}</td>
                        <td className="num">{r.paid}</td>
                        <td className="num">{r.denied}</td>
                        <td className="num">{usd(r.dollarsPaid)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="panel">
              <header>
                <h2>By insurer</h2>
              </header>
              {d.byInsurer.length === 0 ? (
                <p className="none">No repair orders yet.</p>
              ) : (
                <table className="grid">
                  <thead>
                    <tr>
                      <th>Insurer</th>
                      <th className="num">ROs</th>
                      <th className="num">Approved</th>
                      <th className="num">Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.byInsurer.map((i) => (
                      <tr key={i.insurer}>
                        <td>
                          <b>{i.insurer}</b>
                        </td>
                        <td className="num">{i.ros}</td>
                        <td className="num">{usd(i.approved)}</td>
                        <td className="num">{usd(i.paid)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
