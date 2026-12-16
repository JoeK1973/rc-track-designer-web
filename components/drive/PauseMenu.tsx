"use client";

// Esc (or the pause key) while driving: everything waits, unless you're in a
// room, where the others carry on.

import styles from "./TrackDriveSim.module.css";

export default function PauseMenu({
  online,
  volume,
  soundOn,
  restart,
  closeLabel,
  onVolume,
  onRestart,
  onSetup,
  onControllers,
  onLapTimes,
  onReplay,
  onResume,
  onClose,
}: {
  online: boolean;
  volume: number;
  soundOn: boolean;
  /** What starting again is called, or "" when there's nothing to. */
  restart: string;
  closeLabel: string;
  onVolume: (volume: number) => void;
  onRestart: () => void;
  onSetup: () => void;
  onControllers: () => void;
  onLapTimes: () => void;
  onReplay: () => void;
  onResume: () => void;
  onClose: () => void;
}) {
  return (
    <div className={styles.modalBackdrop}>
      <div className={`${styles.modal} ${styles.pause}`} role="dialog" aria-label={online ? "Menu" : "Paused"}>
        <h2>{online ? "Menu" : "⏸ Paused"}</h2>
        {online && <p className={styles.modalText}>The room carries on while this is open.</p>}
        <button type="button" className={`${styles.button} ${styles.vrButton}`} autoFocus onClick={onResume}>
          Resume
        </button>
        {restart && (
          <button type="button" className={styles.button} onClick={onRestart}>
            {restart}
          </button>
        )}
        <button type="button" className={styles.button} onClick={onSetup}>
          🔧 Setup sheet
        </button>
        <button type="button" className={styles.button} onClick={onControllers}>
          🎮 Controllers
        </button>
        <button type="button" className={styles.button} onClick={onLapTimes}>
          ⏱ Lap times
        </button>
        {!online && (
          <button type="button" className={styles.button} onClick={onReplay}>
            🎬 Watch the replay
          </button>
        )}
        <label className={styles.pauseVolume}>
          Volume
          <input type="range" min={0} max={100} step={5} value={soundOn ? Math.round(volume * 100) : 0} onChange={(event) => onVolume(Number(event.target.value) / 100)} />
          <span>{soundOn ? `${Math.round(volume * 100)}%` : "Muted"}</span>
        </label>
        <button type="button" className={styles.button} onClick={onClose}>
          ✕ {closeLabel}
        </button>
      </div>
    </div>
  );
}
