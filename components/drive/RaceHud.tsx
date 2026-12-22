"use client";

// The driving display on the page (VR has its own): laps and lap times top
// left, the clock top centre and the race positions top right. The Godot
// game's scripts/race_hud.gd shows the same in the game's own style.

import styles from "./RaceHud.module.css";

export type HudPlace = { id: string; car: number; name: string; laps: number | string; finished: boolean; you: boolean };
export type HudState = {
  /** What's being run, the clock ("" for none) and a line under it. */
  what: string;
  time: string;
  note: string;
  /** false: just watching. */
  driving: boolean;
  laps: number;
  /** A race over laps: how many. */
  total: number | null;
  lap: string;
  last: string;
  best: string;
  valid: boolean;
  speedKmh: number;
  speedClass: string;
  /** In race order. */
  places: HudPlace[];
  /** What their last column is, if not laps. */
  placesBy?: string;
  /** Before a race in a room: its drivers, and whether they're ready (null: can't say). */
  ready?: Array<{ id: string; name: string; ready: boolean | null; you: boolean }>;
  /** Under the clock: something to do, or to wait for. */
  prompt?: string;
  /** Under that: the camera in use, while watching. */
  camera?: string;
};

const MAX_ROWS = 10;

export default function RaceHud({ state, timing }: { state: HudState; timing: boolean }) {
  const { places } = state;
  // Too many to fit: the leaders, and you at the bottom if you're further back.
  const rows = places.map((place, i) => ({ place, position: i + 1 }));
  const you = places.findIndex((p) => p.you);
  const shown = rows.slice(0, MAX_ROWS);
  if (you >= MAX_ROWS) shown[MAX_ROWS - 1] = rows[you];
  return (
    <div className={styles.hud}>
      <div className={styles.side}>
        {state.driving && (
          <div className={`${styles.card} ${styles.laps}`}>
            <p className={styles.heading}>Laps</p>
            <p className={styles.count}>
              {timing ? state.laps : "–"}
              {state.total !== null && <small>/ {state.total}</small>}
            </p>
            {timing ? (
              <dl className={styles.times}>
                <dt>Lap</dt>
                <dd className={state.valid ? undefined : styles.cut}>
                  {state.lap}
                  {state.valid ? "" : " cut"}
                </dd>
                <dt>Last</dt>
                <dd>{state.last}</dd>
                <dt>Best</dt>
                <dd>{state.best}</dd>
              </dl>
            ) : (
              <p className={styles.hint}>Draw a start line (or add a race-direction arrow) in the designer to get lap timing.</p>
            )}
            <p className={styles.speed}>
              <strong>{state.speedKmh.toFixed(0)} km/h</strong>
              <span>{state.speedClass}</span>
            </p>
          </div>
        )}
      </div>

      <div className={styles.middle}>
        <div className={`${styles.card} ${styles.clock}`}>
          <p className={styles.what}>{state.what}</p>
          {state.time && <p className={styles.time}>{state.time}</p>}
          {state.note && <p className={styles.note}>{state.note}</p>}
        </div>
        {state.prompt && <p className={`${styles.card} ${styles.prompt}`}>{state.prompt}</p>}
        {state.camera && (
          <p className={`${styles.card} ${styles.camera}`} aria-live="polite">
            <span>Camera</span> {state.camera}
          </p>
        )}
      </div>

      <div className={`${styles.side} ${styles.right}`}>
        {!!state.ready?.length && (
          <div className={`${styles.card} ${styles.places}`}>
            <p className={styles.heading}>Ready to race</p>
            <ol>
              {state.ready.slice(0, MAX_ROWS).map((d) => (
                <li key={d.id} className={d.you ? styles.you : undefined}>
                  <span className={styles.name}>{d.name}</span>
                  <span className={d.ready === false ? styles.waiting : styles.isReady}>{d.ready === false ? "not yet" : d.ready ? "✓ ready" : "–"}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        {!state.ready?.length && shown.length > 0 && (
          <div className={`${styles.card} ${styles.places}`}>
            <p className={styles.heading}>
              Positions <small>{state.placesBy ?? "Laps"}</small>
            </p>
            <ol>
              {shown.map(({ place, position }) => (
                <li key={place.id} className={place.you ? styles.you : undefined}>
                  <strong>{position}</strong>
                  <span className={styles.car}>{place.car}</span>
                  <span className={styles.name}>{place.name}</span>
                  {place.finished && <span aria-label="finished">🏁</span>}
                  <strong className={styles.done}>{place.laps}</strong>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
