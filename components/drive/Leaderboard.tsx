"use client";

// Everyone's best lap on a website track, a car class at a time. The Godot
// game's Single player → Leaderboard shows the same records.

import { useEffect, useState } from "react";
import { listLapRecords, type LapRecord } from "@/lib/lapRecords";
import { boardOf } from "./carPhysics";
import styles from "./TrackDriveSim.module.css";

const MOST_ROWS = 50;

export default function Leaderboard({
  track,
  uid,
  classes,
  speedClass,
  onClose,
}: {
  track: { id: string; name: string };
  uid: string;
  classes: Array<[string, string]>;
  speedClass: string;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(speedClass);
  const [records, setRecords] = useState<LapRecord[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let closed = false;
    listLapRecords(track.id)
      .then((list) => !closed && setRecords(list))
      .catch((e) => !closed && setError(`Couldn't load the leaderboard: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      closed = true;
    };
  }, [track.id]);
  const rows = (records ?? []).filter((r) => r.speedClass === boardOf(shown));
  const you = rows.findIndex((r) => r.uid === uid);
  // Too many to list: the fastest, and you at the bottom if you're further back.
  const listed = rows.slice(0, MOST_ROWS).map((record, i) => ({ record, position: i + 1 }));
  if (you >= MOST_ROWS) listed.push({ record: rows[you], position: you + 1 });
  return (
    <div className={styles.modalBackdrop}>
      <div className={styles.modal} role="dialog" aria-label="Leaderboard">
        <div className={styles.modalHeader}>
          <h2>🏆 {track.name}</h2>
          <button type="button" className={styles.button} onClick={onClose}>
            Close
          </button>
        </div>
        <select className={styles.select} aria-label="Car class" value={shown} onChange={(event) => setShown(event.target.value)}>
          {classes.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        {error ? (
          <p className={styles.modalEmpty}>{error}</p>
        ) : !records ? (
          <p className={styles.modalEmpty}>Loading…</p>
        ) : rows.length === 0 ? (
          <p className={styles.modalEmpty}>No lap records in this class yet. Set one!</p>
        ) : (
          <div className={styles.eventTableWrap}>
            <table className={styles.eventTable}>
              <thead>
                <tr>
                  <th>Pos</th>
                  <th>Driver</th>
                  <th>Best lap</th>
                  <th>Setup</th>
                </tr>
              </thead>
              <tbody>
                {listed.map(({ record, position }) => (
                  <tr key={record.uid} className={record.uid === uid ? styles.selfRow : undefined}>
                    <td>{position}</td>
                    <td>{record.name}</td>
                    <td>{record.time.toFixed(3)}</td>
                    <td>{record.setupName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={styles.modalHint}>
          Your best lap here goes on the board when you&apos;re signed in and beat your own record, in practice or a race against the
          computer, on the website or in the game.
        </p>
      </div>
    </div>
  );
}
