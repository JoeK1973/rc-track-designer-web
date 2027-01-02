"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { amount, compare, deleteReport, forGitHub, listReports, type Group, type Row, type TestReport, type Verdict } from "@/lib/testReports";
import requests from "./HallRequests.module.css";
import styles from "./TestReportsAdmin.module.css";

type Token = () => Promise<string>;

const TITLES: Record<Verdict, string> = { agree: "They agree", split: "They don't agree", one: "Only one driver changed it" };
const when = (time: number) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const why = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

/** The Admin page's list of Test mode's reports, and where they agree. */
export default function TestReportsAdmin({ getToken }: { getToken: Token }) {
  const [reports, setReports] = useState<TestReport[] | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setReports(await listReports(await getToken()));
    } catch (e) {
      setError(why(e));
    }
  }, [getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => compare(reports ?? []), [reports]);
  const keyOf = (g: Group) => `${g.class} ${g.drives}`;
  const group = groups.find((g) => keyOf(g) === picked) ?? groups[0];

  return (
    <section className="admin-card">
      <div className="admin-card-toolbar">
        <div>
          <h2>Test mode reports</h2>
          <p>What drivers changed in the game&apos;s Test mode. Each driver counts once, with their latest report.</p>
        </div>
        <button type="button" className="secondary-button" onClick={() => void load()}>Refresh</button>
      </div>

      {error && <div className="admin-alert admin-alert-error" role="alert">{error}</div>}
      {!reports && !error && <p className={requests.note}>Loading reports…</p>}
      {reports?.length === 0 && <p className={requests.note}>No reports yet. Drivers send them with “Send report” in Test mode.</p>}

      {group && (
        <>
          <div className={styles.choose}>
            <select aria-label="Class" value={keyOf(group)} onChange={(e) => setPicked(e.target.value)}>
              {groups.map((g) => (
                <option key={keyOf(g)} value={keyOf(g)}>
                  {g.label}, version {g.versions.join(", ")} ({g.reports.length} driver{g.reports.length === 1 ? "" : "s"})
                </option>
              ))}
            </select>
            <CopyButton key={keyOf(group)} group={group} />
          </div>
          <OneGroup key={`g ${keyOf(group)}`} group={group} getToken={getToken} onDeleted={() => void load()} />
        </>
      )}
    </section>
  );
}

/** Without names or notes: the board on GitHub can be read by anyone. */
function CopyButton({ group }: { group: Group }) {
  const [said, setSaid] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(forGitHub(group));
      setSaid("Copied, without names or notes");
    } catch {
      setSaid("Your browser wouldn't copy it");
    }
  }
  return (
    <>
      <button type="button" className="secondary-button" onClick={() => void copy()}>Copy for GitHub</button>
      <span role="status">{said}</span>
    </>
  );
}

function OneGroup({ group, getToken, onDeleted }: { group: Group; getToken: Token; onDeleted: () => void }) {
  return (
    <div className={styles.group}>
      {group.rows.length === 0 && <p className={requests.note}>Nobody has moved a slider: they tested the standard car.</p>}
      {(Object.keys(TITLES) as Verdict[]).map((verdict) => {
        const rows = group.rows.filter((r) => r.verdict === verdict);
        return rows.length > 0 && <Table key={verdict} title={TITLES[verdict]} rows={rows} drivers={group.reports.length} />;
      })}
      <h3>What each driver said</h3>
      <ul className={requests.requests}>
        {group.reports.map((r) => <OneReport key={r.id} report={r} getToken={getToken} onDeleted={onDeleted} />)}
      </ul>
    </div>
  );
}

function Table({ title, rows, drivers }: { title: string; rows: Row[]; drivers: number }) {
  return (
    <>
      <h3>{title}</h3>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead><tr><th>Setting</th><th>Standard</th><th>More</th><th>Less</th><th>Middle</th><th>Who</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.label}<small>{r.by.length} of {drivers} changed it</small></td>
                <td>{amount(r.standard, r.unit)}</td>
                <td>{r.up || "–"}</td>
                <td>{r.down || "–"}</td>
                <td>{amount(r.middle, r.unit)}{r.least !== r.most && <small>{amount(r.least, r.unit)} to {amount(r.most, r.unit)}</small>}</td>
                <td>{r.by.map((b) => `${b.owner} ${amount(b.value, r.unit)}`).join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function OneReport({ report, getToken, onDeleted }: { report: TestReport; getToken: Token; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const setup = Object.entries(report.setup);

  async function remove() {
    if (!window.confirm(`Delete this report from ${report.owner}? This can't be undone.`)) return;
    try {
      await deleteReport(await getToken(), report.id);
      onDeleted();
    } catch (e) {
      setError(why(e));
    }
  }

  return (
    <li>
      <button type="button" className={requests.request} aria-expanded={open} onClick={() => setOpen(!open)}>
        <strong>{report.owner}</strong>
        <span>{report.name || "No name"}</span>
        <span>{report.moved.length} slider{report.moved.length === 1 ? "" : "s"} moved</span>
        <span>{when(report.created)}</span>
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className={requests.opened}>
          <p className={styles.notes}>{report.notes || "No notes."}</p>
          <dl className={requests.details}>
            <div><dt>Best lap</dt><dd>{report.best === null ? "None" : `${report.best.toFixed(3)} s on ${report.title || "an unnamed track"}`}</dd></div>
            <div><dt>Sliders</dt><dd>{report.moved.map((m) => `${m.label}: ${amount(m.value, m.unit)} (standard ${amount(m.standard, m.unit)})`).join("\n") || "None moved"}</dd></div>
            <div><dt>Setup sheet</dt><dd>{setup.map(([k, v]) => `${k}: ${v}`).join("\n") || "Standard"}</dd></div>
          </dl>
          {error && <div className="admin-alert admin-alert-error" role="alert">{error}</div>}
          <div className={requests.actions}>
            <span />
            <button type="button" className={`danger-action ${requests.delete ?? ""}`} onClick={() => void remove()}>Delete report</button>
          </div>
        </div>
      )}
    </li>
  );
}
