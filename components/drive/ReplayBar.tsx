"use client";

// The controls along the bottom while a replay plays.

import styles from "./TrackDriveSim.module.css";

export const REPLAY_SPEEDS = [0.25, 0.5, 1, 2, 4];

export type ReplayView = {
  id: string;
  t: number;
  seconds: number;
  playing: boolean;
  speed: number;
  /** The car watched (its place in cars), or -1: whoever leads. */
  follow: number;
  cars: Array<{ car: number; name: string }>;
  /** Where it's watched from, and everywhere it could be. */
  place: number;
  places: string[];
};

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export default function ReplayBar({
  view,
  kept,
  closeLabel,
  onPlay,
  onSeek,
  onSpeed,
  onFollow,
  onPlace,
  onKeep,
  onClose,
  exitLabel,
  onExit,
}: {
  view: ReplayView;
  kept: boolean;
  closeLabel: string;
  onPlay: () => void;
  onSeek: (t: number) => void;
  onSpeed: (speed: number) => void;
  onFollow: (car: number) => void;
  onPlace: (place: number) => void;
  onKeep: () => void;
  onClose: () => void;
  /** A second way out, past the replay's own screen (the main menu), if there is one. */
  exitLabel?: string;
  onExit?: () => void;
}) {
  return (
    <div className={`${styles.panel} ${styles.replayBar}`} role="group" aria-label="Replay">
      <div className={styles.replaySeek}>
        <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={onPlay} aria-label={view.playing ? "Pause" : "Play"} title="Space">
          {view.playing ? "⏸" : "▶"}
        </button>
        <span>{clock(view.t)}</span>
        <input type="range" aria-label="Where in the replay" min={0} max={view.seconds} step={0.1} value={view.t} onChange={(event) => onSeek(event.target.valueAsNumber)} />
        <span>{clock(view.seconds)}</span>
      </div>
      <div className={styles.replayChoices}>
        <label>
          Speed
          <select className={styles.select} value={view.speed} onChange={(event) => onSpeed(Number(event.target.value))}>
            {REPLAY_SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </label>
        {view.cars.length > 1 && (
          <label>
            Follow
            <select className={styles.select} value={view.follow} onChange={(event) => onFollow(Number(event.target.value))}>
              <option value={-1}>The leader</option>
              {view.cars.map((c, i) => (
                <option key={i} value={i}>
                  {c.car} · {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Watch from
          <select
            className={styles.select}
            value={view.place}
            disabled={view.places.length < 2}
            title={view.places.length < 2 ? "Add marshal or spectator points to the track in the designer to watch from them" : "Up and down arrows"}
            onChange={(event) => onPlace(Number(event.target.value))}
          >
            {view.places.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={styles.button} aria-pressed={kept} onClick={onKeep} title="Only the last 10 replays are there, besides the ones you keep">
          {kept ? "★ Kept" : "☆ Keep"}
        </button>
        <button type="button" className={styles.button} onClick={onClose}>
          ✕ {closeLabel}
        </button>
        {exitLabel && onExit && (
          <button type="button" className={styles.button} onClick={onExit}>
            {exitLabel}
          </button>
        )}
      </div>
      <p className={styles.replayKeys}>
        <kbd>Space</kbd> play or pause · <kbd>←</kbd> <kbd>→</kbd> back or on 5 seconds{view.places.length > 1 && <> · <kbd>↑</kbd> <kbd>↓</kbd> camera</>}
        {view.cars.length > 1 && <> · <kbd>F</kbd> next car</>} · <kbd>+</kbd> <kbd>-</kbd> zoom · <kbd>Esc</kbd> leave
      </p>
    </div>
  );
}
