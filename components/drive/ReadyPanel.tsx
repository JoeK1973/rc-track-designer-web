"use client";

// Who's ready for the next race, with the button to say you are; the host can
// go without whoever isn't, or take them out of the room. Shown in the lobby
// and between an event's races (the Godot game: scripts/ready_panel.gd).
// During and after a timed practice it has the best laps too, fastest first.

import styles from "./TrackDriveSim.module.css";
import type { OnlineRace, OnlineSnapshot, Player } from "./onlineRace";

export default function ReadyPanel({ race, snapshot, selfId }: { race: OnlineRace; snapshot: OnlineSnapshot; selfId: string }) {
  const host = snapshot.role === "host";
  const due = race.dueDrivers();
  const missing = race.notReady();
  // In the lobby the drivers left out are listed too: they can still change their mind.
  const times = snapshot.practice?.rows ?? [];
  const place = (p: Player) => (times.findIndex((r) => r.id === p.id) + times.length + 1) % (times.length + 1); // (no time: last)
  const shown = snapshot.event
    ? snapshot.players.filter((p) => due.includes(p.id))
    : snapshot.players.filter((p) => !p.ai).sort((a, b) => place(a) - place(b));
  const lapOf = (p: Player) => {
    const row = times.find((r) => r.id === p.id);
    return row ? `${row.best.toFixed(3)} (${row.laps} lap${row.laps === 1 ? "" : "s"})` : "no time";
  };
  const asks = race.asksReady();
  const state = (p: Player) => {
    if (race.isLoading(p)) return "loading the track…";
    if (p.out) return "sitting this one out";
    if (p.ready === true) return "✓ ready";
    if (p.ready === false) return "not ready";
    return "can't say (older version)";
  };
  return (
    <>
      <h3 className={styles.onlineHeading}>
        {snapshot.event ? "Drivers in this race" : "Drivers"} ({shown.length})
      </h3>
      <ul className={styles.playerList}>
        {shown.map((p) => (
          <li key={p.id} className={styles.readyRow} data-ready={p.out ? "out" : p.ready === false ? "no" : "yes"}>
            <span>
              {p.name}
              {p.index === 0 && <small> host</small>}
              {p.id === selfId && <small> you</small>}
            </span>
            {snapshot.practice && <span className={styles.practiceLap}>{lapOf(p)}</span>}
            {(shown.length > 1 || snapshot.event) && <span className={styles.readyState}>{state(p)}</span>}
            {host && p.ready === false && !p.out && snapshot.waiting && (
              <button type="button" className={styles.button} onClick={() => race.leaveOut(p.id)}>
                Race without {p.id === selfId ? "me" : "them"}
              </button>
            )}
            {host && p.id !== selfId && (
              <button type="button" className={styles.button} onClick={() => race.removePlayer(p.id)}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {snapshot.waiting && missing.length > 0 && (
        <div className={styles.readyWarning} role="alert">
          <strong>
            ⚠ On hold: {missing.map((p) => p.name).join(", ")} {missing.length === 1 ? "isn't" : "aren't"} ready.
          </strong>{" "}
          {host
            ? "The race starts by itself when everyone is. Or race without them (they stay and watch), or remove them from the room."
            : "The race starts when everyone is, or when the host goes ahead without them."}
          {host && missing.length > 1 && (
            <div>
              <button type="button" className={styles.button} onClick={() => race.leaveOutNotReady()}>
                Race without all of them
              </button>
            </div>
          )}
        </div>
      )}
      {asks && (
        <div className={styles.onlineActions}>
          <button
            type="button"
            className={`${styles.button} ${race.selfReady ? "" : styles.vrButton}`}
            aria-pressed={race.selfReady}
            onClick={() => race.setReady(!race.selfReady)}
          >
            {race.selfReady ? "✓ You're ready (undo)" : "I'm ready"}
          </button>
        </div>
      )}
    </>
  );
}
