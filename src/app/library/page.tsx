"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LibrarySource } from "@/store/types";
import { TopBar, api } from "../ui";

const KINDS: Array<[LibrarySource["kind"], string]> = [
  ["oem_statement", "OEM position statement"],
  ["internal", "ACG standard / note"],
  ["scrs", "SCRS guide note"],
  ["p_pages", "P-pages note"],
  ["deg", "DEG inquiry"],
  ["icar", "I-CAR RTS"],
];

export default function Library() {
  const [items, setItems] = useState<LibrarySource[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const load = useCallback(() => {
    api<{ library: LibrarySource[] }>("/api/library")
      .then((d) => setItems(d.library))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/library", { method: "POST", body: new FormData(e.currentTarget) });
      formRef.current?.reset();
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the source");
    }
    setBusy(false);
  }

  async function remove(id: string) {
    await api(`/api/library?id=${id}`, { method: "DELETE" }).catch((e) => setError(e.message));
    load();
  }

  return (
    <div className="shell">
      <TopBar />
      <main className="page">
        <div className="page-head">
          <div>
            <h1>Library</h1>
            <p>
              Knowledge that applies to many repairs: position statements, ACG standards, notes on what an insurer accepts. The AI
              review reads the sources that match the vehicle&apos;s make on every RO. Procedures for one specific vehicle go on
              that RO instead.
            </p>
          </div>
        </div>

        <section className="panel">
          <header>
            <h2>Add a source</h2>
          </header>
          <form ref={formRef} className="form" onSubmit={add}>
            <div className="row2">
              <label>
                Title
                <input type="text" name="title" required placeholder="BMW position statement — diagnostic scanning" />
              </label>
              <label>
                Type
                <select name="kind" defaultValue="oem_statement">
                  {KINDS.map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Make (blank = all makes)
                <input type="text" name="make" placeholder="BMW" />
              </label>
            </div>
            <label>
              Link to the original
              <input type="url" name="url" placeholder="https://" />
            </label>
            <label>
              Text — paste the public statement or write the note in your own words
              <textarea name="text" />
            </label>
            <label>
              …or upload the PDF and its text is read for you
              <input type="file" name="file" accept=".pdf,application/pdf" />
            </label>
            <div className="foot">
              <button className="btn light" disabled={busy}>
                {busy ? "Adding…" : "Add to library"}
              </button>
              {error && (
                <span role="alert" style={{ color: "#8f1420" }}>
                  {error}
                </span>
              )}
            </div>
          </form>
        </section>

        <section className="panel">
          <header>
            <h2>Sources</h2>
            <span className="count">{items?.length ?? 0}</span>
          </header>
          {items && items.length === 0 ? (
            <p className="none">Nothing here yet. Start with the scanning and calibration position statements of the makes ACG repairs most.</p>
          ) : (
            <table className="grid">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Type</th>
                  <th>Make</th>
                  <th className="num">Length</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(items ?? []).map((l) => (
                  <tr key={l.id}>
                    <td>
                      <b>{l.title}</b>
                      {l.url && (
                        <>
                          {" · "}
                          <a href={l.url} target="_blank" rel="noreferrer" className="muted">
                            original
                          </a>
                        </>
                      )}
                    </td>
                    <td>{KINDS.find(([k]) => k === l.kind)?.[1]}</td>
                    <td>{l.make ?? <span className="muted">All</span>}</td>
                    <td className="num">{l.text.split(/\s+/).length.toLocaleString()} words</td>
                    <td className="num">
                      <button className="linkbtn" onClick={() => remove(l.id)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </div>
  );
}
