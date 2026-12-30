"use client";

import { useEffect, useState } from "react";
import styles from "./TrackDriveSim.module.css";
import type { OnlineRace, OnlineSnapshot } from "./onlineRace";
import type { User } from "firebase/auth";
import RoomBrowser, { HostPassword } from "@/components/RoomBrowser";
import { MOST_PASSWORD, tidyPassword } from "@/lib/online/roomList";
import EventPanel from "./EventPanel";
import ReadyPanel from "./ReadyPanel";
import HostPanel from "./HostPanel";
import { formatResult } from "@/lib/online/raceEvent";

type Props = {
  snapshot: OnlineSnapshot | null;
  race: OnlineRace | null;
  selfId: string;
  user: User | null;
  /** The room we want to join has a password. */
  locked: string;
  authReady: boolean;
  busy: boolean;
  error: string;
  onHost: (password: string) => void;
  onJoin: (code: string, password?: string) => void;
  onLeave: () => void;
  onLobby: () => void;
  onChangeTrack: () => void;
  onClose: () => void;
};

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

/** "Practice · 4:32 left", or that it's over. */
function PracticeClock({ race, over }: { race: OnlineRace; over: boolean }) {
  const [left, setLeft] = useState(() => Math.ceil(race.practiceLeft()));
  useEffect(() => {
    const id = window.setInterval(() => setLeft(Math.ceil(race.practiceLeft())), 250);
    return () => window.clearInterval(id);
  }, [race]);
  return <p className={styles.eventNext}>{over ? "Practice is over" : `Practice · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left`}</p>;
}

/** Host: the room's password, set, changed or taken off at any time. */
function RoomPassword({ race, now }: { race: OnlineRace; now: string }) {
  const [text, setText] = useState(now);
  const to = tidyPassword(text);
  return (
    <form
      className={styles.onlineJoin}
      onSubmit={(event) => {
        event.preventDefault();
        race.setPassword(text);
      }}
    >
      <input value={text} onChange={(event) => setText(event.target.value)} maxLength={MOST_PASSWORD} autoComplete="off" placeholder="No password: anyone can come in" aria-label="Room password" />
      <button type="submit" className={styles.button} disabled={to === now}>
        {to === "" && now !== "" ? "Remove password" : now !== "" && to === now ? "Password set ✓" : "Set password"}
      </button>
    </form>
  );
}

export default function OnlinePanel({
  snapshot,
  race,
  selfId,
  user,
  locked,
  authReady,
  busy,
  error,
  onHost,
  onJoin,
  onLeave,
  onLobby,
  onChangeTrack,
  onClose,
}: Props) {
  const [password, setPassword] = useState("");
  const [hosting, setHosting] = useState("");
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
            ) : !user ? (
              <p className={styles.modalText}>
                Sign in to see who&apos;s racing, and to host or join a room.{" "}
                <a className={styles.link} href={`/login?next=${encodeURIComponent(
                    typeof window === "undefined" ? "/" : window.location.pathname + window.location.search
                  )}`}>
                  Sign in
                </a>
              </p>
            ) : (
              <>
                {locked && (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (tidyPassword(password)) onJoin(locked, password);
                    }}
                  >
                    <p className={styles.modalText}>This room has a password. Ask the host for it.</p>
                    <div className={styles.onlineJoin}>
                      <input value={password} onChange={(event) => setPassword(event.target.value)} maxLength={MOST_PASSWORD} autoComplete="off" autoFocus placeholder="Password" aria-label="Password" />
                      <button type="submit" className={`${styles.button} ${styles.vrButton}`} disabled={busy || !tidyPassword(password)}>
                        Join
                      </button>
                    </div>
                  </form>
                )}
                {busy && <p className={styles.modalText}>Connecting…</p>}
                <RoomBrowser user={user} busy={busy} onJoin={(code) => onJoin(code)} />
                <p className={styles.modalText}>Or host a room on this track: it&apos;s listed there for everyone else.</p>
                <HostPassword value={hosting} onChange={setHosting} />
                <div className={styles.onlineActions}>
                  <button type="button" className={`${styles.button} ${locked ? "" : styles.vrButton}`} disabled={busy} onClick={() => onHost(hosting)}>
                    Host a room
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {snapshot && (
          <>
            <div className={styles.roomCode}>
              <strong>{snapshot.name}</strong>
            </div>
            <div className={styles.onlineJoin}>
              <input readOnly value={inviteUrl} aria-label="Invite link" onFocus={(event) => event.target.select()} />
              <button type="button" className={styles.button} onClick={() => void copy()}>
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            {race && snapshot.role === "host" && <RoomPassword race={race} now={snapshot.password} />}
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
              <p className={styles.modalHint}>Nobody else is here yet. The room&apos;s in the list on everyone&apos;s Multiplayer page, or send them the link.</p>
            )}

            {race && snapshot.practice && snapshot.phase === "lobby" && <PracticeClock race={race} over={snapshot.practice.over} />}

            {race && !snapshot.event && snapshot.phase === "lobby" ? (
              <ReadyPanel race={race} snapshot={snapshot} selfId={selfId} />
            ) : (
              <>
                <h3 className={styles.onlineHeading}>In the room ({snapshot.players.filter((p) => !p.ai).length})</h3>
                <ul className={styles.playerList}>
                  {snapshot.players.filter((p) => !p.ai).map((player) => (
                    <li key={player.id}>
                      <span>{player.name}</span>
                      {player.index === 0 && <small>host</small>}
                    </li>
                  ))}
                </ul>
              </>
            )}

            {snapshot.phase === "lobby" && snapshot.role === "guest" && snapshot.connected && !snapshot.event && (
              <p className={styles.modalHint}>Practise while you wait: the host starts the race ({snapshot.raceMinutes > 0 ? `${snapshot.raceMinutes} min` : `${snapshot.laps} laps`}).</p>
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
                          : `${row.laps} lap${row.laps === 1 ? "" : "s"}${row.finished ? `  ${formatRaceTime(row.time)}` : ", not finished"}`}
                      </span>
                    </li>
                  ))}
                </ol>
                <p className={styles.modalHint}>The replay is saved: once you&apos;ve left the room, it&apos;s under Replays on the sim&apos;s main menu.</p>
                {snapshot.role === "host" && snapshot.event && (
                  <button type="button" className={styles.button} onClick={onLobby}>
                    Back to the lobby
                  </button>
                )}
              </>
            )}

            {race && <HostPanel race={race} snapshot={snapshot} onChangeTrack={onChangeTrack} />}

            {race && <EventPanel race={race} snapshot={snapshot} selfId={selfId} onDrive={onClose} />}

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
