"use client";

// What the host of an ordinary room can do (not a race meeting: that's
// EventPanel.tsx): start a timed practice or a race, over laps or minutes,
// choose the grid, and stop, restart or finish a race (the Godot game:
// scripts/host_panel.gd).

import { useState } from "react";
import styles from "./TrackDriveSim.module.css";
import { GRIDS, LAP_OPTIONS, MINUTE_OPTIONS, PRACTICE_OPTIONS, type GridOrder, type OnlineRace, type OnlineSnapshot } from "./onlineRace";

export default function HostPanel({ race, snapshot, onChangeTrack }: { race: OnlineRace; snapshot: OnlineSnapshot; onChangeTrack: () => void }) {
  const [racing, setRacing] = useState(true); // the next thing is a race (or a practice)
  if (snapshot.role !== "host" || snapshot.event) return null;
  const { phase, waiting, raceMinutes, practice } = snapshot;
  const practising = !!practice && !practice.over;

  if (phase === "countdown" || phase === "racing")
    return (
      <div className={styles.onlineActions}>
        <button type="button" className={styles.button} onClick={() => race.restartRace()}>
          Restart the race
        </button>
        {phase === "racing" && (
          <button type="button" className={styles.button} title="The result is the order they're in" onClick={() => race.finishNow()}>
            Finish it now
          </button>
        )}
        <button type="button" className={styles.button} onClick={() => race.backToLobby()}>
          Stop it, no result
        </button>
      </div>
    );
  // Where the room is, and the way to somewhere else.
  const why = race.cantChangeTrack();
  const trackRow = (
    <div className={styles.setupRow}>
      <div>
        <strong>Track</strong> <small>{why || race.track.name}</small>
      </div>
      <div className={styles.setupControl}>
        <button type="button" className={styles.button} disabled={!!why} title="Everyone in the room moves with you" onClick={onChangeTrack}>
          Change track…
        </button>
      </div>
    </div>
  );
  if (phase === "results")
    return (
      <>
      {trackRow}
      <div className={styles.onlineActions}>
        <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={() => race.raceAgain()}>
          Race again
        </button>
        <button type="button" className={styles.button} onClick={() => race.backToLobby()}>
          Back to the lobby
        </button>
      </div>
      </>
    );

  const choice = (on: boolean, text: string, pick: () => void) => (
    <button type="button" className={`${styles.button} ${styles.eventChoice}`} aria-pressed={on} onClick={pick}>
      {text}
    </button>
  );
  const length = (label: string, options: number[], value: number, unit: string, pick: (n: number) => void) => (
    <select className={styles.select} aria-label={label} value={value} onChange={(e) => pick(Number(e.target.value))}>
      {options.map((n) => (
        <option key={n} value={n}>
          {n} {unit}
        </option>
      ))}
    </select>
  );
  return (
    <>
      <h3 className={styles.onlineHeading}>What&apos;s next</h3>
      <div className={styles.setupRow}>
        <div className={styles.setupControl}>
          {choice(!racing, "Practice", () => setRacing(false))}
          {choice(racing, "Race", () => setRacing(true))}
        </div>
        <div className={styles.setupControl}>
          {racing && choice(raceMinutes === 0, "Laps", () => race.setRaceMinutes(0))}
          {racing && choice(raceMinutes > 0, "Time", () => raceMinutes === 0 && race.setRaceMinutes(5))}
          {!racing
            ? length("Practice length", PRACTICE_OPTIONS, snapshot.practiceMinutes, "min", (n) => race.setPracticeMinutes(n))
            : raceMinutes > 0
              ? length("Race length", MINUTE_OPTIONS, raceMinutes, "min", (n) => race.setRaceMinutes(n))
              : length("Race length", LAP_OPTIONS, snapshot.laps, "laps", (n) => race.setLaps(n))}
        </div>
      </div>
      {racing ? (
        <div className={styles.setupRow}>
          <div>
            <strong>Grid</strong>
          </div>
          <div className={styles.setupControl}>
            <select className={styles.select} aria-label="Grid" value={snapshot.gridBy} onChange={(e) => race.setGrid(e.target.value as GridOrder)}>
              {Object.entries(GRIDS).map(([id, text]) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        !practising && <p className={styles.modalHint}>Everyone goes to the start, and the best laps are listed.</p>
      )}
      <div className={styles.onlineActions}>
        {racing && waiting ? (
          <button type="button" className={styles.button} onClick={() => race.stopWaiting()}>
            Don&apos;t start yet
          </button>
        ) : (
          <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={() => (racing ? race.askToStart() : race.startPractice())}>
            {racing ? "Start race" : practising ? "Start again" : "Start practice"}
          </button>
        )}
        {practising && (
          <button type="button" className={styles.button} onClick={() => race.endPractice()}>
            End practice
          </button>
        )}
      </div>
      {trackRow}
    </>
  );
}
