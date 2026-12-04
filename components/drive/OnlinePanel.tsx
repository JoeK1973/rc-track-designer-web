"use client";

import { useState } from "react";
import styles from "./TrackDriveSim.module.css";
import type { OnlineRace, OnlineSnapshot } from "./onlineRace";
import EventPanel from "./EventPanel";
import { formatResult } from "@/lib/online/raceEvent";

type Props = {
  snapshot: OnlineSnapshot | null;
  race: OnlineRace | null;
  selfId: string;
  signedIn: boolean;
  authReady: boolean;
  busy: boolean;
  error: string;
  onHost: () => void;
  onJoin: (code: string) => void;
  onLeave: () => void;
  onStart: () => void;
  onLaps: (laps: number) => void;
  onLobby: () => void;
  onClose: () => void;
};

const LAP_OPTIONS = [3, 5, 10, 15, 20];

const LINK_LABELS = {
  waiting: "waiting for the host to answer…",
  answering: "answering…",
  connecting: "connecting…",
  connected: "connected ✓",
  failed: "couldn't connect ✕",
} as const;

function formatRaceTime(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return "--";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return minutes > 0 ? `${minutes}:${rest.toFixed(3).padStart(6, "0")}` : rest.toFixed(3);
}

export default function OnlinePanel({
  snapshot,
  race,
  selfId,
  signedIn,
  authReady,
  busy,
  error,
  onHost,
  onJoin,
  onLeave,
  onStart,
  onLaps,
  onLobby,
  onClose,
}: Props) {
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const inviteUrl =
    snapshot && typeof window !== "undefined" ? `${window.location.origin}/race?room=${snapshot.code}` : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modal} onClick={(event) => event.stopPropagation()} role="dialog" aria-label="Online race">
        <div className={styles.modalHeader}>
          <h2>🌐 Online race</h2>
          <button type="button" className={styles.button} onClick={onClose}>
            Close
          </button>
        </div>

        {!snapshot && (
          <>
            {!authReady ? (
              <p className={styles.modalText}>Checking you&apos;re signed in…</p>
            ) : !signedIn ? (
              <p className={styles.modalText}>
                Sign in to host or join a private room.{" "}
                <a className={styles.link} href={`/login?next=${encodeURIComponent(
                    typeof window === "undefined" ? "/" : window.location.pathname + window.location.search
                  )}`}>
                  Sign in
                </a>
              </p>
            ) : (
              <>
                <p className={styles.modalText}>
                  Host a private room on this track and send the invite link to friends, or join a room with its code.
                </p>
                <div className={styles.onlineActions}>
                  <button type="button" className={`${styles.button} ${styles.vrButton}`} disabled={busy} onClick={onHost}>
                    {busy ? "Setting up…" : "Host a room"}
                  </button>
                </div>
                <div className={styles.onlineJoin}>
                  <input
                    value={code}
                    onChange={(event) => setCode(event.target.value.toUpperCase().slice(0, 6))}
                    placeholder="Room code"
                    aria-label="Room code"
                    maxLength={6}
                  />
                  <button type="button" className={styles.button} disabled={busy || code.length !== 6} onClick={() => onJoin(code)}>
                    Join
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {snapshot && (
          <>
            <div className={styles.roomCode}>
              <span>Room</span>
              <strong>{snapshot.code}</strong>
            </div>
            <div className={styles.onlineJoin}>
              <input readOnly value={inviteUrl} aria-label="Invite link" onFocus={(event) => event.target.select()} />
              <button type="button" className={styles.button} onClick={() => void copy()}>
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            {snapshot.links.length > 0 && (
              <ul className={styles.linkList}>
                {snapshot.links.map((link) => (
                  <li key={link.id} data-status={link.status}>
                    <span>{link.name}</span>
                    <span>{LINK_LABELS[link.status]}</span>
                  </li>
                ))}
              </ul>
            )}
            {snapshot.role === "host" && snapshot.links.length === 0 && (
              <p className={styles.modalHint}>Waiting for someone to open the invite link…</p>
            )}

            <h3 className={styles.onlineHeading}>Drivers ({snapshot.players.length})</h3>
            <ul className={styles.playerList}>
              {snapshot.players.map((player) => (
                <li key={player.id}>
                  <span>{player.name}</span>
                  {player.index === 0 && <small>host</small>}
                </li>
              ))}
            </ul>

            {snapshot.phase === "lobby" && snapshot.role === "host" && !snapshot.event && (
              <div className={styles.onlineActions}>
                <label className={styles.sheetName}>
                  Laps
                  <select className={styles.select} value={snapshot.laps} onChange={(event) => onLaps(Number(event.target.value))}>
                    {LAP_OPTIONS.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={onStart}>
                  Start race
                </button>
              </div>
            )}
            {snapshot.phase === "lobby" && snapshot.role === "guest" && snapshot.connected && !snapshot.event && (
              <p className={styles.modalHint}>Practise while you wait: the host starts the race ({snapshot.laps} laps).</p>
            )}

            {snapshot.phase === "results" && (
              <>
                <h3 className={styles.onlineHeading}>Results{snapshot.raceTitle ? ` · ${snapshot.raceTitle}` : ""}</h3>
                <ol className={styles.resultsList}>
                  {snapshot.standings.map((row) => (
                    <li key={row.id} className={row.self ? styles.selfRow : undefined}>
                      <span>{row.name}</span>
                      <span>
                        {snapshot.minutes > 0
                          ? formatResult({ id: row.id, laps: row.laps, time: row.time ?? 0 })
                          : row.finished
                            ? formatRaceTime(row.time)
                            : `DNF (${row.laps} laps)`}
                      </span>
                    </li>
                  ))}
                </ol>
                {snapshot.role === "host" && (
                  <button type="button" className={styles.button} onClick={onLobby}>
                    Back to the lobby
                  </button>
                )}
              </>
            )}

            {race && <EventPanel race={race} snapshot={snapshot} selfId={selfId} />}

            <div className={styles.onlineActions}>
              <button type="button" className={styles.button} onClick={onLeave}>
                Leave room
              </button>
            </div>
          </>
        )}

        {(error || snapshot?.message) && <p className={styles.onlineError}>{error || snapshot?.message}</p>}
        <p className={styles.modalHint}>
          Cars connect directly. A very strict network (some workplaces or mobile data) can block that: try another
          connection if a friend can&apos;t get in.
        </p>
      </div>
    </div>
  );
}

/** Live positions during a race. */
export function OnlineStandings({ snapshot, countdown }: { snapshot: OnlineSnapshot; countdown: string }) {
  if (snapshot.phase !== "countdown" && snapshot.phase !== "racing") return null;
  return (
    <>
      {countdown && <div className={styles.countdown}>{countdown}</div>}
      <div className={`${styles.panel} ${styles.standings}`}>
        <strong>{snapshot.raceTitle || "Race"} · {snapshot.minutes > 0 ? `${snapshot.minutes} min` : `${snapshot.laps} laps`}</strong>
        <ol>
          {snapshot.standings.map((row) => (
            <li key={row.id} className={row.self ? styles.selfRow : undefined}>
              <span>{row.name}</span>
              <span>
                {snapshot.minutes > 0
                  ? `${row.laps} lap${row.laps === 1 ? "" : "s"}${row.finished ? " 🏁" : ""}`
                  : row.finished
                    ? "🏁"
                    : `${Math.min(row.laps, snapshot.laps)}/${snapshot.laps}`}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
