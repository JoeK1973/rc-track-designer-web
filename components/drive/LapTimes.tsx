"use client";

// Lap times: every session driven since the page was opened, with its laps,
// to look through and save as spreadsheet files.

import { useEffect, useReducer, useState } from "react";
import { lapLog, lapSummary, saveLaps } from "@/lib/lapLog";
import { loadSimPrefs, saveSimPrefs } from "./simPrefs";
import styles from "./TrackDriveSim.module.css";

const seconds = (time: number | null) => (time ? time.toFixed(3) : "--");

export default function LapTimes({ onClose }: { onClose: () => void }) {
  // The session shown: the latest, until another is picked.
  const [picked, setPicked] = useState<number | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // (a race carries on online while this is open)
  useEffect(() => {
    const timer = setInterval(redraw, 1000);
    return () => clearInterval(timer);
  }, []);
  const prefs = loadSimPrefs();
  const { sessions } = lapLog;
  const at = Math.min(picked ?? sessions.length - 1, sessions.length - 1);
  const session = sessions[at];
  const sum = session && lapSummary(session);
  const toggle = (patch: Parameters<typeof saveSimPrefs>[0]) => {
    saveSimPrefs(patch);
    redraw();
  };
  return (
    <div className={styles.modalBackdrop}>
      <div className={styles.modal} role="dialog" aria-label="Lap times">
        <div className={styles.modalHeader}>
          <h2>⏱ Lap times</h2>
          <button type="button" className={styles.button} onClick={onClose}>
            Close
          </button>
        </div>
        {!session || !sum ? (
          <p className={styles.modalEmpty}>No laps yet. Every lap you drive is listed here, until you leave the page.</p>
        ) : (
          <>
            {sessions.length > 1 && (
              <select className={styles.select} aria-label="Session" value={at} onChange={(event) => setPicked(Number(event.target.value))}>
                {sessions.map((s, i) => (
                  <option key={i} value={i}>
                    {s.when.slice(11)} · {s.track} · {s.what}
                  </option>
                ))}
              </select>
            )}
            <p className={styles.modalText}>
              <strong>
                {session.track} · {session.what}
              </strong>
              <br />
              {session.when} · {session.speedClass}
              <br />
              {sum.laps} lap{sum.laps === 1 ? "" : "s"} · best {seconds(sum.best)} · average {seconds(sum.average)}
            </p>
            {session.result.length > 0 && (
              <ol className={styles.resultsList}>
                {session.result.map((r, i) => (
                  <li key={i} className={r.you ? styles.selfRow : undefined}>
                    <span>
                      {i + 1}. {r.name}
                    </span>
                    <span>
                      {r.laps} lap{r.laps === 1 ? "" : "s"}
                      {r.time > 0 ? ` · ${r.time.toFixed(2)}` : ""} · best {seconds(r.best)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <ol className={styles.resultsList}>
              {session.laps.map((lap, i) => (
                <li key={i} className={lap.counted && lap.time === sum.best ? styles.selfRow : undefined}>
                  <span>Lap {i + 1}</span>
                  <span>
                    {lap.time.toFixed(3)}
                    {lap.counted ? "" : " (cut, not counted)"}
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
        <div className={styles.onlineActions}>
          <button type="button" className={`${styles.button} ${styles.vrButton}`} disabled={!session} onClick={() => saveLaps([session])}>
            Save this session
          </button>
          {sessions.length > 1 && (
            <button type="button" className={styles.button} onClick={() => saveLaps(sessions)}>
              Save all sessions
            </button>
          )}
        </div>
        <p className={styles.modalHint}>In practice, say out loud:</p>
        <div className={styles.onlineActions}>
          <label>
            <input type="checkbox" checked={prefs.sayLaps === true} onChange={(event) => toggle({ sayLaps: event.target.checked })} /> every lap time
          </label>
          <label>
            <input type="checkbox" checked={prefs.sayBest === true} onChange={(event) => toggle({ sayBest: event.target.checked })} /> when it&apos;s the fastest
            lap
          </label>
        </div>
      </div>
    </div>
  );
}
